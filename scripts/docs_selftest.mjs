#!/usr/bin/env node
// Prove docs_check.mjs fails when it should: each case breaks one thing in the
// repository's own documents and expects the matching complaint.
//
// Usage: node scripts/docs_selftest.mjs    (exit 0 if every case holds)
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { problems, repositoryDocs } from "./docs_check.mjs";

const docs = repositoryDocs(join(dirname(fileURLToPath(import.meta.url)), ".."));
let failed = 0;

function expect(name, tag, change) {
  const broken = { ...docs, ...change };
  const changed = Object.keys(change).some((key) => JSON.stringify(change[key]) !== JSON.stringify(docs[key]));
  const got = problems(broken);
  const ok = changed && got.some((line) => line.startsWith(`${tag}:`));
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${changed ? "" : " (the break did not change the input)"}`);
}

const readme = (from, to) => ({ readme: docs.readme.replace(from, to) });

expect("sample line that the scan does not print", "example", readme("app.env.local:12:19", "app.env.local:1:1"));
expect("sample count of hidden lines is off", "example", readme("(11 more lines)", "(12 more lines)"));
expect("a finding the sample does not account for", "example", { output: `${docs.output}  ERROR   x:1:1  y  z\n` });
expect("sample block gone", "example", readme("node bin/scan.mjs fixtures\n```\n\n```\n", "\n"));
expect("rule missing from the table", "rule-table", { rules: docs.rules.slice(1) });
expect("severity changed in the engine", "rule-table", {
  rules: docs.rules.map((r, i) => (i ? r : { ...r, severity: "WARNING" })),
});
expect("new script not listed", "files-block", { scriptNames: [...docs.scriptNames, "new_thing.mjs"] });
expect("new test step without a row", "test-table", {
  packageJson: docs.packageJson.replace('"test": "', '"test": "node scripts/new_thing.mjs && '),
});
expect("parity script grows a step", "parity-steps", { parityScript: docs.parityScript.replaceAll("/8]", "/9]") });
expect("parity list not found", "parity-steps", readme("steps of `run_parity.ps1`:", "steps:"));
expect("size cap changed", "size-cap", { maxBytes: docs.maxBytes * 2 });
expect("action gains an output", "outputs", {
  actionYml: docs.actionYml.replace(/^outputs:\n/m, "outputs:\n  new-output:\n"),
});

const quiet = problems(docs);
if (quiet.length) failed++;
console.log(`${quiet.length ? "FAIL" : "PASS"}  the documents as they are pass${quiet.length ? `: ${quiet}` : ""}`);

console.log(`docs self-test: ${failed ? "FAIL" : "PASS"}`);
process.exit(failed ? 1 : 0);
