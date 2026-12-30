import fs from "node:fs";
import assert from "node:assert/strict";
import { quota } from "../dist/server/index.js";
import worker from "../dist/server/index.js";
import { cloud, query } from "../hosted/test-engine.mjs";
const records = new Map();
const env = {
  ADMIN_EMAIL: "owner@example.test",
  TOK_API_KEY: "test-token-ending",
  OPENROUTER_API_KEY: "test-open-router-key",
  IP_SALT: "test",
  BUCKET: {
    async get(k) {
      const x = records.get(k);
      return x ? { etag: x.etag, json: async () => JSON.parse(x.body) } : null;
    },
    async put(k, body, { onlyIf: c } = {}) {
      const old = records.get(k);
      if (c && (c.etagMatches ? c.etagMatches !== old?.etag : old)) return null;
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
const seatsQuestion = "What was the average number of seats per flight for flights with aircraft records?";
const bothQuestion = "What is the average delay per flight and the average age of the aircraft?";
const julyQuestion = "What was the average distance of flights in July?";
const aircraftOnlyReply = "What are the average delay per flight and the average aircraft age?";
globalThis.fetch = async (path, opts = {}) => {
  if(typeof path==="string"&&path.startsWith("/warehouse/"))
    return new Response(fs.readFileSync(".querytide/replicas/"+path.split("/").pop()+".gz"));
  if (path === "https://openrouter.ai/api/v1/key")
    return Response.json({ data: { free_model_daily_requests: { used: 0, limit: 1000, remaining: 1000 } } });
  // The page names no model here, so every question goes to the default one. cloud/test-models.mjs owns the routing.
  if (["https://tok.my/v1/chat/completions", "https://openrouter.ai/api/v1/chat/completions"].includes(path)) {
    const payload=JSON.parse(opts.body);
    assert.match(payload.messages[0].content,/skills.md/);
    assert(!payload.messages[0].content.includes("607470092"));
    const tables=payload.messages[0].content;
    const table=tables.includes("drivers:")?"drivers":tables.includes("airlines:")?"airlines":"orders";
    calls++;
    const {question,correction}=JSON.parse(payload.messages[1].content);
    const named=correction?.issue.match(/name the measure (\w+)/)?.[1];
    const planes="from flights f join planes p on p.tailnum=f.tailnum";
    const average=(sql,...measures)=>[{sql,parameters:[],fields:[],measures}];
    const aircraft=average("select avg(year) as average_year from planes where tailnum in (select tailnum from flights)","average_year");
    // Each first reply leaves the repeated average unnamed, and one also leaves out the delay. The second follows the correction.
    const averages={
      // The correction parses and names July, and SQLite refuses it because abs takes one value.
      [julyQuestion]:average("select avg("+(correction?"abs(distance,1)) as average_distance from flights where month=7":"distance) as average_distance from flights"),"average_distance"),
      [seatsQuestion]:named?average(`select avg(p.seats) as ${named} ${planes}`,named):average(`select avg(p.seats) as average_seats ${planes}`,"average_seats"),
      [bothQuestion]:named?aircraft:average(`select avg(f.arr_delay) as average_delay,avg(p.year) as average_year ${planes}`,"average_delay","average_year"),
      [aircraftOnlyReply]:named?aircraft:average(`select avg(p.year) as average_year ${planes}`,"average_year"),
    }[question];
    return Response.json({
      model: correction ? "b/two:free" : "particle-ai/particle-1:free",
      usage: { cost: 0 },
      choices: [
        {
          message: {
            content: JSON.stringify({
              action: "query",
              queries:averages||[{sql:table==="orders"?"select state,count(*) as orders from orders group by state":"select count(*) as orders from "+table,parameters:[],fields:table==="orders"?["state"]:[],measures:["orders"]}],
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
// Questions that the scripted queries answer, so that each takes one call. The words around them keep the questions apart.
const simple = (i) => ["Show", "List", "Give me", "Tell me"][Math.floor(i / 3)] + " the number of " + ["orders by state", "airlines", "drivers"][i % 3];
for (let i = 0; i < 11; i++) {
  const res = await fetch("/plan", {
    method: "POST",
    body: JSON.stringify({
      dataset: ["delivery", "flights", "racing"][i % 3],
      question: simple(i),
    }),
  });
  assert.equal(res.status, i < 10 ? 200 : 429);
}
assert.equal(calls, 20, "Ten questions, each sent twice");
// A saved answer needs no AI call and no quota, even when the allowance is used up.
const plan = async (body) => (await fetch("/plan", { method: "POST", body: JSON.stringify({ dataset: "delivery", ...body }) }));
const again = await (await plan({ question: "  show   the NUMBER of orders by state? " })).json();
assert.ok(again.cached && again.decision.queries.length);
assert.equal(calls, 20, "Ten questions, each sent twice");
assert.equal((await plan({ question: simple(0), previous: { question: "Other" } })).status, 429);
assert.equal((await plan({ question: simple(0), fresh: true })).status, 429);
assert.equal((await plan({ question: "Count the orders by state" })).status, 429);
for (const [k, item] of records)
  if (k.startsWith("answers/")) item.body = item.body.replace(/"at":\d+/, '"at":1');
assert.equal((await plan({ question: simple(0) })).status, 429);
owner = true;
// SQL for these datasets first runs in the browser. A saved answer that fails there is asked again once.
await cloud.ask("delivery", "What was the number of orders by state?", null, true);
for (const item of records.values())
  if (item.body.includes('"at"')) item.body = item.body.replace("from orders group by state", "from missing_table group by state");
const before = calls;
assert.equal((await cloud.ask("delivery", "What was the number of orders by state?", null, true)).results[0].rows.length, 4);
assert.equal(calls, before + 2);
assert.equal((await (await fetch("/account")).json()).ending, "ding");
assert.equal(
  (await cloud.ask("delivery", "Compare the number of orders by state", null, true)).results[0].rows.length,
  4,
);
// The page keeps the name of the model that answered, and passes on the one that the reader picked.
assert.deepEqual((await cloud.ask("delivery", "Compare the number of orders by state", null, true)).answered_by, {
  model: "deepseek",
  name: "DeepSeek",
  level: "High",
});
const key = env.TOK_API_KEY;
delete env.TOK_API_KEY;
const { answered_by: stoodIn } = await cloud.ask("delivery", "Compare the number of orders by state", null, true, undefined, true, "deepseek");
assert.deepEqual([stoodIn.model, stoodIn.name, stoodIn.backup, stoodIn.served], ["free", "OpenRouter", true, "particle-ai/particle-1:free"]);
const spare = env.OPENROUTER_API_KEY;
delete env.OPENROUTER_API_KEY;
await assert.rejects(cloud.ask("delivery", "Compare the number of orders by state", null, true, undefined, true, "deepseek"), (e) => {
  assert.deepEqual([e.reply.model, e.reply.reason, e.reply.sent], ["deepseek", "key", false]);
  return true;
});
assert.equal(cloud.account.models.deepseek.available, false, "The menu learns that the model is out of use");
env.OPENROUTER_API_KEY = spare;
// Two free models wrote the two versions here, and only the first one runs. The page names the model of the SQL it shows.
const july = await cloud.ask("flights", julyQuestion, null, true, undefined, false, "deepseek");
assert.match(july.sql, /select avg\(distance\)/);
assert.deepEqual([july.answered_by.served, july.answered_by.backup], ["particle-ai/particle-1:free", true]);
env.TOK_API_KEY = key;
// The reported refusal of accuracy question flights-14. 136.7 is the total seats of flights with an aircraft record over their number.
const seats = await cloud.ask("flights", seatsQuestion, null, true);
assert.equal(Number(seats.results[0].rows[0].average_seats_per_flight).toFixed(1), "136.7");
// "Per flight" belongs to the delay here, so it must not let an aircraft count once per flight (2001.4).
// 2000.5 is the average build year with each aircraft that flew counted once.
for (const question of [bothQuestion, aircraftOnlyReply]) {
  const age = await cloud.ask("flights", question, null, true);
  assert.equal(Number(age.results[0].rows[0].average_year).toFixed(1), "2000.5", question);
}
// A corrected query that fails in the browser leaves the first answer, with its warning. It costs no further question, also when saved. The calls are the two of every question and the correction.
const asked = calls;
for (const again of [false, true]) {
  const { results: [first], cached } = await cloud.ask("flights", julyQuestion, null, true);
  assert.equal(Math.round(first.rows[0].average_distance), 1040);
  assert.match(first.warning.join(" "), /July/);
  assert.equal(!!cached, again);
  assert.equal(calls, asked + 3);
}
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
  // Made up, in the shape of an OpenRouter key. Neither the files nor the message may carry one.
  const pasted = "sk-or-" + "v1-" + "0a1b2c3d".repeat(8);
  const leaking = { ...files, [db + ".yml"]: files[db + ".yml"] + "# " + pasted + "\n" };
  await assert.rejects(run("preview", { files: leaking }), /Remove credentials/);
  await assert.rejects(run("commit", { message: "Safe words", files: leaking }), /Remove credentials/);
  await assert.rejects(run("commit", { message: "Use " + pasted, files }), /safe commit message/);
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
const batch = async (db, queries) =>
  (
    await cloud.ask(db, "Multi-part question", null, false, {
      action: "query",
      queries,
    })
  ).results;
const where = [{ field: "driver_origin", op: "=", value: "China" }];
const plans = [
  {
    fields: ["season"],
    measures: ["entries", "total_points"],
    where,
    chart: "bar",
  },
  {
    fields: ["driver", "season"],
    measures: ["entries"],
    where,
    order_by: "season",
  },
  { fields: ["driver", "day", "grand_prix", "finish"], where },
];
const raceResults = await batch("racing", plans);
assert.deepEqual(
  raceResults[0].rows.map((r) => [r.season, r.entries, r.total_points]),
  [
    ["2022", 22, 6],
    ["2023", 22, 6],
    ["2024", 24, 4],
  ],
);
assert.ok(raceResults[1].rows.every((r) => r.driver === "Guanyu Zhou"));
assert.equal(raceResults[2].rows.length, 68);
assert.deepEqual(
  raceResults.map((r) => r.chart),
  ["bar", "table", "table"],
);
const flightResults = await batch("flights", [
  { measures: ["flights", "arrivals", "delayed"] },
  {
    fields: ["day", "origin", "carrier", "arrival_delay"],
    where: [{ field: "origin", value: "JFK" }],
    order_by: "arrival_delay",
    direction: "desc",
    limit: 5,
  },
]);
assert.deepEqual(flightResults[0].rows, [
  { flights: 336776, arrivals: 327346, delayed: 80100 },
]);
assert.equal(flightResults[1].rows.length, 5);
const orderResults = await batch("delivery", [
  {
    fields: ["state", "purchase_month"],
    measures: ["orders", "late_rate"],
    where: [
      { field: "state", value: "SP" },
      { field: "purchase_month", value: "2018-06-01" },
    ],
  },
  {
    fields: ["order_id", "state"],
    where: [{ field: "late", value: 1 }],
    limit: 10,
  },
]);
assert.equal(orderResults[0].rows[0].orders, 365);
assert.equal(orderResults[0].rows[0].late_rate, 79 / 365);
assert.equal(orderResults[1].rows.length, 10);
await assert.rejects(batch("delivery", [{ fields: ["unknown_field"] }]));
await assert.rejects(batch("racing", Array(7).fill(plans[0])));
assert.equal(
  (
    await batch("racing", [
      {
        fields: ["driver"],
        where: [{ field: "driver", value: "a' or 1=1 --" }],
      },
    ])
  )[0].rows.length,
  0,
);
console.log(
  "Multi-query, detail, ranking, combined filters, independent counts and invalid plan tests passed",
);
const compare = await batch("delivery", [
  {
    fields: ["purchase_month", "state"],
    measures: ["late_rate"],
    where: [{ field: "state", op: "in", value: ["SP", "RJ"] }],
  },
]);
assert.equal(compare[0].chart, "comparison");
assert.equal(compare[0].rows.length, 24);
