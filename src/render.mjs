const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const pct = (share) => `${(share * 100).toFixed(1)}%`;

const bar = (share, severity = "") =>
  `<span class="bar ${severity}"><span style="width:${Math.min(share * 100, 100).toFixed(1)}%"></span></span>`;

export function render(report, { title = "opencode-lint report", source = "" } = {}) {
  const { totals, histogram, findings, generatedAt } = report;
  const maxCount = histogram.length ? histogram[0].count : 1;

  const findingRows = findings.length
    ? findings
        .map(
          (f) => `<tr>
      <td><span class="sev ${f.severity}">${f.severity}</span></td>
      <td><code>${esc(f.token)}</code></td>
      <td class="num">${f.count}</td>
      <td class="num">${f.bare ?? ""}</td>
      <td class="share">${bar(f.share, f.severity)}<span class="pct">${pct(f.share)}</span></td>
      <td>${f.alternative ? `<code>${esc(f.alternative)}</code>` : ""}</td>
      <td class="why">${esc(f.why ?? "")}</td>
    </tr>`,
        )
        .join("\n")
    : `<tr><td colspan="6" class="empty">No finding above the thresholds. Nothing to fix.</td></tr>`;

  const histRows = histogram
    .map(
      (h) => `<tr>
      <td><code>${esc(h.token)}</code></td>
      <td class="num">${h.count}</td>
      <td class="share">${bar(h.count / maxCount)}</td>
      <td>${h.alternative ? `<code>${esc(h.alternative)}</code>` : ""}</td>
    </tr>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { --bg:#0f1115; --panel:#171a21; --line:#242a35; --text:#d7dce5; --dim:#8b95a7;
          --high:#ff6b6b; --medium:#e3b341; --low:#57ab5a; --accent:#6ea8fe; }
  * { box-sizing:border-box }
  body { margin:0; padding:32px 20px 64px; background:var(--bg); color:var(--text);
         font:15px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif }
  main { max-width:1000px; margin:0 auto }
  h1 { font-size:22px; margin:0 0 4px }
  .meta { color:var(--dim); font-size:13px; margin-bottom:28px }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; margin-bottom:32px }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:14px 16px }
  .card b { display:block; font-size:26px; font-weight:650; letter-spacing:-.02em }
  .card span { color:var(--dim); font-size:12px; text-transform:uppercase; letter-spacing:.06em }
  h2 { font-size:15px; margin:32px 0 10px; color:var(--dim); text-transform:uppercase; letter-spacing:.06em }
  table { width:100%; border-collapse:collapse; background:var(--panel); border:1px solid var(--line); border-radius:10px; overflow:hidden }
  th,td { text-align:left; padding:9px 12px; border-bottom:1px solid var(--line); vertical-align:middle }
  th { font-size:11px; text-transform:uppercase; letter-spacing:.06em; color:var(--dim); cursor:pointer; user-select:none }
  tr:last-child td { border-bottom:0 }
  td.num { text-align:right; font-variant-numeric:tabular-nums; width:80px }
  td.share { width:190px }
  .bar { display:inline-block; width:110px; height:7px; background:#242a35; border-radius:4px; overflow:hidden; vertical-align:middle }
  .bar > span { display:block; height:100%; background:var(--accent) }
  .bar.high > span { background:var(--high) } .bar.medium > span { background:var(--medium) } .bar.low > span { background:var(--low) }
  .pct { color:var(--dim); font-size:12px; margin-left:8px; font-variant-numeric:tabular-nums }
  code { font:12.5px ui-monospace,SFMono-Regular,Menlo,monospace; color:#e6edf3; background:#1e2430; padding:1px 5px; border-radius:4px }
  .sev { font-size:10.5px; text-transform:uppercase; letter-spacing:.06em; padding:2px 7px; border-radius:999px; border:1px solid }
  .sev.high { color:var(--high); border-color:var(--high) } .sev.medium { color:var(--medium); border-color:var(--medium) } .sev.low { color:var(--low); border-color:var(--low) }
  .why { color:var(--dim); font-size:13px }
  .empty { color:var(--dim); text-align:center; padding:24px }
  footer { margin-top:36px; color:var(--dim); font-size:12.5px; border-top:1px solid var(--line); padding-top:14px }
</style>
<main>
  <h1>${esc(title)}</h1>
  <p class="meta">${esc(source)} &middot; generated ${esc(generatedAt.slice(0, 16).replace("T", " "))} &middot; first token only, no command text is stored</p>

  <div class="cards">
    <div class="card"><b>${totals.calls.toLocaleString("en")}</b><span>shell calls</span></div>
    <div class="card"><b>${totals.sessions.toLocaleString("en")}</b><span>sessions</span></div>
    <div class="card"><b>${totals.distinctTokens.toLocaleString("en")}</b><span>distinct commands</span></div>
    <div class="card"><b>${totals.withAlternative.toLocaleString("en")}</b><span>with a better tool</span></div>
  </div>

  <h2>Findings (${findings.length})</h2>
  <table id="findings">
    <thead><tr><th>severity</th><th>command</th><th class="num">calls</th><th class="num">bare</th><th>share</th><th>try</th><th>why</th></tr></thead>
    <tbody>
${findingRows}
    </tbody>
  </table>

  <h2>Command histogram</h2>
  <table id="histogram">
    <thead><tr><th>first token</th><th class="num">calls</th><th>relative</th><th>try</th></tr></thead>
    <tbody>
${histRows}
    </tbody>
  </table>

  <footer>
    <a href="https://github.com/vasilvestre/opencode-lint">opencode-lint</a> reads a local session database and reports
    the shape of shell usage. It keeps the first token and counts, never the command line, so a report is safe to share.
  </footer>
</main>
<script>
  document.querySelectorAll("table").forEach((table) => {
    table.querySelectorAll("th").forEach((th, index) => {
      th.addEventListener("click", () => {
        const body = table.tBodies[0];
        const rows = [...body.rows];
        const numeric = th.classList.contains("num");
        const dir = th.dataset.dir === "asc" ? -1 : 1;
        th.dataset.dir = th.dataset.dir === "asc" ? "desc" : "asc";
        rows.sort((a, b) => {
          const x = a.cells[index].textContent.trim();
          const y = b.cells[index].textContent.trim();
          return numeric ? dir * (Number(x.replace(/\\D/g, "")) - Number(y.replace(/\\D/g, ""))) : dir * x.localeCompare(y);
        });
        rows.forEach((row) => body.appendChild(row));
      });
    });
  });
</script>
</html>
`;
}
