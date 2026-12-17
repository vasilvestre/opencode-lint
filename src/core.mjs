// Pure analysis: no filesystem, no database, so the tests run without a session.
export const DEFAULTS = {
  wrappers: ["rtk", "sudo", "time", "env", "nohup", "command", "exec", "nice", "stdbuf", "xargs"],
  alternatives: {},
  minShare: 0.005,
  thrashRepeats: 3,
  errorRate: { minCalls: 50, share: 0.2 },
};

const ASSIGNMENT = /^\s*(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/;
const CD_PREFIX = /^\s*(?:cd|pushd)\s+[^\s;&|]+\s*(?:&&|;)\s*/;

// Split a command chain quote-aware on &&, ||, | and ; so each segment is counted.
function splitChain(command) {
  const parts = [];
  let buf = "";
  let quote = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      buf += ch;
      if (ch === quote && command[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    const two = command.slice(i, i + 2);
    if (two === "&&" || two === "||") {
      parts.push(buf);
      buf = "";
      i += 1;
      continue;
    }
    if (ch === "|" || ch === ";") {
      parts.push(buf);
      buf = "";
      continue;
    }
    buf += ch;
  }
  parts.push(buf);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Collapse a shell command to its first meaningful token, past wrappers and prefixes. */
export function shapeOf(command, wrappers = DEFAULTS.wrappers) {
  let rest = String(command ?? "").replace(ASSIGNMENT, "").replace(CD_PREFIX, "");
  let token = "";
  let wrapped = false;
  for (let i = 0; i < 6; i += 1) {
    const words = rest.split(/[\s;|&<>()]+/).filter(Boolean);
    if (words.length === 0) return { token: "", args: "", wrapped };
    token = words[0];
    const base = token.split("/").pop();
    if (!wrappers.includes(base)) {
      return { token: base, args: rest.slice(rest.indexOf(token) + token.length), wrapped };
    }
    wrapped = true;
    rest = rest.slice(rest.indexOf(token) + token.length);
    // A wrapper carries its own flags and numbers: `sudo -E`, `nice -n 10`, `xargs -0`.
    rest = rest.replace(/^\s*(?:-\S+\s+|\d+\s+)+/, "");
  }
  return { token: token.split("/").pop(), args: "", wrapped };
}

export function isError(status) {
  if (typeof status !== "string") return false;
  const s = status.toLowerCase();
  // "running" is a call still in flight when the session ended, not a failure.
  return s !== "completed" && s !== "running";
}

function severityOf(share) {
  if (share >= 0.05) return "high";
  if (share >= 0.01) return "medium";
  return "low";
}

export function analyze(records, config = {}) {
  const cfg = { ...DEFAULTS, ...config, errorRate: { ...DEFAULTS.errorRate, ...(config.errorRate || {}) } };
  let total = 0;
  const counts = new Map();
  const bare = new Map();
  const errorCounts = new Map();
  const sessions = new Set();
  const tokenSessions = new Map();
  const seen = new Map();
  const thrash = new Map();

  for (const record of records) {
    for (const segment of splitChain(String(record.command ?? ""))) {
      const { token, wrapped } = shapeOf(segment, cfg.wrappers);
      if (!token) continue;
      total += 1;
      sessions.add(record.session);
      counts.set(token, (counts.get(token) || 0) + 1);
      if (!wrapped) bare.set(token, (bare.get(token) || 0) + 1);
      if (!tokenSessions.has(token)) tokenSessions.set(token, new Set());
      tokenSessions.get(token).add(record.session);
      if (isError(record.status)) errorCounts.set(token, (errorCounts.get(token) || 0) + 1);

      const key = `${record.session}\u0000${segment.replace(/\s+/g, " ").trim()}`;
      const seenCount = (seen.get(key) || 0) + 1;
      seen.set(key, seenCount);
      if (seenCount === cfg.thrashRepeats) thrash.set(token, (thrash.get(token) || 0) + 1);
    }
  }

  const rows = [...counts.entries()]
    .map(([token, count]) => {
      const rule = cfg.alternatives[token];
      return {
        token,
        count,
        bare: bare.get(token) || 0,
        share: total ? (bare.get(token) || 0) / total : 0,
        errors: errorCounts.get(token) || 0,
        errorShare: count ? (errorCounts.get(token) || 0) / count : 0,
        alternative: rule?.alt ?? null,
        why: rule?.why ?? null,
        sessions: tokenSessions.get(token).size,
      };
    })
    .sort((a, b) => b.count - a.count);

  const findings = [];
  for (const row of rows) {
    if (row.alternative && row.share >= cfg.minShare) {
      findings.push({
        kind: "substitution",
        severity: severityOf(row.share),
        token: row.token,
        count: row.count,
        bare: row.bare,
        share: row.share,
        alternative: row.alternative,
        why: row.why,
        detail: `${row.bare} bare calls to ${row.token} (${row.count - row.bare} already go through a wrapper), ${row.alternative} covers the same ground`,
      });
    }
    if (row.count >= cfg.errorRate.minCalls && row.errorShare >= cfg.errorRate.share) {
      findings.push({
        kind: "error-rate",
        severity: row.errorShare >= 0.4 ? "high" : "medium",
        token: row.token,
        count: row.count,
        share: row.errorShare,
        alternative: null,
        why: "a high failure share means the calls need different flags, not more retries",
        detail: `${row.errors} of ${row.count} ${row.token} calls failed`,
      });
    }
    // A repeat matters by how many sessions it costs, so it shares the substitution floor.
    if ((thrash.get(row.token) || 0) / Math.max(sessions.size, 1) >= cfg.minShare) {
      findings.push({
        kind: "repeat",
        severity: "medium",
        token: row.token,
        count: thrash.get(row.token),
        share: thrash.get(row.token) / Math.max(sessions.size, 1),
        alternative: null,
        why: "the same command repeated inside one session is a loop, not progress",
        detail: `${thrash.get(row.token)} sessions repeated an identical ${row.token} command ${cfg.thrashRepeats} or more times`,
      });
    }
  }

  const order = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count);

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      calls: total,
      sessions: sessions.size,
      distinctTokens: counts.size,
      withAlternative: rows.filter((r) => r.alternative).reduce((sum, r) => sum + r.count, 0),
    },
    histogram: rows.slice(0, 25),
    findings,
  };
}
