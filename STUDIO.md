# QueryTide Model Studio · standalone walkthrough

For the deployed website, use the [hosted GitLab and release guide](STUDIO-CICD.md).

A metric change should be as easy to review as a code change. Each database in the Developer tab has a separate local Git repository, set of model files, preview query and optional GitLab project. The dashboard uses the released version.

[![Editing the delivery model on a feature branch with the example GitLab connection](media/studio.png)](media/studio.png)

*The screenshot uses a simulated GitLab project named team/models. The app starts with local Git.*

## Use the hosted Studio

Open [Developer](https://querytide.vibrantgoldfish3.chatgpt.site/#studio) with the configured administrator account. Start with step 1 below and choose **Publish to workspace** for an unlinked project. Hosted branch history lives in cloud storage. GitLab is the remote Git repository. Enter a project token through the connection panel in your browser. The token stays in tab memory and goes directly to GitLab.com. Reconnect after refreshing. See [web edition](CLOUD.md) for access and privacy details.

## Optional reference server

Use Python 3.12 and Git 2.28 or newer on your PATH. Run these commands in the extracted project. The UI is prebuilt.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python run.py
```

Open [Developer](http://127.0.0.1:8765/#studio) and select **Delivery orders**. These steps work offline once dependencies are installed. No LLM key is needed.

1. Choose **New branch** and enter `feature/late-orders`. A branch starts from the selected commit. Drafts remain in the current browser tab under their original branch and revision. Commit before closing the tab or refreshing after someone else changes that branch.
2. In `delivery.yml`, append the indented metric below inside `metrics`. This gives the business term “missed promise” the same definition as a late order.
3. Open `preview.yml`. In the plan change `metric` to `missed_promise`. Set the value under `expected_values` for `'2018-05-01'` to `77`. The previous test expected a ratio. Keeping it will demonstrate a failed check even though both queries return two months.
4. Choose **Diff** to compare with the live model. **Validate & preview** runs the branch query read-only. Inspect the two rows and **Show SQL** with the bound parameters.
5. Enter a message and choose **Commit changes**. For an unlinked project use **Publish locally** and review the diff. This advances local `main` only if it is an ancestor of the candidate. The dashboard reloads the catalog. Replay still uses the original example questions. Use a preview plan or live planner to query a new metric.
6. To undo a release, make a new branch from current `main`. Open **History**, restore a previous revision as a draft, inspect the diff and commit it. Use the same release process.

```yaml
  missed_promise:
    op: count_late
    description: Delivered after the promised day.
```

### Project boundaries

| Connection | Model and guidance | Seed preview | GitLab folder |
|---|---|---|---|
| Delivery orders · DuckDB | `delivery.yml`, `compare-delivery.md` | 2 months, May 2018 = 77 / 1,023 | `querytide/delivery/` |
| NYC flights · SQLite | `flights.yml` with inline skill | 12 months, January 2013 = 6,201 / 26,398 | `querytide/flights/` |
| Formula 1 · DuckDB | `racing.yml` with inline skill | 10 seasons, 2017 = 60 / 400 | `querytide/racing/` |

Each project also contains `preview.yml`. A test specifies one plan, a required `expected_groups` from 1 to 100 and optional `expected_values` keyed by quoted bucket labels. Use fractional values for ratios. The local engine compares values within relative tolerance 1e-8 or absolute tolerance 1e-10. Test fixtures are versioned with the model. Use public or synthetic examples for shared projects.

You can edit descriptions, skills, supported metrics and tests. Delivery also supports metric synonyms. Counts use `count` and either `count_late` or the database's predefined `event`. Ratios divide an event count by a count and require names ending in `_rate` for chart formatting. Existing metric operations, dimensions, joins, date coverage and database bindings stay fixed. Adding a database or an event predicate requires a compiler change. The editor accepts no executable SQL, shell scripts or custom connection strings.

## Connect one project to GitLab

1. Use an **existing, initialized** GitLab project with at least one commit. A README is enough. A separate project per database keeps access, releases and branches independent. Protect the default branch and require merge requests, approvals and successful pipelines in GitLab. Enable a runner able to use the Python image and install PyYAML.
2. Create an expiring [project access token](https://docs.gitlab.com/user/project/settings/project_access_tokens/) with Developer access and `api` scope for the commits and merge request APIs. Access token availability depends on the GitLab plan. Use only a trusted GitLab instance. For self-managed GitLab set `QUERYTIDE_GITLAB_URL` to its HTTPS base URL before starting QueryTide. The default is `https://gitlab.com`.
3. Select the database, choose **Connect GitLab**, check the displayed host and enter the numeric project ID. Enter the token in the password field or inject it using the corresponding server environment variable. Use `QUERYTIDE_DELIVERY_TOKEN`, `QUERYTIDE_FLIGHTS_TOKEN` or `QUERYTIDE_RACING_TOKEN`. **Verify & connect** checks the project and branch. It does not create a repository.
4. If the remote already contains the model, use **Check default branch** to inspect and adopt the current release before starting a new branch. For a fresh project, create a branch from main. An initial push can use the seed files.
5. Choose **Push branch**. On a new model project, review the [generated job](http://127.0.0.1:8765/studio/pipeline.yml) and select **Add .gitlab-ci.yml if absent** to install it with the model. If a pipeline already exists, integrate the downloaded job in your own root configuration. Preserve its name, `querytide_model`, and allow merge request and default branch pipelines in your workflow rules. An existing CI file is never overwritten.
6. Choose **Open merge request**. Studio reuses a matching open request when available. **Check pipeline** refreshes the latest branch or matching merge request result. Review model changes and CI changes in GitLab, then merge there.
7. **Check default branch** finds the latest pipeline for the exact default branch commit and requires success for both that pipeline and the `querytide_model` job. Review the local production diff. **Publish to dashboard** checks the revision and CI again, validates the model and runs its data test before updating local production. A changed SHA requires a fresh review. GitLab enforces reviewer identity and approval rules. Studio does not merge requests or automatically deploy after a merge.

### What sync does

Studio sends a snapshot of changed model files in one [GitLab commit](https://docs.gitlab.com/api/commits/). It preserves unrelated repository files. The optional CI file is the only write outside the dataset folder. Local and remote commit IDs differ. Database files, query result sets, local configuration and tokens are outside the upload list. Branch names, commit messages, model text and expected values are shared. Keep sensitive text out of them.

- **Pull from GitLab** imports an existing feature branch or updates the selected tracked branch. Use names like `feature/late-orders` with at most one slash, letters, digits, hyphens and underscores. Suggestions show up to 100 unprotected branches. Enter another supported name directly if needed.
- Studio checks the last observed remote revision and sends per-file `last_commit_id` guards for updates. It never force pushes. If the remote advanced, pull and review. For unpushed work, explicitly select the backup option before pulling. Studio preserves a `recovery/<commit>` branch. Reapply the desired changes manually. There is no automatic three-way merge.
- A branch behind local main needs a fresh branch from main. If a remote branch was removed after merge, start a new branch. History shows the last ten commits. Refresh before retrying after a transport error and check GitLab for a completed commit.
- **Disconnect project** removes local tracking and the in-memory token. It leaves GitLab unchanged and re-enables local publishing. An environment credential remains available until removed from the server environment. Reconnect after changing the host or default branch.

### Trust and CI boundaries

Run the single-worker server on loopback for one trusted developer. The Developer API checks the host, peer, origin when present and a custom header. The app has no multi-user authentication or server-side roles. Local users who control this machine can alter local releases. Keep the server private. Store the workspace on a private disk.

Local bare repositories and tracking metadata live under `.querytide/<dataset>/` or the directory in `QUERYTIDE_HOME`. Back up this directory to preserve development history. Tokens entered through the UI stay in process memory until disconnect or restart. Browser session storage holds drafts. The server never runs code from the GitLab project. Review all CI files and runner permissions before triggering remote pipelines. In live mode the hosted planner receives the released model context including skill instructions.

The downloadable CI job embeds [portable validation](studio/checks.py). It checks file size, duplicate keys, common credential patterns, supported operations, ratio references, skill presence and preview structure without database access. Local preview, commit, push, import and release also use the actual compiler and data. A passing pipeline alone cannot establish data accuracy. The standalone HTML demo has no Developer controls.

## Workflow research

| Product documentation | Design applied here |
|---|---|
| [Zenlytic branches and Context Manager](https://docs.zenlytic.com/data-modeling/context_manager/branches-and-context-manager) | Branch edits, comparison with production and validation before release. |
| [Looker version control and deployment](https://cloud.google.com/looker/docs/version-control-and-deploying-changes) | Personal development branches and a separate production action. |
| [Lightdash CI/CD](https://docs.lightdash.com/workflow/set-up-ci-cd) | Validate before merge and provide a preview. QueryTide runs that preview locally to keep the databases off the runner. |
| [Rill cloud editing](https://docs.rilldata.com/developers/deploy/cloud-editing) and [deployment](https://docs.rilldata.com/developers/deploy/deploy-dashboard/deploy-from-cli) | Browser model editing with a Git-backed review path. |
| GitLab [branches](https://docs.gitlab.com/api/branches/), [files](https://docs.gitlab.com/api/repository_files/), [merge requests](https://docs.gitlab.com/api/merge_requests/), [MR rules](https://docs.gitlab.com/ci/pipelines/merge_request_pipelines/), [pipelines](https://docs.gitlab.com/api/pipelines/) and [jobs](https://docs.gitlab.com/api/jobs/) | Feature-branch writes, explicit CI installation, review links and release checks against a specific revision. |

### Verification

Run `python -m pip install -r requirements-dev.txt` and `python -m pytest -q`. [Studio tests](tests/test_studio.py) use temporary Git repositories and the bundled databases. They execute the Python in the generated CI job and simulate GitLab HTTP responses, including moved branches, failed jobs and stale revisions. No GitLab write, runner, token or hosted model is needed for the tests. For a real integration check, complete the connection steps on a disposable model project and verify the merge request, pipeline and dashboard release.
