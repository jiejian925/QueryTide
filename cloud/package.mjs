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
fs.writeFileSync(
  path + "/index.js",
  fs.readFileSync("web/compiler.mjs", "utf8") + "\n" + fs.readFileSync("cloud/seed.mjs","utf8") + "\n" + fs
    .readFileSync("cloud/worker.mjs", "utf8")
    .replace(/JSON.parse\(["']QUERYTIDE_ASSETS["']\)/, JSON.stringify(assets)),
);
