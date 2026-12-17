# opencode-lint

Reads your local OpenCode v2 sessions and tells you where the agent uses the
wrong shell command. Bare `grep` 9 221 times in seventeen days when the `grep`
tool was right there, `sed -i` 2 128 times when the `edit` tool exists, `cat`
871 times when `read` does.

It is deterministic. Same database, same numbers, no model call, no API key, no
telemetry. It counts, it ranks, it explains.

## What it reads

OpenCode v2 stores every session in SQLite at `~/.local/share/opencode/opencode.db`.
Each tool call is one row in `session_part`, with the command in `data`, and the
agent name in `session_v2`. The tool reads those two tables, keeps the **first
token** of each command, and discards the rest.

It reads v2 only. The v1 tables (`part`, `message`) stopped receiving rows in
October 2026; a report built from them describes the past, so the tool refuses
to open a database that has no `session_part`.

That last part is the safety property: no command line, no argument, no
credential ever reaches the report. Only names and counts do, so a report is
safe to paste in an issue.

## Run it

```bash
node bin/opencode-lint.mjs
```

```
24 705 calls, 696 sessions, 13 findings
  sev    tool        calls   bare
  high   grep         9613   9221  rg
  high   sed          2130   2128  sd / edit
  medium ls           1243   1181  glob / eza
  medium cat           871    871  read / bat
  ...
wrote out/index.html and out/report.json
```

It writes two files: `out/index.html`, a single self-contained page with a
sortable table and bars, and `out/report.json` for anything else. No network,
no dependencies, no build step.

Options:

| Flag | Effect |
| --- | --- |
| `--db <path>` | read another SQLite file, same schema |
| `--from <json>` | read a records file instead of a database, for tests and demos |
| `--out <dir>` | where the two output files go, default `out` |
| `--rules <json>` | another rule file, default `rules.json` |
| `--title <text>` | page title |

A full scan of an 8 GB database takes about 4 seconds. Almost all of it is
SQLite reading the table, not the analysis: the counting pass is 89 ms.

## How it decides

Three findings, each computed from counts, never from a guess:

| Kind | Rule | Default |
| --- | --- | --- |
| `substitution` | the first token has a known replacement and is used often enough to matter | 0.5 % of all calls |
| `error-rate` | a command fails often enough that its flags are wrong | 20 % of 50 or more calls |
| `repeat` | the same command appears three times or more inside one session, in enough sessions to matter | 3 repeats, at least 20 sessions and 2 % of sessions |

A call still in flight when the session ended has status `running`. It counts as
a call, never as a failure.

Thresholds live in `rules.json`. Nothing else in the code knows about `grep` or
`rg`.

## Act on it

The report is input for an agent, not a to-do list. Most "try this" columns are
wrong on a given machine, because the binary may already be installed under
another name, or missing. So the prompt checks before it recommends.

Paste this into your agent, in the repository whose sessions you measured:

```
Read out/report.json, produced by opencode-lint.

For each substitution finding, in this order:
1. Run `command -v <binary>` for every binary the finding names. On Debian and
   Ubuntu the name may differ: fd is fdfind, bat is batcat.
2. If it is installed, install nothing. Give me the one line to add to
   AGENTS.md that makes the agent prefer it, and the file it belongs in.
3. If it is missing, install nothing. Give me the package name, the install
   command for this machine, and the download size. Ask me first.
4. If the finding names a tool the project already standardizes on, keep the
   project's tool.

For each repeat finding, install nothing. Give me the rule that stops the loop.

Skip any finding under 200 bare calls: the cost of a new binary outweighs the
tokens it saves.

Answer with one table (finding, bare calls, binary, installed, action, why in
one line), then a single diff for AGENTS.md. Run no install yourself.
```

Two rules make that prompt safe. It never installs, so the decision stays
yours. And it reads `out/report.json`, which holds counts and tool names only,
so you can paste it anywhere: no command line, no argument, no token.

A reasonable first pass on this machine: `rg` was already installed, so the
action is one line in `AGENTS.md`, and `fd`, `bat`, `eza`, `xh` and `sd` were
not, so the answer was five questions rather than five installs.

## Teach it a new replacement

Open `rules.json`, add one row under `alternatives`, done. No build, no release,
no test to update.

```json
"grep": { "alt": "rg", "why": "ripgrep skips ignored files and is faster" }
```

`wrappers` is the list of prefixes to look through before taking the first
token. It holds `sudo`, `env`, `nice`, and `rtk`, because a wrapper would
otherwise hide every command behind it.

## What it does not do

- It does not price anything, and it does not show a usage dashboard. Use
  `oc-stats` for tokens and spend, or `ccusage opencode daily --json` for a
  scriptable figure.
- It is OpenCode-only. It does not read Claude Code JSONL, Codex logs, or shell
  history yet. The analysis is pure, so a new reader is one file next to
  `src/sqlite.mjs`.
- It does not call a model. The "why" text is written by a human, once.

## Development

```bash
npm test        # node:test, no dependencies
npm run demo    # regenerate docs/ from the sample dataset
```

CI runs the tests on Node 22, 24 and 26. The Pages workflow rebuilds `docs/`
from `examples/sample.json` on every push to `main`, so the published page
never contains real session data.

## Next

```bash
git clone https://github.com/vasilvestre/opencode-lint
cd opencode-lint
node bin/opencode-lint.mjs
```
