# Contributing

`devguard-scan` is a single-author, zero-dependency secret scanner with two
faces: a static browser page and a Node CLI / GitHub Action that share one
engine. Contributions are welcome, but the two invariants below are not
negotiable, because the project's entire claim rests on them.

## The two invariants

**1. Nothing leaves the browser.** The page must not reference `fetch`,
`XMLHttpRequest`, `WebSocket`, `sendBeacon`, analytics, or any off-origin
resource. This is checked statically by `npm run csp` rather than by reading,
because reading does not survive the next edit. A PR that adds a network call
to the browser bundle cannot be accepted, however useful the feature.

**2. Zero dependencies.** `package.json` has no `dependencies` and no
`devDependencies`, and that is a feature, not an oversight — a secret scanner
people paste credentials into should have no supply chain. Node's standard
library only.

## Before you start

- Search existing issues and pull requests first.
- Open an issue before larger work, especially anything touching detection
  rules — a rule change is a parity change (see below).
- Typo fixes, docs corrections and test additions can go straight to a PR.

## Local dev setup

```bash
git clone https://github.com/WRG-11/devguard-scan.git
cd devguard-scan
npm test          # no install step -- there is nothing to install
```

To try the browser page, serve the folder over http and open it, for example
`python3 -m http.server 8080` (`py -3` on Windows). `app.js` is an ES module, and
browsers block module scripts on `file://`. There is no build step.

## What `npm test` actually checks

Each of these exists because something slipped past the previous set:

| script | what it protects |
| --- | --- |
| `contract` | parity with the canonical `wrg_devguard` `scan-secrets` engine. On 2026-07-21 the canonical `DEFAULT_INCLUDE` gained `**/*.env.*` and `**/*.cfg`, this port did not, and `fixtures/` exercised neither -- a corpus-based check cannot see a divergence the corpus does not contain. It also compares the include/exclude case modes (contract version 2): a port that matched include exactly would still pass every list comparison and skip `Web.Config`. |
| `contract-selftest` | that the contract check itself still fails when it should |
| `canary` | each provider-token rule fires on a value built at run time, and respects its line and placeholder boundaries |
| `csp` | invariant 1, statically |
| `smoke-ui` | the page still loads and scans |
| `smoke` | the CLI's argument parsing and output |
| `smoke-exit` | the `0` / `1` / `2` exit-code contract -- `2` is a configuration error, deliberately distinct from `1` (findings) so a broken invocation cannot read as a clean scan |
| `eol` | LF line endings; the repo stores LF and a CRLF flip makes every diff unreadable |
| `node-version` | every Node release the action and the workflows install is one the test matrix runs |
| `docs` | the rule table, sample output, file and step lists, size cap and action outputs in the docs match the code |
| `stamp` | README metric markers match the code (`readme_stamp.mjs --check`) |

`npm run glob-corpus && npm run glob-parity` is a separate differential check
of the two matchers against CPython: the include/exclude list matcher
(`matchAny`, against a copy of the canonical glob translation, in both case
modes) and the allowlist matcher (`fnmatchCase`, against `fnmatch`). It needs
Python and is not part of `npm test`; run it when you touch matching.

## Files

```
index.html   static SPA (inline CSS, no CDN, strict CSP)
theme.js     pre-paint theme init (external so script-src can stay 'self')
app.js       UI glue (intake → scan → render); no network APIs
scan.js      shared engine — runs in browser AND Node (single source of truth)
bin/scan.mjs filesystem CLI over the same engine (see "Use it in CI" in the README)
action.yml   GitHub Action wrapper around bin/scan.mjs
package.json type:module (zero runtime deps)
fixtures/    synthetic parity corpus
parity/      contract.json — the canonical rule/glob lists, generated upstream
scripts/     contract_check.mjs · contract_selftest.mjs · contract_digest.mjs
             csp_check.mjs · readme_stamp.mjs · provider_canary.mjs
             node_version_check.mjs · node_version_selftest.mjs
             docs_check.mjs · docs_selftest.mjs
             js_reference_dump.mjs · py_reference_dump.py · parity_compare.py
             glob_corpus.py · glob_parity_check.mjs
             ui_smoke.mjs · cli_smoke.mjs · exit_code_smoke.mjs
             eol_check.mjs · run_parity.ps1
```

## Bar for accepting a PR

- `npm test` green.
- A new or changed detection rule needs a fixture that fires on the
  vulnerable form and stays silent on the fixed one, plus the canonical-engine
  parity implication stated in the PR body.
- Counts in the README are stamped, not typed: run `npm run stamp` rather
  than editing a number by hand.
- No new dependency, in either `dependencies` or `devDependencies`.
- No network call reachable from the browser page.

## Commit messages

Conventional commit style:

- `feat(rules): detect <provider> tokens`
- `fix(cli): --exclude was ignored after --allowlist`
- `docs: correct the exit-code table`

## Security issues

Do not open a public issue for a vulnerability in this scanner. Use GitHub
Security Advisories:

- https://github.com/WRG-11/devguard-scan/security/advisories

A scanner that mis-reports is a security problem: a false negative on a live
credential is in scope, not just code execution.
