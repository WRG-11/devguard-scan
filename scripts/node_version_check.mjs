#!/usr/bin/env node
// Every Node release this repository installs must be one CI tests.
//
// action.yml pins a Node release for every consumer of the action. When the
// tested matrix moves on and that pin does not, consumers run a release nothing
// here exercises -- which is how Node 20 could stay pinned past its end of life.
//
// Answers: is each literal `node-version` in action.yml and in the workflows a
// member of the `node:` matrix in tests.yml. A pin or a matrix that cannot be
// read is a problem, not a pass.
// Does NOT answer whether those releases are still supported: the calendar is
// published by nodejs/Release and these checks do not use the network.
//
// Usage: node scripts/node_version_check.mjs    (exit 0 in step, 1 otherwise)
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MATRIX_FILE = "tests.yml";
const ACTION_FILE = "action.yml";

export function matrixVersions(workflow) {
  const list = workflow.match(/^\s*node:\s*\[([^\]]*)\]/m);
  return list ? [...list[1].matchAll(/\d+(?:\.\d+)*/g)].map((m) => m[0]) : [];
}

export function pinnedVersions(text) {
  // Expressions such as ${{ matrix.node }} do not start with a digit.
  return [...text.matchAll(/^\s*node-version:\s*['"]?(\d[\w.]*)/gm)].map((m) => m[1]);
}

export function problems(files) {
  const tested = matrixVersions(files[MATRIX_FILE] ?? "");
  if (!tested.length) return [`${MATRIX_FILE}: no node matrix could be read`];
  const found = [];
  if (!pinnedVersions(files[ACTION_FILE] ?? "").length) {
    found.push(`${ACTION_FILE}: no node-version pin could be read`);
  }
  for (const [name, text] of Object.entries(files)) {
    for (const version of pinnedVersions(text)) {
      if (!tested.includes(version)) {
        found.push(`${name}: installs Node ${version}, which the matrix (${tested.join(", ")}) does not test`);
      }
    }
  }
  return found;
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const workflows = join(root, ".github", "workflows");
  const files = { [ACTION_FILE]: readFileSync(join(root, ACTION_FILE), "utf-8") };
  for (const name of readdirSync(workflows).filter((n) => /\.ya?ml$/.test(n))) {
    files[name] = readFileSync(join(workflows, name), "utf-8");
  }
  const found = problems(files);
  for (const line of found) console.log(`FAIL  ${line}`);
  const pins = Object.values(files).reduce((sum, text) => sum + pinnedVersions(text).length, 0);
  console.log(`node version check: ${pins} pin(s), ${found.length} problem(s) -- ${found.length ? "FAIL" : "PASS"}`);
  process.exit(found.length ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
