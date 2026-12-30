# QueryTide web edition

[Open the hosted dashboard](https://querytide.vibrantgoldfish3.chatgpt.site). Site access is managed separately from the public GitHub repository. Visitors need a modern browser with WebAssembly and gzip decompression support. No installation, database credentials or personal AI key is needed.

## Live SQL

Read the [architecture, cost comparison and validation report](ARCHITECTURE.md). Select a database and type your own question. Commerce connects directly to the existing D1 database. For Flights, Delivery and Formula 1 the Worker returns a validated statement and the browser loads a cloud replica into a read-only SQLite worker. The AI path uses the GitLab schema and skill for that dataset. Its output can include up to four SELECTs, CTEs, window functions, calculated columns and multiple joins. Each result is capped at 500 rows, with a truncation indicator. Choose **Show SQL** to see the executed statement and parameters.

The words of a question on the original three pages are controls for reviewed metrics. They run in the browser and never call the AI. The question box asks the AI for new SQL. The bar of days above an answer is one more read-only query and is never sent to the AI. For Global Commerce it comes from the monthly route, which reads only the daily totals for a reviewed metric. An answer without such a metric or dates shows no bar.

### Live boards

The site owner can save answers to a board: the words, the chart or both, from any question and any dataset. **Add to board** is beside every answer. **Arrange** moves, resizes and removes tiles, and a removal can be undone. **Copy link** gives an address that shows the board to anyone who can open the site. Only the owner can change it.

A chat is a first question with its follow-ups ([chats.ts](web/chats.ts)). An example or **New analysis** starts another one. The browser keeps the last 30 chats of each dataset, with their results, in IndexedDB. They are never sent to the server, and **History → Clear history** deletes them for the open dataset. A reopened answer shows its saved numbers and does not run again.

A board keeps the queries and never the numbers. Each tile runs again when the board opens, on **Refresh** and every ten minutes while the page is visible, with the same checks as a new answer and without the AI. Readers share one Commerce run for ten minutes, because that database counts every row it reads. The other datasets run in the browser. A tile shows when it last ran, and one that no longer passes the checks says so and is not run.

When a metric's definition changes, the tile turns hollow and shows the old and the new text. A question built on the page already uses the new definition, which the owner can accept. An answer from the AI keeps its earlier query until the owner asks again and updates the tile. An answer that differs from its question cannot be added. The site holds 30 boards of 24 tiles. They are stored in the `BUCKET` binding under `board-list` and `boards/`, and Commerce runs under `board-runs/`.

### Reviewed answers

**Flag this answer** is beside every answer from the AI. Anyone can choose a reason and add a note, with no sign-in. A network address can send five flags in six hours, counted apart from questions. The site keeps the question, its own copy of the SQL and, for Commerce, the first 50 rows. An answer can be flagged for as long as the site has it saved, which is 24 hours or until the next model release.

The owner opens **More → Flagged answers**, corrects the SQL, compares the results and sends the correction to GitLab as a merge request. [The release guide](STUDIO-CICD.md) has the steps. After release, the same question gets the reviewed answer with its review date. Code finds it by the words of the question or a listed other wording. Capitals, spaces and closing marks do not matter, unless they change what the question means. It uses no AI question and works when the AI is off or the allowance is used up. **Ask again** asks the AI instead.

The AI never receives reviewed SQL. When the definition of a metric behind a reviewed answer changes, the site stops giving that answer and lists it under **Check again**. Flags are stored in the `BUCKET` binding under `flags/`, at most 200 waiting ones. The local Python server gives no reviewed answers.

The question box has a model button with two choices. **DeepSeek** is the default and uses paid credit, through Tok. **OpenRouter** is the backup and free. It tries GLM 5.3 first, then Particle-1, then any free model, and the answer names the one it used. Both are asked to think at High. A DeepSeek question is sent twice at the same time, because the time for one answer varies a lot. The first answer that passes every check of the code is shown. This costs one more call for each new question. When the answer of one is shown, the other may be stopped. Whether Tok still charges for a stopped call is not known. Tok refuses more than about 60 calls a minute, which is about 30 new questions, and OpenRouter then steps in. A choice lasts for the browser tab, and each new visit starts on DeepSeek. When DeepSeek is busy, too slow, unavailable, or its key or credit fails, the server asks OpenRouter by itself, and the answer says so. This takes no second question from the allowance. The server never moves a question from OpenRouter to DeepSeek. The page offers **Ask DeepSeek** when a OpenRouter answer has a warning or no free model can answer.

OpenRouter requests name only free models and carry a price cap of zero. A free host may keep the question and train on it, and the page says so. A reply that names no model or reports a cost is refused. OpenRouter limits the free requests of the whole account each day and minute, and one question takes up to three. When the day's requests are used up, the page says when they return, and the question is not sent or counted.

The Worker exposes a fixed planner endpoint. Only the server sends each credential, and only to its own provider. The site administrator can check the masked ending of the Tok key and the free requests left today in the connection panel. Changing the credential requires access to the hosting provider's secret settings. No full key is returned by the API. Live prompts include the question, schema, skill, dates and prior plan. Keep private information out of questions and published metadata.

A visitor IP has **10 live requests per six hours**, shared across both models, all datasets, sessions and devices using that address. A window begins on the first accepted live request. An accepted request counts even if the provider fails. The next request after the window expires starts a fresh allowance. The eleventh request gets HTTP 429 with Retry-After. A question that was already answered in the last 24 hours, with the same AI model, model files and previous answer, returns the saved answer. It uses no AI request and works even after the allowance is used up. The answer names the AI model that gave it, and **Ask** that model **again** gets a new one. Without a trusted edge address the service refuses live requests. Quota records use a salted digest of the edge IP and conditional cloud writes. Expired records are reused when the same IP returns. An IP quota is not a global spending limit. Configure a separate provider budget for public deployments.

## Administrator

The owner identity is checked server-side using Sites authentication. Only the configured administrator can save changes or see unreleased branches. Published definitions and previews are available to viewers. Workspace revisions are stored as conditional snapshots in R2. The GitLab connection uses a separate project token, stored encrypted on the server, and creates real Git commits on feature branches. It never uses the AI key. See [Model Studio](STUDIO.md) for review and release steps.

## Maintainer build

The following is for rebuilding the deployment. Use Python 3.12 and Node 24 in CI.

```sh
python -m pip install -r requirements-dev.txt
npm ci --prefix web
python build_browser.py
bash cloud/test.sh
```

The build generates the site assets under `hosted/` and a deployable Worker in `dist/server/index.js`. Configure an R2 binding named `BUCKET` and secret values named `ADMIN_EMAIL`, `IP_SALT`, `OPENROUTER_API_KEY` and `TOK_API_KEY`. A missing AI key turns off only its own model. Keep the salt stable. Only deploy behind a gateway that authenticates and overwrites the Sites user headers and trusted Cloudflare IP header. The hosted source and GitHub are separate deployments. A GitHub push alone does not publish a new website.

The Node suite runs the browser SQL implementation with all 30 benchmark reference results, model previews and releases. A mock provider and conditional object store exercise administrator checks, anonymous access, races, quotas and resets without incurring AI charges.

While an answer is prepared, the page lists the steps that have really started. A request to `/plan` with `Accept: application/x-ndjson` gets one JSON line for each step and a last line with the status and body of the plain reply, without its other headers. Without that header the reply is plain JSON. If a gateway holds the lines back, the page shows one waiting line and then the same answer.

`node cloud/journey.mjs` uses the built site in an installed Edge or Chrome, with stand-ins for the AI and the storage. It adds, arranges, shares, refreshes and deletes boards, makes storage and downloads fail, and checks sizes, contrast and touch targets on a computer and a phone. `node cloud/journey-reviewed.mjs` does the same for a flag, its correction and the reviewed answer. They are not part of `cloud/test.sh`, because they need a browser.

## Relational edition and owner setup

The production release uses the existing eight-table Commerce D1 binding. The schema-only migration is in cloud/migrations. There is no browser upload or public write endpoint for Commerce. A fresh installation must provision and populate those eight tables through its database provider before switching traffic. The reference database is generated with commerce.py. The initial workflow measured 497,920,666 bytes as delimited data. The hosted tables contain only the modeled columns.

`cloud/migrations/0002_rollups.sql` adds three small tables of daily totals and fills them from the eight tables. Run it once on the Commerce database. It runs 21 inserts, one for each table and year, and marks the totals ready only when they add up to the order lines. Until then every question uses the detailed tables. If the eight tables are ever reloaded, drop the four new tables first and run the file again.

The browser replicas contain separate order and shipment tables, all five flight tables and all 47 racing tables. Build with the same source files and the model commit in CI_COMMIT_SHA. Run cloud/replicas.py with the generated replica directory and a temporary QT_REPLICA_TOKEN through stdin after the matching manifest is staged. Remove the token after verification. Uploads are content-addressed and restricted by size and SHA-256. These source snapshots are distinct from the smaller summary and manual builder caches.

### Model releases

The GitLab repository uses querytide/<dataset>/schema.yml and skills.md. Commerce has a model.yml and one file for each table instead of schema.yml, as [STUDIO-CICD.md](STUDIO-CICD.md#the-files-of-global-commerce) describes. Here models is a link to that folder. Checks.json files hold tests and reviewed answers, and are never sent to the AI. Older files keep working with the keys shipped in the site build. GitLab checks the original Studio definitions and the new schema contracts. The protected main pipeline offers a manual release job signed by a GitLab OIDC identity scoped to project 90796439 and the production audience. The Worker verifies the revision, pipeline order and table contract. Schema changes require a corresponding data deployment. The currently deployed bundle was pinned directly from the verified feature branch. The signed main release requires a merge and has not been exercised on production.

The original Model Studio controls manual dashboard metrics. Its saved definitions do not replace the GitLab AI context. Submit changes to the AI files through the GitLab branch workflow.
