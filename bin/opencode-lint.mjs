#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { analyze } from "../src/core.mjs";
import { readBashCalls, OPENCODE_DB } from "../src/sqlite.mjs";
import { render } from "../src/render.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

function flag(name, fallback = null) {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : (args[at + 1] ?? true);
}

const out = resolve(flag("out", "out"));
const rulesPath = resolve(flag("rules", join(here, "../rules.json")));
const rules = JSON.parse(readFileSync(rulesPath, "utf8"));

let records;
let source;
const fromFile = flag("from");
if (fromFile) {
  records = JSON.parse(readFileSync(resolve(fromFile), "utf8"));
  source = `dataset ${resolve(fromFile)}`;
} else {
  const dbPath = flag("db", OPENCODE_DB);
  const started = Date.now();
  records = readBashCalls(dbPath);
  source = `database read in ${((Date.now() - started) / 1000).toFixed(1)}s`;
}

const report = analyze(records, rules);
const body = render(report, { title: flag("title", "opencode-lint report"), source });

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(join(out, "index.html"), body);

const top = report.findings.slice(0, 5);
console.log(`${report.totals.calls.toLocaleString("en")} calls, ${report.totals.sessions.toLocaleString("en")} sessions, ${report.findings.length} findings`);
console.log("  sev    tool        calls   bare");
for (const f of top) console.log(`  ${f.severity.padEnd(6)} ${f.token.padEnd(10).slice(0, 10)} ${String(f.count).padStart(6)} ${String(f.bare ?? "-").padStart(6)}  ${f.alternative ?? ""}`);
console.log(`\nwrote ${join(out, "index.html")} and ${join(out, "report.json")}`);
