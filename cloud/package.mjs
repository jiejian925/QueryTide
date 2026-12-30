import {buildSync} from "../web/node_modules/esbuild/lib/main.js";
import fs from "node:fs";
const types = {
  bin: "application/octet-stream",
  wasm: "application/wasm",
  json: "application/json",
  html: "text/html; charset=utf-8",
  css: "text/css",
  js: "text/javascript",
  woff2: "font/woff2",
  yml: "text/yaml",
  txt: "text/plain",
};
const assets = {};
for (const file of fs.readdirSync("hosted")) {
  const type = types[file.split(".").at(-1)];
  if (!type) throw Error(file);
  assets["/" + file] = [
    type,
    fs.readFileSync("hosted/" + file).toString("base64"),
  ];
}
const path = process.argv[2] || "dist/server";
fs.mkdirSync(path, { recursive: true });
const concatenate = file => fs.readFileSync(file,"utf8");

const code=[
  concatenate("web/compiler.mjs"),concatenate("web/analysis.mjs"),
  concatenate("cloud/providers.mjs"),concatenate("cloud/intelligence.mjs"),concatenate("cloud/flags.mjs"),concatenate("cloud/boards.mjs"),concatenate("cloud/registry.mjs"),
  concatenate("cloud/worker.mjs").replace('JSON.parse("QUERYTIDE_ASSETS")',()=>JSON.stringify(assets))
].join("\n");
const result=buildSync({stdin:{contents:'import {dated,guidance,joins,mainFiles,pipeline,said,sendReview,studioAPI} from "./web/gitlab.mjs";import {inspect} from "./web/guard.mjs";import {spread,used} from "./web/fixture.mjs";import {current,inline,reasons,reviewedFor,wording,wordings} from "./web/reviewed.mjs";import {receipts} from "./web/receipt.mjs";import {route} from "./web/rollup.mjs";\n'+code,resolveDir:process.cwd()},bundle:true,platform:'browser',format:'esm',write:false});
fs.writeFileSync(path+"/index.js",result.outputFiles[0].contents);
