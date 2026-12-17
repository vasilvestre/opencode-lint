import test from "node:test";
import assert from "node:assert/strict";
import { analyze, isError, shapeOf, splitSegments } from "../src/core.mjs";

test("shapeOf skips env assignments, cd prefixes and wrappers", () => {
  assert.equal(shapeOf("CI=true npm test").token, "npm");
  assert.equal(shapeOf("cd /repo && git status").token, "git");
  assert.equal(shapeOf("rtk git status").token, "git");
  assert.equal(shapeOf("sudo -E nice -n 10 grep foo").token, "grep");
  assert.equal(shapeOf("/usr/bin/curl https://x").token, "curl");
  assert.equal(shapeOf("").token, "");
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
  const report = analyze(records, { thrashRepeats: 3, repeat: { minSessions: 1, share: 0 } });
  assert.ok(report.findings.find((f) => f.kind === "repeat"));
});

test("analyze reports a repeat that clears the session floor", () => {
  const records = [
    ...Array.from({ length: 25 }, (_, i) =>
      Array.from({ length: 3 }, () => ({ session: `loop${i}`, command: "make build", status: "completed" })),
    ).flat(),
    ...Array.from({ length: 75 }, (_, i) => ({ session: `idle${i}`, command: "git status", status: "completed" })),
  ];
  const report = analyze(records, {});
  const finding = report.findings.find((f) => f.kind === "repeat" && f.token === "make");
  assert.ok(finding, "expected a repeat finding");
  assert.equal(finding.count, 25);
});

test("analyze ignores a repeat in 13 sessions out of 1708", () => {
  const records = [
    ...Array.from({ length: 13 }, (_, i) =>
      Array.from({ length: 3 }, () => ({ session: `loop${i}`, command: "git status", status: "completed" })),
    ).flat(),
    ...Array.from({ length: 1695 }, (_, i) => ({ session: `idle${i}`, command: "echo hi", status: "completed" })),
  ];
  const report = analyze(records, {});
  assert.equal(report.totals.sessions, 1708);
  assert.equal(report.findings.some((f) => f.kind === "repeat"), false);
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

test("analyze counts the grep after a cd prefix in a chain", () => {
  const report = analyze(
    [{ session: "s1", command: "cd x && grep -rn foo src", status: "completed" }],
    {},
  );
  assert.equal(report.totals.calls, 1);
  assert.equal(report.histogram.find((row) => row.token === "grep")?.count, 1);
});

test("analyze counts every segment separated by a semicolon", () => {
  const report = analyze(
    [{ session: "s1", command: "cat f; sed -i s/a/b/ f", status: "completed" }],
    {},
  );
  assert.equal(report.totals.calls, 1);
  assert.equal(report.histogram.find((row) => row.token === "cat")?.count, 1);
  assert.equal(report.histogram.find((row) => row.token === "sed")?.count, 1);
});

test("a separator inside quotes does not split a segment", () => {
  assert.deepEqual(splitSegments('echo "a && b" && grep x').map((s) => s.trim()), [
    'echo "a && b"',
    "grep x",
  ]);
  const report = analyze(
    [{ session: "s1", command: 'grep -rn "foo && sed -i x" src', status: "completed" }],
    {},
  );
  assert.equal(report.histogram.find((row) => row.token === "grep")?.count, 1);
  assert.equal(report.histogram.find((row) => row.token === "sed"), undefined);
});

test("analyze skips empty segments between separators", () => {
  const report = analyze(
    [{ session: "s1", command: "grep x && && ; | wc -l", status: "completed" }],
    {},
  );
  assert.equal(report.totals.calls, 1);
  assert.equal(report.histogram.find((row) => row.token === "grep")?.count, 1);
  assert.equal(report.histogram.find((row) => row.token === "wc")?.count, 1);
});
