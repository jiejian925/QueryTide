#!/bin/bash
# build.sh <clean QueryTide checkout with web/node_modules and Python packages installed> <output folder>
# Builds the Claude artifact edition from the same sources as the site. It changes the checkout, so use a copy.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd); mkdir -p "$2"; out=$(cd "$2" && pwd)
cd "$src"
[ -f hosted/_models.json ] || python build_browser.py
python "$here/apply.py" "$src"
{
  echo 'import {dated,guidance,said} from "./gitlab.mjs";import {inspect} from "./guard.mjs";import {reviewedFor,wording,wordings} from "./reviewed.mjs";import {receipts} from "./receipt.mjs";import {route} from "./rollup.mjs";'
  cat "$here/server-head.mjs" web/compiler.mjs web/analysis.mjs "$here/claude-provider.mjs" cloud/intelligence.mjs "$here/server-tail.mjs"
} > web/server.mjs
cp "$here/entry.ts" web/entry.ts
cd web
node_modules/.bin/tsc --noEmit --skipLibCheck --jsx react-jsx --target es2022 --module esnext --moduleResolution bundler main.tsx
node_modules/.bin/esbuild entry.ts --bundle --jsx=automatic --minify --platform=browser --outfile="$out/app.js"
node_modules/.bin/esbuild records-worker.ts --bundle --minify --platform=browser --outfile="$out/records.js"
cd ../hosted
cp style.css studio.css archivo.woff2 sql-wasm.wasm "$out/"
for db in delivery flights racing; do
  cp $db.json $db.schema.json "$out/"
  base64 -w0 $db.bin > "$out/$db.txt"
  base64 -w0 $db.records.bin > "$out/$db.records.txt"
  base64 -w0 ../.querytide/replicas/$db.gz > "$out/$db.warehouse.txt"
done
python - "$out" <<'P'
import json,sys
m=json.load(open("_models.json")); m["models"].pop("commerce"); json.dump(m,open(sys.argv[1]+"/models.json","w"))
n=json.load(open("_names.json")); json.dump(n,open(sys.argv[1]+"/names.json","w"))
P
cp "$here/index.html" "$out/"
