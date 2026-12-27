import assert from "node:assert/strict";
import { quota } from "../dist/server/index.js";
import worker from "../dist/server/index.js";
import { cloud, query } from "../hosted/test-engine.mjs";
const records = new Map();
const env = {
  ADMIN_EMAIL: "owner@example.test",
  TOK_API_KEY: "test-token-ending",
  IP_SALT: "test",
  BUCKET: {
    async get(k) {
      const x = records.get(k);
      return x ? { etag: x.etag, json: async () => JSON.parse(x.body) } : null;
    },
    async put(k, body, { onlyIf: c }) {
      const old = records.get(k);
      if (c.etagMatches ? c.etagMatches !== old?.etag : old) return null;
      const item = { body, etag: crypto.randomUUID() };
      records.set(k, item);
      return item;
    },
  },
};
const origin = "https://example.test";
let owner = false,
  calls = 0;
const headers = {
  "cf-connecting-ip": "192.0.2.2",
  Origin: origin,
  "X-QueryTide": "studio",
};
globalThis.fetch = async (path, opts = {}) => {
  if (path === "https://tok.my/v1/chat/completions") {
    calls++;
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              action: "query",
              plan: {
                metric: "late_rate",
                group_by: "state",
                state: null,
                start: "2018-01-01",
                end_exclusive: "2019-01-01",
              },
            }),
          },
        },
      ],
    });
  }
  const request = new Request(new URL(path, origin), {
    ...opts,
    headers: {
      ...headers,
      ...opts.headers,
      ...(owner
        ? {
            "oai-authenticated-user-id": "admin",
            "oai-authenticated-user-email": env.ADMIN_EMAIL,
          }
        : {}),
    },
  });
  return worker.fetch(request, env);
};
assert.equal(
  (await fetch("/state/delivery", { method: "PUT", body: "{}" })).status,
  403,
);
assert.equal((await (await fetch("/account")).json()).ending, undefined);
const req = new Request(origin, { headers: { "cf-connecting-ip": "::1" } });
const race = await Promise.all(
  Array.from({ length: 15 }, () => quota(req, env, true, 1000)),
);
assert.equal(race.filter((x) => x.blocked).length, 5);
assert.equal((await quota(req, env, true, 21600999)).blocked, true);
assert.equal((await quota(req, env, true, 21601000)).remaining, 9);
assert.equal(
  (
    await quota(
      new Request(origin, { headers: { "X-Forwarded-For": "1.2.3.4" } }),
      env,
      true,
    )
  ).unavailable,
  true,
);
for (let i = 0; i < 11; i++) {
  const res = await fetch("/plan", {
    method: "POST",
    body: JSON.stringify({
      dataset: ["delivery", "flights", "racing"][i % 3],
      question: "Show data",
    }),
  });
  assert.equal(res.status, i < 10 ? 200 : 429);
}
assert.equal(calls, 10);
owner = true;
assert.equal((await (await fetch("/account")).json()).ending, "ding");
assert.equal(
  (await cloud.ask("delivery", "late orders", null, true)).rows.length,
  4,
);
console.log(
  "Quota, concurrent requests, six-hour reset, admin isolation and planner passed",
);
for (const db of ["delivery", "flights", "racing"]) {
  const c = await cloud.catalog(db);
  let count = 0;
  for (const [i, p] of c.plans.entries()) {
    if (!p.plan) continue;
    const a = await cloud.ask(db, c.examples[i], null, false);
    assert.ok(a.rows.length > 0);
    count++;
  }
  let s = await cloud.studio(db, { action: "open", branch: "main" });
  const run = (action, other = {}) =>
    cloud.studio(db, {
      action,
      branch: s.branch,
      main: s.main,
      head: s.head,
      ...other,
    });
  s = await run("create", { new_branch: "feature/change" });
  const files = { ...s.files };
  files[db + ".yml"] += "\n# change\n";
  const preview = await run("preview", { files });
  s = await run("commit", { message: "Check browser release", files });
  assert.ok(s.diff.includes("# change"));
  s = await run("publish");
  assert.equal(s.branch, "main");
  console.log(
    db,
    count,
    "examples passed, preview groups",
    preview.result.rows.length,
  );
}
const bench = await (await fetch("/benchmark.json")).json();
for (const test of bench) {
  const a = test.answer;
  const result = await query(
    await cloud.catalog(test.dataset),
    a.plan,
    a.analysis,
  );
  const k = a.analysis?.operation === "change" ? "change_pp" : a.plan.metric;
  assert.equal(result.rows.length, test.expected.length, test.key);
  for (const [i, [b, n]] of test.expected.entries()) {
    const row = result.rows[i];
    assert.equal(row.bucket, b, test.key);
    assert.ok(
      Math.abs(row[k] - n) < 1e-6,
      test.key + " " + row[k] + " vs " + n,
    );
  }
}
console.log(bench.length, "benchmark results match independent references");
