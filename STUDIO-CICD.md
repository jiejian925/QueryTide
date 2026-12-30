# Model Studio · release guide

[Model Studio](https://querytide.vibrantgoldfish3.chatgpt.site/?dataset=commerce#studio) opens the last validated snapshot. Select Delivery orders, NYC flights, Formula 1 or Global Commerce. Each has its own schema, instructions and SQL checks. The first three also have dashboard sandbox files. The sandbox has separate branches and preview state. Edit GitLab files for a reviewed change.

## Connect once

Sign in as site owner and open [Admin](https://querytide.vibrantgoldfish3.chatgpt.site/?dataset=commerce#admin). Prefer a GitLab project token with Developer access when the plan supports it. Otherwise create a personal token with api scope and an expiry within one year. Personal tokens carry your GitLab permissions across projects. The server fixes project 90796439 and checks token metadata and repository visibility. GitLab enforces write permission on push.

STUDIO_KEY is a stable server secret containing 32 random bytes encoded in base64. Only encrypted token material and display metadata go into the private bucket. Reconnect after replacing the key. Disconnect clears the stored credential. Revoke the token separately at GitLab.

## The files of Global Commerce

| File | What it holds |
| --- | --- |
| `model.yml` | The list of tables and the columns that join them. Also the date coverage, the default date, and which country is the customer's and which the supplier's. |
| `tables/<table>.yml` | One file for each of the eight tables: its columns, unique keys, everyday words, stored values, date columns and metrics. |
| `skills.md`, `checks.json` | Guidance for the AI, and the SQL tests. |

- A metric belongs to the table whose rows it adds up or counts. All five read order lines, so they are in `tables/lineitem.yml`. Inside a `sql` line, write each column as `table.column`.
- In the lists of a table file, write the column alone, such as `day: [o_orderdate]`.
- The AI gets the columns, keys and metrics of all files as one text, in the order of `tables` in `model.yml`. The words, values, dates and comments stay out of it.
- A part that is misspelled, empty or defined twice is refused instead of ignored. When the shape of a file is wrong, Validate names the file. When a column or date does not exist, it names the kind of mistake.

[pieces.mjs](web/pieces.mjs) joins the files on the site and [pieces.py](ci/pieces.py) does so in GitLab. `cloud/test-studio.mjs` checks that both give the same text. A release stores that text, so releases from before the split can still be restored. **Compare live** shows it too, sorted, because production has no separate files.

A site built before the split expects `schema.yml`. Until the newer site is published, `sync_studio`, `release_models` and **Refresh from GitLab** fail there and its answers stay as they are. If you go back to such a site after a newer release, its answers keep working, but Studio cannot edit Commerce there, and flagged Commerce answers cannot be compared or sent. After the next commit to main it cannot refresh, so no dataset can be edited until the newer site is back.

The other three datasets keep one `schema.yml`.

## Review and recovery

1. Connected Studio opens with a GitLab refresh. A pull requires protected main, the exact commit and a successful push pipeline with both required jobs. Without a token, Studio reads the signed snapshot or packaged baseline.
2. Compare the draft with main and production. Copy drafts before leaving or discarding. Validate checks syntax, join keys and physical schema compatibility. SQL fixtures run in GitLab.
3. Push a fresh querytide/ branch. Review the merge request, including changes to expected answers. Main changes block stale pushes. Reapply edits after refreshing. If the merge request API fails after a successful commit, use the branch link.
4. With the CI template installed, a passing protected main push runs sync_studio. Run release_models manually in that pipeline to update production AI schemas and instructions across all projects. Jobs use GitLab ID tokens independent of the administrator credential. Restrict changes to main and CI scripts. The server trusts authorized jobs on that branch.
5. If sync fails, inspect the job and retry. Studio can independently pull a validated revision with the connected token. After reviewing the revision, the owner can use Promote verified main to recheck the current commit and CI before publishing it. The optional connectivity job checks anonymous rejection without a token. A green pipeline alone does not prove promotion. Verify the release job and production revision. To undo a release, choose a previous revision in Studio and confirm. Four previous releases are retained. This restores AI context only. Git history, data and sandbox state remain unchanged.

## Correct a flagged answer

1. Open **More → Flagged answers** and choose a question. The page shows the reasons, the flagged SQL and how it was scoped.
2. Correct the SQL and add other wordings if they mean the same. The question must stand alone, because its words are what finds the answer. If the question already has a reviewed answer, the form opens with that answer's question and wordings, and your correction replaces it.
3. **Compare results** runs both queries on the real data. It also makes a small sample on which the two queries differ. If no sample tells them apart, the page says so and the test checks only the new query.
4. **Send to GitLab** opens a merge request that adds the question, the accepted SQL and the test to `querytide/<dataset>/checks.json`. These become public. The pipeline fails if the accepted SQL gives another result, or if the flagged SQL passes too.
5. Merge it and run release_models. The flag leaves the list once the site gives the corrected answer.

Merge one correction for a dataset before you send the next, because both add to the end of the same file. If two overlap, open the second under **Sent to GitLab** and send it again. A site built before reviewed answers existed must be redeployed before the first release that has one.

## CI/CD design review

| Official reference | QueryTide choice and boundary |
| --- | --- |
| [Zenlytic Context Manager](https://docs.zenlytic.com/data-modeling/context_manager/branches-and-context-manager.md) | Restrict editing to the administrator and review skills and schema changes on a branch. The owner initiates edits and reviews before publishing. |
| [Rill cloud editing](https://docs.rilldata.com/developers/deploy/cloud-editing) and [GitLab deployment](https://docs.rilldata.com/developers/deploy/deploy-dashboard/deploy-from-cli) | Browser authoring and exact-commit automation. Use short-lived job identities for delivery. |
| [Looker CI](https://cloud.google.com/looker/docs/continuous-integration) and [advanced deployment](https://cloud.google.com/looker/docs/advanced-deploy-mode) | Separate join validation, executable SQL examples and revision-specific production promotion. Fixture results cover the examples in checks.json. |
| [dbt CI](https://docs.getdbt.com/docs/deploy/continuous-integration) | Show which files affect AI, checks or dashboard previews. Run all four projects because the suite is small. There is no inferred downstream dashboard lineage. |
| [Microsoft Fabric deployment pipelines](https://learn.microsoft.com/en-us/fabric/cicd/deployment-pipelines/understand-the-deployment-process) | Isolate staged files from live context, compare revisions and preserve target credentials and physical database bindings. |
| [Databricks bundles](https://docs.databricks.com/aws/en/dev-tools/bundles/) and [Metabase serialization](https://www.metabase.com/docs/latest/installation-and-operation/serialization) | Assemble versioned files once per pipeline. Release the same artifact after review. |
| [Omni documentation](https://docs.omni.co/llms.txt) and [Lightdash validation APIs](https://docs.lightdash.com/workflow/set-up-ci-cd) | Git-backed editing and validation before review. Chart-level validation and temporary preview warehouses remain outside this implementation. |

The comparison uses public documentation. No commercial tenants were tested.
