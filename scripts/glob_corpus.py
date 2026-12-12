#!/usr/bin/env python3
"""Oracle side of the glob differential harness.

Two matchers in the canonical scanner are ported to scan.js, and they are NOT the
same matcher, so this emits two kinds of {pattern, path, expected} cases that
scripts/glob_parity_check.mjs replays against the JS engine:

``glob``     include/exclude lists. The canonical `wrg_devguard.common.match_any`
             translates the project's glob subset (``**`` / ``*`` / ``?``) to a
             regex and calls ``fullmatch``. ``_glob_to_regex`` below is a verbatim
             copy of that translation (stdlib ``re`` only), so Python IS the
             contract and no private source is needed to replay it. Every case runs
             twice, with ``ignore_case`` False and True, because the contract
             (``glob_ignore_case``) says include matches case-insensitively and
             exclude case-sensitively.

``fnmatch``  an allowlist rule's ``file`` field, which the canonical CLI matches
             with ``fnmatch.fnmatch`` (character classes, ``*`` crossing ``/``).
             ``fnmatchcase`` is used here, not ``fnmatch``: ``fnmatch`` applies
             ``os.path.normcase`` first, so it is case-insensitive on Windows and
             case-sensitive elsewhere, and the harness would report the same JS code
             as correct or broken depending on which OS ran it.

The scan-level parity harness (js_reference_dump / py_reference_dump /
parity_compare) only exercises whichever globs the default lists happen to contain.
This one sweeps the matchers themselves, which is where the divergences hid:
``[^abc]`` and ``[]]`` in fnmatch, and, for the list matcher, root-level
directories under a deeper path, case folding and ``.`` not matching a newline.

Case folding is the part that cannot be assumed: ``re.IGNORECASE`` treats U+0131,
U+0130, U+017F and U+212A as case variants of ``i``, ``s`` and ``k``, which a plain
``toLowerCase()`` does not. CASE_PROBES below pins those.

Usage: python scripts/glob_corpus.py <out.json>
"""
from __future__ import annotations

import fnmatch
import functools
import itertools
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONTRACT = HERE.parent / "parity" / "contract.json"


# --- verbatim copy of wrg_devguard.common._glob_to_regex / match_any ----------
@functools.lru_cache(maxsize=None)
def _glob_to_regex(pattern: str, ignore_case: bool = False) -> re.Pattern[str]:
    out: list[str] = []
    i, n = 0, len(pattern)
    while i < n:
        if pattern[i : i + 3] == "**/":
            out.append("(?:.*/)?")
            i += 3
        elif pattern[i : i + 3] == "/**" and i + 3 == n:
            out.append("(?:/.*)?")
            i += 3
        elif pattern[i : i + 2] == "**":
            out.append(".*")
            i += 2
        elif pattern[i] == "*":
            out.append("[^/]*")
            i += 1
        elif pattern[i] == "?":
            out.append("[^/]")
            i += 1
        else:
            out.append(re.escape(pattern[i]))
            i += 1
    return re.compile("".join(out), re.IGNORECASE if ignore_case else 0)


def glob_expected(path: str, pattern: str, ignore_case: bool) -> bool:
    return _glob_to_regex(pattern, ignore_case).fullmatch(path) is not None


# --- glob cases ----------------------------------------------------------------
def contract_patterns() -> list[str]:
    """The real default lists, read from the contract this repo already ships."""
    doc = json.loads(CONTRACT.read_text(encoding="utf-8"))
    return list(doc["include"]) + list(doc["exclude"])


STRUCTURAL_PATTERNS = [
    "*", "**", "?", "**/", "/**", "a/**", "**/a", "a/**/b", "**/**", "a**b", "a*", "*a", "?x", "x?",
    "*.py", "src/*.py", "src/**/*.py", "a/b/c.txt", "node_modules", ".git", ".env", ".env.*",
    "**/*.PY", "**/.ENV", "**/*Web.Config",
    # `/**` is special only at the very end; elsewhere it is a literal "/" and a `**`
    "a/**b", "**/x.py", "src/**/x.py", "src/**x",
    # regex metacharacters that MUST stay literal, and characters fnmatch would treat as classes
    "a.b", "a+b", "a(b)c", "a|b", "a{2}", "a$b", "a^b", "[abc].py", "[!abc].py", "a[b", "x]y",
    # multi-star shapes -- the ReDoS family the linear matcher exists for
    "*a*b*", "**/*a*/*b*", "*.*.*",
]

# Pairs that exercise Python's re.IGNORECASE folding beyond ASCII. Each pattern is
# replayed against each path, with both case modes, and the answer comes from
# `re` itself. U+212A is the Kelvin sign, U+017F the long s, U+0131 the dotless i.
CASE_PATTERNS = [
    "**/*.ini", "**/*.sql", "**/*.sh", "**/*.yml", "**/*.json", "**/*.ts", "**/*.md",
    "k.py", "s.py", "i.py", "\xb5.txt", "\u03bc.txt", "\xdf.txt", "\u1e9e.txt",
    "\u03c3.txt", "\u03c2.txt", "\u03b9.txt", "\u0345.txt", "\u1fbe.txt", "\u0432.txt", "\u1c80.txt",
    "\u01c6.txt", "\u01c5.txt", "\u01c4.txt", "\u1e61.txt", "\u1e9b.txt", "\ufb05.txt", "\ufb06.txt",
]
CASE_PROBES = [
    "i", "I", "\u0130", "\u0131", "s", "S", "\u017f", "k", "K", "\u212a", "\xb5", "\u03bc", "\u039c",
    "\xdf", "\u1e9e", "\u03c3", "\u03c2", "\u03a3", "\u03b9", "\u0399", "\u0345", "\u1fbe", "\u0432",
    "\u0412", "\u1c80", "\u01c6", "\u01c5", "\u01c4", "\u1e61", "\u1e9b", "\u1e60", "\ufb05", "\ufb06",
    "SS", "ss", "ae", "\xe6", "\xc6",
]


def glob_paths() -> list[str]:
    """Paths replayed against the default and structural patterns (not the case probes)."""
    dirs = [
        "", "src/", "node_modules/pkg/lib/", "x/node_modules/pkg/", ".git/hooks/", "tests/unit/deep/",
        "_tmp1/a/", ".tmp/x/y/", "Node_Modules/pkg/", "TESTS/unit/",
    ]
    names = ["x", ".env"]
    exts = ["py", "PY", "env", "ENV", "cfg", "Json", "SQL", "config", "envrc", "lock"]
    out = {f"{d}{n}.{e}" for d, n, e in itertools.product(dirs, names, exts)}
    out |= {
        "", "x", "x/", "/x", "a//b", ".env", ".env.local", ".ENV.LOCAL", "setup.cfg", "Web.Config", "web.config",
        "WEB.CONFIG", ".envrc", ".ENVRC", "a.b", "a+b", "a(b)c", "a|b", "a{2}", "a$b", "a^b", "a[b", "x]y",
        "abc", "a.py", "b.py", "ac", "aXc", "file7.txt", "aaab", "dot.dot.py", "UPPER.PY", "sp ace.py",
        # a newline: `.` does not match it, `[^/]` does
        "a\nb/x.py", "a\nb.py", "x.py\n", "\nx.py", "a/\n/x.py",
        # a newline as the first character a leading `**/` could consume, at the start and after a prefix
        "\n/x.py", "src/\n/x.py",
        # a non-BMP character is one code point in Python and two UTF-16 units in JS
        "a/\U0001f600.py", "\U0001f600/x.py", "x.\U0001f600", "a\U0001f600b.py",
        # ...and as a literal of the PATTERN (the pattern "\U0001f600.py" is one code point too)
        "\U0001f600.py", "\U0001f600",
        # no "/" where a pattern shape needs one: "a" + "b" must not match "a/**b" or "a/**/b"
        "ab", "ax/b", "a/b", "a/x/b", "a/xb", "srcfoo/x.py", "src/x.py", "srcx", "src/x", "src/a/x.py",
    }
    return sorted(out)


def case_paths() -> list[str]:
    """Paths replayed against CASE_PATTERNS only: one probe character per slot."""
    out = {"a/x.sql", "a/x.ini", "a/x.sh", "a/x.yml", "a/x.json", "a/x.ts", "a/x.md", "a/x.SQL"}
    for probe in CASE_PROBES:
        out.add(f"{probe}.txt")
        out.add(f"{probe}.py")
        out.add(f"a/x.{probe}ql")
        out.add(f"a/x.{probe}ni")
        out.add(f"a/x.{probe}h")
    return sorted(out)


def emit_glob_cases() -> list[dict]:
    groups = [
        (list(dict.fromkeys(contract_patterns() + STRUCTURAL_PATTERNS + ["\U0001f600.py", "a?b.py", "?.py"])),
         glob_paths()),
        (CASE_PATTERNS, case_paths()),
    ]
    cases = []
    for patterns, paths in groups:
        for pattern in patterns:
            for path in paths:
                for ignore_case in (False, True):
                    cases.append({
                        "kind": "glob", "pattern": pattern, "path": path,
                        "ignore_case": ignore_case, "expected": glob_expected(path, pattern, ignore_case),
                    })
    return cases


# --- fnmatch cases (allowlist `file`) --------------------------------------------
FNMATCH_PATTERNS = [
    "*.py", "*.js", "*.mjs", "*.ts", "*.json", "*.yml", "*.yaml", "*.toml",
    "*.env", ".env", ".env.*", "*.txt", "*.md", "*.rst", "*.cfg", "*.ini",
    "**/*.py", "**/node_modules/**", "**/.git/**", "node_modules", ".git",
    "*.lock", "*.min.js", "**/dist/**", "**/build/**",
    "src/*.py", "src/**/*.py", "a/b/c.txt", "*", "**", "?", "??.py", "a?c",
    "[abc].py", "[!abc].py", "[^abc].py", "[a-z]*.py", "file[0-9].txt",
    "[]].py", "[a-]x", "[[]y", "[!]a]z", "[abc", "[]",
    "a.b", "a+b", "a(b)c", "a|b", "a{2}", "a$b", "a^b", "back" + chr(92) + "slash",
    "dot.dot.py", "plus+.py", "paren(1).py",
    "*a*b*", "**/*a*/*b*", "*.*.*",
]
FNMATCH_PATHS = [
    "x.py", "x.js", ".env", ".env.local", "a.b", "a+b", "a(b)c", "a|b",
    "a{2}", "a$b", "a^b", "back" + chr(92) + "slash", "abc", "a", "ab",
    "abc.py", "b.py", "^.py", "].py", "-x", "[y", "[abc", "[]",
    "file7.txt", "file77.txt", "aXc", "ac", "az", "]z",
    "src/x.py", "src/deep/x.py", "src/a/b/c/x.py", "a/b/c.txt", "c.txt",
    "node_modules/pkg/index.js", "x/node_modules/pkg/i.js", ".git/config",
    "dist/app.min.js", "build/out.js", "a/b/dist/x.js",
    "aaab", "aaaa", "dot.dot.py", "plus+.py", "paren(1).py",
    "", "x", "x/", "UPPER.PY", "sp ace.py",
]


def emit_fnmatch_cases() -> list[dict]:
    return [
        {"kind": "fnmatch", "pattern": pat, "path": p, "ignore_case": False,
         "expected": fnmatch.fnmatchcase(p, pat)}
        for pat in FNMATCH_PATTERNS
        for p in FNMATCH_PATHS
    ]


def main() -> int:
    cases = emit_glob_cases() + emit_fnmatch_cases()
    out = sys.argv[1] if len(sys.argv) > 1 else "glob_corpus.json"
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(cases, fh, ensure_ascii=False)
    glob = [c for c in cases if c["kind"] == "glob"]
    fnm = [c for c in cases if c["kind"] == "fnmatch"]
    hits = sum(1 for c in cases if c["expected"])
    print(f"glob corpus: {len(cases)} cases ({len(glob)} glob, {len(fnm)} fnmatch), "
          f"{hits} match / {len(cases) - hits} no-match -> {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
