import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readBashCalls } from "../src/sqlite.mjs";

function fixture(rows) {
  const dir = mkdtempSync(join(tmpdir(), "opencode-lint-"));
  const path = join(dir, "opencode.db");
  const db = new DatabaseSync(path);
  db.exec("create table session_v2 (id text primary key, agent text)");
  db.exec("create table session_part (message_id text, session_id text, ordinal int, type text, data text)");
  db.prepare("insert into session_v2 values ('s1', 'explore')").run();
  const insert = db.prepare("insert into session_part values (?, ?, ?, ?, ?)");
  rows.forEach((data, i) => insert.run("m1", "s1", i, "tool", JSON.stringify(data)));
  db.close();
  return { path, dir };
}

test("readBashCalls reads v2 session_part tool calls only", () => {
  const { path, dir } = fixture([
    { name: "shell", state: { status: "completed", input: { command: "grep -rn foo src" } } },
    { name: "read", state: { status: "completed", input: { filePath: "/x" } } },
    { name: "bash", state: { status: "error", input: { command: "sed -i s/a/b/ x" } } },
  ]);
  try {
    const calls = readBashCalls(path);
    assert.deepEqual(
      calls.map((c) => [c.command, c.status, c.agent]),
      [["grep -rn foo src", "completed", "explore"], ["sed -i s/a/b/ x", "error", "explore"]],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readBashCalls says so when the database predates v2", () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-lint-"));
  const path = join(dir, "opencode.db");
  new DatabaseSync(path).close();
  try {
    assert.throws(() => readBashCalls(path), /v1, and opencode-lint reads v2 only/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
