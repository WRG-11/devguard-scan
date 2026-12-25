#!/usr/bin/env node
// Tie the documentation's lists and sample output to the code.
//
// readme_stamp.mjs already stamps the counts. The things around them are typed
// by hand and drift on their own: the rule table, the example output, the file
// and test-step lists, the default size cap and the action's output names.
//
// Answers: do those match the code as it is now. Does NOT judge prose, links or
// claims about releases. The glob case count is checked where the corpus exists
// (glob_parity_check.mjs).
//
// Usage: node scripts/docs_check.mjs    (exit 0 in step, 1 otherwise)
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { MAX_FILE_BYTES, SECRET_RULES } from "../scan.js";

const FINDING = /^ {2}(ERROR|WARNING) /;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function exampleProblems(readme, output) {
  const block = readme.match(/node bin\/scan\.mjs fixtures\n```\n\n```\n([\s\S]*?)\n```/)?.[1];
  if (!block) return ["example: the sample output block was not found"];
  const real = output.trimEnd().split("\n");
  const shown = block.split("\n").filter((line) => line && !/\(\d+ more lines\)/.test(line));
  const found = [];
  let at = 0;
  for (const line of shown) {
    const next = real.indexOf(line, at);
    if (next < 0) found.push(`example: not in the real output, or out of order: ${line.trim()}`);
    else at = next + 1;
  }
  const elided = Number(block.match(/\((\d+) more lines\)/)?.[1] ?? 0);
  const total = real.filter((line) => FINDING.test(line)).length;
  const listed = shown.filter((line) => FINDING.test(line)).length;
  if (listed + elided !== total) found.push(`example: ${listed} shown + ${elided} more, the scan finds ${total}`);
  return found;
}

export function problems(docs) {
  const { readme, contributing, packageJson, actionYml, parityScript, scriptNames, rules, maxBytes, output } = docs;
  const found = exampleProblems(readme, output);

  const table = [...readme.matchAll(/^\| `([a-z_]+)`\s+\| (ERROR|WARNING)/gm)].map((m) => `${m[1]} ${m[2]}`);
  if (!same(table, rules.map((r) => `${r.id} ${r.severity}`))) {
    found.push("rule-table: the README table differs from SECRET_RULES (ids, severities or order)");
  }

  const files = contributing.split("## Files")[1]?.split("```")[1] ?? "";
  for (const name of scriptNames) {
    if (!files.includes(name)) found.push(`files-block: scripts/${name} is not listed in CONTRIBUTING.md`);
  }

  const scripts = JSON.parse(packageJson).scripts;
  const rows = [...contributing.matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => scripts[m[1]] ?? "");
  for (const [, file] of scripts.test.matchAll(/scripts\/(\w+\.mjs)/g)) {
    if (!rows.some((command) => command.includes(`scripts/${file}`))) {
      found.push(`test-table: npm test runs ${file}, no row in CONTRIBUTING covers it`);
    }
  }

  const steps = readme.match(/steps of `run_parity\.ps1`:\n\n((?:\d+\. .*\n(?: {3}.*\n)*)+)/)?.[1] ?? "";
  const listed = [...steps.matchAll(/^\d+\. /gm)].length;
  const total = Number(parityScript.match(/\[\d+\/(\d+)\]/)?.[1] ?? 0);
  if (!listed || listed !== total) found.push(`parity-steps: README lists ${listed}, run_parity.ps1 has ${total}`);

  for (const [name, text] of [["README.md", readme], ["action.yml", actionYml]]) {
    if (!new RegExp(`default ${maxBytes}\\b`).test(text)) found.push(`size-cap: ${name} does not say default ${maxBytes}`);
  }

  const declared = [...(actionYml.split(/^outputs:/m)[1]?.split(/^runs:/m)[0] ?? "").matchAll(/^ {2}([a-z-]+):/gm)];
  const written = readme.match(/^Outputs: ([\s\S]*?)\. /m)?.[1] ?? "";
  if (!same([...written.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]), declared.map((m) => m[1]))) {
    found.push("outputs: the README list differs from the outputs in action.yml");
  }
  return found;
}

export function repositoryDocs(root) {
  const read = (...parts) => readFileSync(join(root, ...parts), "utf-8").replace(/\r\n/g, "\n");
  let output = "";
  try {
    output = execFileSync(process.execPath, ["bin/scan.mjs", "fixtures"], { cwd: root, encoding: "utf-8" });
  } catch (error) {
    output = error.stdout ?? ""; // exit 1 is the expected result: the fixtures hold findings
  }
  return {
    readme: read("README.md"),
    contributing: read("CONTRIBUTING.md"),
    packageJson: read("package.json"),
    actionYml: read("action.yml"),
    parityScript: read("scripts", "run_parity.ps1"),
    scriptNames: readdirSync(join(root, "scripts")),
    rules: SECRET_RULES,
    maxBytes: MAX_FILE_BYTES,
    output,
  };
}

function main() {
  const found = problems(repositoryDocs(join(dirname(fileURLToPath(import.meta.url)), "..")));
  for (const line of found) console.log(`FAIL  ${line}`);
  console.log(`docs check: ${found.length} problem(s) -- ${found.length ? "FAIL" : "PASS"}`);
  process.exit(found.length ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
