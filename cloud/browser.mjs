/*
 * Drives an installed Edge or Chrome over its debugging protocol, so the journeys need no browser download.
 * Clicks, keys and drags are real input at a real position: a control that something covers fails the journey.
 */
import {spawn} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const installed=()=>[process.env.BROWSER,"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe","C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome","/usr/bin/chromium","/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(x=>x&&fs.existsSync(x));
export const wait=ms=>new Promise(r=>setTimeout(r,ms));
/** Try until it holds. The last failure explains a timeout. */
export async function until(check,what,ms=12000){
  const end=Date.now()+ms;
  let last;
  while(Date.now()<end){
    try{const found=await check();if(found)return found;last=undefined}catch(e){last=e}
    await wait(60);
  }
  throw Error("Timed out: "+what+(last?" ("+last.message.split("\n")[0]+")":""));
}
const keys={Enter:["Enter",13,"\r"],Tab:["Tab",9],Escape:["Escape",27],ArrowRight:["ArrowRight",39],ArrowLeft:["ArrowLeft",37]};
export async function launch(){
  const file=installed();
  if(!file)throw Error("Install Edge or Chrome, or set BROWSER to its program.");
  const profile=fs.mkdtempSync(path.join(process.env.JOURNEY_TEMP||os.tmpdir(),"querytide-browser-"));
  const child=spawn(file,["--headless=new","--remote-debugging-port=0","--user-data-dir="+profile,"--no-first-run","--no-default-browser-check",
    "--disable-extensions","--disable-sync","--disable-background-networking","--hide-scrollbars",
    "--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows","about:blank"],{stdio:"ignore"});
  const [port,route]=await until(()=>{
    const lines=fs.readFileSync(path.join(profile,"DevToolsActivePort"),"utf8").trim().split("\n");
    return lines.length===2&&lines;
  },"the browser starts");
  const socket=new WebSocket("ws://127.0.0.1:"+port+route);
  await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=()=>no(Error("The browser refused the connection."))});
  let id=0;
  const waiting=new Map(), listeners=new Set();
  let front=Promise.resolve();
  socket.onmessage=({data})=>{
    const m=JSON.parse(data), done=waiting.get(m.id);
    if(!done)return listeners.forEach(f=>f(m));
    waiting.delete(m.id);
    m.error?done.no(Error(m.error.message)):done.ok(m.result);
  };
  const send=(method,params={},sessionId)=>new Promise((ok,no)=>{
    const mine=++id, timer=setTimeout(()=>{waiting.delete(mine);no(Error("The browser did not answer "+method+" "+String(params.expression||"").slice(0,120)))},15000);
    waiting.set(mine,{ok:x=>{clearTimeout(timer);ok(x)},no:x=>{clearTimeout(timer);no(x)}});
    socket.send(JSON.stringify({id:mine,method,params,sessionId}));
  });
  const open=async(browserContextId,{width,height,phone,headers})=>{
    const {targetId}=await send("Target.createTarget",{url:"about:blank",browserContextId});
    const {sessionId}=await send("Target.attachToTarget",{targetId,flatten:true});
    const call=(method,params)=>send(method,params,sessionId);
    const requests=[], problems=[], own=new Set([sessionId]), urls=new Map();
    let drag, view={width,height,phone};
    listeners.add(m=>{
      // The database runs in a worker of the page, whose failed requests count as the page's.
      if(m.method==="Target.attachedToTarget"&&own.has(m.sessionId)){
        own.add(m.params.sessionId);
        send("Network.enable",{},m.params.sessionId).catch(()=>{});
      }
      if(!own.has(m.sessionId))return;
      if(m.method==="Network.requestWillBeSent")urls.set(m.params.requestId,m.params.request.url);
      if(m.method==="Network.loadingFailed"&&!m.params.canceled)problems.push("Request failed: "+urls.get(m.params.requestId)+" "+m.params.errorText);
      if(m.sessionId!==sessionId)return;
      if(m.method==="Network.requestWillBeSent")requests.push({method:m.params.request.method,url:m.params.request.url});
      if(m.method==="Runtime.exceptionThrown")problems.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
      if(m.method==="Input.dragIntercepted")drag=m.params.data;
    });
    await Promise.all(["Page","Runtime","Network"].map(x=>call(x+".enable")));
    await call("Target.setAutoAttach",{autoAttach:true,waitForDebuggerOnStart:false,flatten:true});
    // Several pages work at once, and one that is not in front would stop drawing.
    await call("Emulation.setFocusEmulationEnabled",{enabled:true});
    if(headers)await call("Network.setExtraHTTPHeaders",{headers});
    const metrics=v=>call("Emulation.setDeviceMetricsOverride",{width:v.width,height:v.height,deviceScaleFactor:v.phone?2:1,mobile:!!v.phone});
    const size=async(width,height=1000,phone=false)=>{
      view={width,height,phone};
      await metrics(view);
      await call("Emulation.setTouchEmulationEnabled",{enabled:!!phone});
    };
    await size(width,height,phone);
    const evaluate=async(code,...args)=>{
      const {result,exceptionDetails:e}=await call("Runtime.evaluate",{expression:"("+code+")(..."+JSON.stringify(args)+")",awaitPromise:true,returnByValue:true});
      if(e)throw Error(e.exception?.description||e.text);
      return result.value;
    };
    /** The middle of the element, once it is still, on the screen and on top. */
    const spot=(selector,text)=>until(()=>evaluate(async(selector,text)=>{
      const el=[...document.querySelectorAll(selector)].find(x=>text==null||x.textContent.trim()===text||x.getAttribute("aria-label")===text);
      if(!el)throw Error("missing");
      if(el.disabled)throw Error("disabled");
      el.scrollIntoView({block:"center",behavior:"instant"});
      const middle=()=>{const r=el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]};
      const a=middle();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const b=middle(), top=document.elementFromPoint(...b);
      if(a[0]!==b[0]||a[1]!==b[1])throw Error("still moving");
      if(!top||!el.contains(top))throw Error("covered by "+(top?.outerHTML||"nothing").slice(0,90));
      return b;
    },selector,text??null),"reach "+selector+" "+(text||""));
    const mouse=(type,[x,y])=>call("Input.dispatchMouseEvent",{type,x,y,button:"left",buttons:type==="mouseReleased"?0:1,clickCount:1});
    const page={
      call,size,evaluate,requests,problems,spot,
      async goto(url){
        // A changed hash alone would not load the page again.
        await call("Page.navigate",{url:"about:blank"});
        await until(()=>evaluate(()=>location.href==="about:blank"),"leave the page");
        await call("Page.navigate",{url});
        await until(()=>evaluate(()=>location.href!=="about:blank"&&document.readyState==="complete"),"open "+url);
      },
      see:(check,...args)=>until(async()=>evaluate(`async(...a)=>!!(await (${check})(...a))`,...args),String(check).slice(0,170)+" "+JSON.stringify(args)),
      async click(selector,text){
        const at=await spot(selector,text);
        await mouse("mousePressed",at);
        await mouse("mouseReleased",at);
      },
      async type(selector,text){
        await page.click(selector);
        await evaluate(s=>document.querySelector(s).select(),selector);
        await call("Input.insertText",{text});
      },
      async key(name,shift=false){
        const [code,windowsVirtualKeyCode,text]=keys[name], press={key:name,code,windowsVirtualKeyCode,modifiers:shift?8:0};
        await call("Input.dispatchKeyEvent",{type:text?"keyDown":"rawKeyDown",...press,...(text&&{text})});
        await call("Input.dispatchKeyEvent",{type:"keyUp",...press});
      },
      /** The open list of a native select is not part of the page, so its choice is set the way the browser reports it. */
      choose:(label,option)=>until(()=>evaluate((label,option)=>{
        const el=document.querySelector(`select[aria-label="${label}"]`), found=[...el.options].find(o=>o.value===option||o.textContent.trim()===option);
        if(!found)throw Error("no option "+option);
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(el,found.value);
        el.dispatchEvent(new Event("change",{bubbles:true}));
        return true;
      },label,option),"choose "+label+" "+option),
      async drag(from,to){
        const middle=s=>evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.left+r.width/2,r.top+Math.min(r.height/2,60)]},s);
        const a=await middle(from), b=await middle(to);
        await call("Input.setInterceptDrags",{enabled:true});
        drag=undefined;
        await mouse("mousePressed",a);
        await mouse("mouseMoved",[a[0]+15,a[1]+15]);
        await until(()=>drag,"a drag starts");
        for(const type of ["dragEnter","dragOver","drop"])await call("Input.dispatchDragEvent",{type,x:b[0],y:b[1],data:drag});
        await mouse("mouseReleased",b);
        await call("Input.setInterceptDrags",{enabled:false});
      },
      /** The whole page, so a picture does not depend on how far it was scrolled. */
      picture:file=>front=front.then(async()=>{
        // Only the page in front can be drawn, so pages take turns.
        await call("Page.bringToFront");
        const height=Math.max(view.height,await evaluate(()=>document.documentElement.scrollHeight));
        await metrics({...view,height});
        await wait(250);
        const {data}=await call("Page.captureScreenshot",{format:"png"});
        await metrics(view);
        fs.writeFileSync(file,Buffer.from(data,"base64"));
      }),
    };
    return page;
  };
  return {
    /** A person with their own storage. `headers` are what the gateway in front of the site adds for them. */
    async visitor(o={}){
      const {browserContextId}=await send("Target.createBrowserContext"), like={width:1440,height:1000,...o};
      return {
        page:async url=>{const page=await open(browserContextId,like);if(url)await page.goto(url);return page},
        close:()=>send("Target.disposeBrowserContext",{browserContextId}),
      };
    },
    async close(){
      const gone=new Promise(r=>child.exitCode!==null?r():child.once("exit",r));
      await send("Browser.close").catch(()=>{});
      await gone;
      // Windows releases the files of a closed browser a moment later.
      fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:150});
    },
  };
}
