set -eu
node cloud/package.mjs
# Before the test engine below, because this one packages the site again.
node cloud/test-models.mjs
web/node_modules/.bin/esbuild web/browser.ts --bundle --platform=browser --format=esm --outfile=hosted/test-engine.mjs
trap 'rm -f hosted/test-engine.mjs' EXIT
node cloud/test-guard.mjs
node accuracy/test-score.mjs
node accuracy/run.mjs check
node accuracy/run.mjs check unseen
node accuracy/run.mjs pairs
node cloud/test-rollup.mjs rules
node cloud/test-scope.mjs
node cloud/test-receipt.mjs
node cloud/test-view.mjs
node cloud/test-boards.mjs
node cloud/verify.mjs
node cloud/test-studio.mjs
node cloud/test-reviewed.mjs
