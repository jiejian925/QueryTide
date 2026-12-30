// Embedded by package.mjs after the web build. No secrets are built into the bundle.
const assets = JSON.parse("QUERYTIDE_ASSETS");
const period = 6 * 60 * 60 * 1000,
  limit = 10;
const json = (body, status = 200, headers = {}) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", ...headers },
  });
const fail = (detail, status) => json({ detail }, status);
const admin = (r, env) =>
  !!env.ADMIN_EMAIL &&
  !!r.headers.get("oai-authenticated-user-id") &&
  r.headers.get("oai-authenticated-user-email")?.toLowerCase() ===
    env.ADMIN_EMAIL.toLowerCase();
const secret = /glpat-|sk-(or-v1-)?[a-z0-9]{16}|PRIVATE KEY/i;
const read = async (bucket, key) => {
  const obj = await bucket.get(key);
  return { value: obj ? await obj.json() : null, etag: obj?.etag };
};
async function write(bucket, key, value, tag) {
  try {
    return await bucket.put(key, JSON.stringify(value), {
      onlyIf: tag ? { etagMatches: tag } : { etagDoesNotMatch: "*" },
    });
  } catch (e) {
    if (e.status === 412 || e.code === 10031) return null;
    throw e;
  }
}
/** What one network address has used of an allowance. Questions and flags are counted apart, by the same digest. */
export async function quota(req, env, consume = false, now = Date.now(), prefix = "quota/", most = limit) {
  if (admin(req, env)) return { admin: true };
  // Cloudflare sets CF-Connecting-IP at the edge. Ignore client forwarding headers.
  const ip = req.headers.get("cf-connecting-ip")?.toLowerCase();
  if (
    !ip ||
    !env.IP_SALT ||
    !/^([a-f\d:.]{2,45})$/.test(ip) ||
    ip === "2a06:98c0:3600::103"
  )
    return { unavailable: true };
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(env.IP_SALT + "|" + ip),
  );
  const key =
    prefix +
    Array.from(new Uint8Array(hash), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
  for (let i = 0; i < 14; i++) {
    const { value, etag } = await read(env.BUCKET, key);
    const current =
      value?.reset > now ? value : { used: 0, reset: now + period };
    if (!consume || current.used >= most)
      return {
        remaining: most - current.used,
        reset: current.used ? current.reset : null,
        blocked: current.used >= most,
      };
    current.used++;
    if (await write(env.BUCKET, key, current, etag))
      return { remaining: most - current.used, reset: current.reset };
  }
  return { unavailable: true };
}
const decode = (path) => new TextDecoder().decode(bytes(path));
const bytes = (path) => {
  const source = assets[path][1];
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(source);
  const raw = atob(source),
    data = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
  return data;
};
/**
 * An answer with the steps before it, one JSON object on each line. The last line has the status and body that the plain
 * reply would have. The first line leaves at once, so the status of the reply itself is always 200.
 */
function withSteps(work) {
  const { readable, writable } = new TransformStream(), writer = writable.getWriter(), encoder = new TextEncoder();
  // A reader who has left needs no more lines.
  const line = (x) => writer.write(encoder.encode(JSON.stringify(x) + "\n")).catch(() => {});
  (async () => {
    const last = async (answer) => ({ status: answer.status, body: await answer.json() });
    line(await work(line).then(last).catch(() => last(broken())));
    await writer.close().catch(() => {});
  })();
  return new Response(readable, { headers: { "Content-Type": steps, "Cache-Control": "private, no-store, no-transform" } });
}
const steps = "application/x-ndjson";
const broken = () => fail("Request could not be processed.", 500);
const studioBase=()=>JSON.parse(decode("/_studio.json"));
export default {
  async fetch(r, env) {
    try {
      const u = new URL(r.url),
        path = u.pathname === "/" ? "/index.html" : u.pathname,
        isAdmin = admin(r, env);
      if(path.startsWith("/_"))return fail("Not found",404);
      if(path.startsWith("/warehouse/")||path==="/model-release"||path==="/model-sync")return registry(r,env,path);
      if (
        r.method !== "GET" &&
        (r.headers.get("origin") !== u.origin ||
          r.headers.get("X-QueryTide") !== "studio")
      )
        return fail("Use the same site.", 403);
      if(path==="/admin/gitlab"&&r.method==="POST"){
        if(!isAdmin)return fail("Owner access required.",403);
        return studioAPI(r,env,studioBase());
      }
      if (path === "/admin/flags" && r.method === "POST")
        return isAdmin ? await reviewDesk(r, env) : fail("Owner access required.", 403);
      if (path === "/account" && r.method === "GET") {
        const info = await quota(r, env);
        return json({
          admin: isAdmin,
          live: !!(env.OPENROUTER_API_KEY || env.TOK_API_KEY) && !info.unavailable,
          models: await modelStates(env, isAdmin),
          quota: info,
          ...(isAdmin ? { ending: env.TOK_API_KEY?.slice(-4), flags: await waiting(env) } : {}),
        });
      }
      if (path === "/plan" && r.method === "POST") {
        // Read here, because a request cannot be read once its reply has begun.
        const input = await r.json();
        return r.headers.get("accept") === steps ? withSteps((tell) => plan(r, env, input, tell)) : await plan(r, env, input);
      }
      if (path === "/flag" && r.method === "POST") return await flag(r, env);
      if (path === "/months" && r.method === "GET") return await monthsOf(u.searchParams, env);
      if (/^\/boards(\/|$)/.test(path)) return await boardsAPI(r, env, path, isAdmin);
      if (/^\/state\/(delivery|flights|racing)$/.test(path)) {
        const key = "studio/" + path.split("/")[2];
        if (r.method === "GET") {
          const { value, etag } = await read(env.BUCKET, key);
          if (!isAdmin)
            return json(
              value
                ? {
                    refs: { main: value.refs.main },
                    versions: {
                      [value.refs.main]: {
                        files: value.versions[value.refs.main].files,
                      },
                    },
                  }
                : null,
            );
          return json(value, 200, { etag: etag || "new" });
        }
        if (!isAdmin || r.method !== "PUT")
          return fail("Owner access required.", 403);
        const tag = r.headers.get("X-Revision"),
          raw = await r.text();
        if (
          !tag ||
          raw.length > 4000000 ||
          secret.test(raw)
        )
          return fail("Invalid workspace.", 400);
        const next = JSON.parse(raw);
        if (!next.versions?.[next.refs?.main]?.files)
          return fail("Invalid state.", 400);
        return (await write(env.BUCKET, key, next, tag === "new" ? null : tag))
          ? json({ saved: true })
          : fail("Workspace changed.", 409);
      }
      if (r.method !== "GET" || !Object.hasOwn(assets, path))
        return fail("Not found", 404);
      return new Response(bytes(path), {
        headers: {
          "Content-Type": assets[path][0],
          "Cache-Control":
            path.endsWith(".bin") || path.endsWith(".wasm")
              ? "public, max-age=3600"
              : "no-cache",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy":
            "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
        },
      });
    } catch {
      return broken();
    }
  },
};
