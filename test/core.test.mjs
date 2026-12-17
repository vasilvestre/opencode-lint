import test from "node:test";
import assert from "node:assert/strict";
import { analyze, isError, shapeOf } from "../src/core.mjs";

test("shapeOf skips env assignments, cd prefixes and wrappers", () => {
  assert.equal(shapeOf("CI=true npm test").token, "npm");
  assert.equal(shapeOf("cd /repo && git status").token, "git");
  assert.equal(shapeOf("rtk git status").token, "git");
  assert.equal(shapeOf("sudo -E nice -n 10 grep foo").token, "grep");
  assert.equal(shapeOf("/usr/bin/curl https://x").token, "curl");
  assert.equal(shapeOf("").token, "");
});

test("analyze counts every segment of a chained command", () => {
  const records = [
    ...Array.from({ length: 20 }, () => ({ session: "s1", command: "cd /repo && grep -rn foo src", status: "completed" })),
    { session: "s2", command: "cat file; sed -n 1p file", status: "completed" },
    { session: "s3", command: "echo 'a && b' | grep -q x", status: "completed" },
  ];
  const report = analyze(records, { alternatives: { grep: { alt: "rg", why: "faster" } } });
  const substitution = report.findings.find((f) => f.kind === "substitution" && f.token === "grep");
  assert.ok(substitution, "expected grep from the second half of the chain");
  assert.equal(substitution.count, 21);
  const byToken = Object.fromEntries(report.histogram.map((r) => [r.token, r.count]));
  assert.equal(byToken.cat, 1);
  assert.equal(byToken.sed, 1);
  assert.equal(byToken.cd, 20);
  assert.equal(byToken.echo, 1);
  assert.equal(report.totals.calls, 44);
});

test("analyze flags a command that has a cheaper replacement", () => {
  const records = Array.from({ length: 40 }, (_, i) => ({ session: `s${i % 2}`, command: `grep -rn foo src`, status: "completed" }));
  const report = analyze(records, { alternatives: { grep: { alt: "rg", why: "faster" } } });
  const substitution = report.findings.find((f) => f.kind === "substitution");
  assert.ok(substitution, "expected a substitution finding");
  assert.equal(substitution.token, "grep");
  assert.equal(substitution.count, 40);
  assert.equal(substitution.alternative, "rg");
  assert.equal(substitution.severity, "high");
});

test("analyze ignores a rare command under the share threshold", () => {
  const records = [
    ...Array.from({ length: 999 }, () => ({ session: "a", command: "git status", status: "completed" })),
    { session: "a", command: "grep x", status: "completed" },
  ];
  const report = analyze(records, { alternatives: { grep: { alt: "rg", why: "" } }, minShare: 0.005 });
  assert.equal(report.findings.filter((f) => f.kind === "substitution").length, 0);
});

test("analyze reports a command with a high failure share", () => {
  const records = Array.from({ length: 60 }, (_, i) => ({
    session: `s${i}`,
    command: "cargo test",
    status: i < 30 ? "error" : "completed",
  }));
  const report = analyze(records, { errorRate: { minCalls: 50, share: 0.2 } });
  const finding = report.findings.find((f) => f.kind === "error-rate");
  assert.ok(finding);
  assert.equal(finding.count, 60);
});

test("analyze reports identical commands repeated inside one session", () => {
  const records = Array.from({ length: 3 }, () => ({ session: "s1", command: "make build", status: "completed" }));
  const report = analyze(records, { thrashRepeats: 3 });
  assert.ok(report.findings.find((f) => f.kind === "repeat"));
});

test("analyze never keeps the command text in the report", () => {
  const records = [{ session: "s1", command: "token=SECRETVALUE curl -H 'authorization: bearer abc' https://x", status: "completed" }];
  const report = analyze(records, {});
  assert.equal(JSON.stringify(report).includes("SECRETVALUE"), false);
  assert.equal(JSON.stringify(report).includes("bearer"), false);
});

test("a call still running when the session ended is not a failure", () => {
  const records = Array.from({ length: 60 }, () => ({ session: "s1", command: "gh pr view 1", status: "running" }));
  const report = analyze(records, {});
  assert.equal(report.findings.some((f) => f.kind === "error-rate"), false);
  assert.ok(isError("error"));
  assert.equal(isError("running"), false);
  assert.equal(isError("completed"), false);
});
