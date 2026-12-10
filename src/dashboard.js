// Static dashboard generator — one self-contained HTML file, no external
// assets, so it can be hosted anywhere (GitHub Pages, IPFS, file://).
// CoinGecko attribution is shown wherever data appears, per the
// CoinGecko attribution guide.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const usd = (v) => (v === null || v === undefined ? 'n/a'
  : `$${v.toLocaleString('en-US', { maximumFractionDigits: v < 1 ? 6 : 0 })}`);
const pct = (v) => (v === null || v === undefined ? 'n/a' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);

function scoreClass(score) {
  if (score >= 70) return 'good';
  if (score >= 50) return 'mid';
  if (score >= 35) return 'warn';
  return 'bad';
}

function breakdownRows(scored) {
  return scored.breakdown.map((b) => `
        <tr>
          <td>${esc(b.label)}</td>
          <td class="pts">${b.points === null ? 'excluded' : `${b.points} / ${b.max}`}</td>
          <td>${esc(b.input)}</td>
          <td class="formula">${esc(b.formula)}</td>
        </tr>`).join('');
}

function poolCard(r, rank) {
  const { pool, scored } = r;
  const sym = pool.baseToken.symbol ?? '?';
  const flags = scored.flags.length
    ? `<ul class="flags">${scored.flags.map((f) => `<li>⚠️ ${esc(f)}</li>`).join('')}</ul>`
    : '<p class="noflags">No hard risk flags triggered.</p>';
  return `
  <article class="card">
    <header>
      <div class="rank">#${rank}</div>
      <div class="title">
        <h3>${esc(sym)} <span class="pair">${esc(pool.name ?? '')}</span></h3>
        <p class="sub">${esc(pool.dex ?? 'DEX n/a')} · Solana · pool <code>${esc(pool.poolAddress ?? 'n/a')}</code></p>
      </div>
      <div class="score ${scoreClass(scored.score)}">
        <div class="score-num">${scored.score}</div>
        <div class="score-label">${esc(scored.label)}</div>
        <div class="bar"><span style="width:${Math.max(2, scored.score)}%"></span></div>
      </div>
    </header>
    <div class="metrics">
      <div><span>Liquidity</span><strong>${usd(pool.reserveUsd)}</strong></div>
      <div><span>24h volume</span><strong>${usd(pool.volumeH24Usd)}</strong></div>
      <div><span>Price</span><strong>${usd(pool.baseTokenPriceUsd)}</strong></div>
      <div><span>1h / 24h</span><strong>${pct(pool.priceChangeH1Pct)} / ${pct(pool.priceChangeH24Pct)}</strong></div>
      <div><span>Age</span><strong>${scored.ageHours === null ? 'n/a' : `${scored.ageHours.toFixed(1)}h`}</strong></div>
      <div><span>FDV</span><strong>${usd(pool.fdvUsd)}</strong></div>
    </div>
    ${flags}
    <details>
      <summary>Score breakdown — every point traced to its source value</summary>
      <table>
        <thead><tr><th>Component</th><th>Points</th><th>Input (sourced)</th><th>Formula</th></tr></thead>
        <tbody>${breakdownRows(scored)}</tbody>
      </table>
      <p class="coverage">Model coverage ${scored.coveragePct}% — unavailable inputs are excluded and the total renormalized, never estimated.</p>
    </details>
    <p class="memo-link">📄 <a href="memos/${esc(r.memoFile)}">Full due-diligence memo (Markdown)</a></p>
  </article>`;
}

export function renderDashboard({ ranked, sources, demo, generatedAt }) {
  const cards = ranked.map((r, i) => poolCard(r, i + 1)).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Solana New-Pool Scout — ranked new pools</title>
<style>
  :root { color-scheme: dark; --bg:#0b0f14; --card:#121a23; --line:#22303f; --text:#e6edf3; --muted:#8fa3b5; --good:#2fbf71; --mid:#d8b93a; --warn:#e07b39; --bad:#e0483e; --accent:#4cc38a; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; background:var(--bg); color:var(--text); }
  .wrap { max-width: 960px; margin: 0 auto; padding: 28px 18px 48px; }
  h1 { font-size: 28px; margin: 0 0 6px; }
  .lede { color: var(--muted); line-height: 1.55; margin: 0 0 8px; }
  .demo-banner { background:#3a2b12; border:1px solid #8a6a2a; color:#ffd88a; padding:10px 14px; border-radius:8px; margin:14px 0; font-weight:600; }
  .source { color: var(--muted); font-size: 13px; margin: 6px 0 20px; }
  .source code { color: var(--accent); }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:18px; margin:0 0 16px; }
  .card header { display:flex; gap:14px; align-items:flex-start; }
  .rank { font-size:22px; font-weight:800; color:var(--muted); min-width:44px; }
  .title { flex:1; min-width:0; }
  .title h3 { margin:0; font-size:20px; }
  .pair { color:var(--muted); font-weight:400; font-size:14px; }
  .sub { color:var(--muted); font-size:12.5px; margin:4px 0 0; word-break:break-all; }
  .score { text-align:right; min-width:120px; }
  .score-num { font-size:30px; font-weight:800; line-height:1; }
  .score-label { font-size:12px; color:var(--muted); margin:3px 0 6px; }
  .bar { height:7px; background:#1c2836; border-radius:4px; overflow:hidden; }
  .bar span { display:block; height:100%; }
  .score.good .score-num { color:var(--good); } .score.good .bar span { background:var(--good); }
  .score.mid .score-num { color:var(--mid); } .score.mid .bar span { background:var(--mid); }
  .score.warn .score-num { color:var(--warn); } .score.warn .bar span { background:var(--warn); }
  .score.bad .score-num { color:var(--bad); } .score.bad .bar span { background:var(--bad); }
  .metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:10px; margin:16px 0 6px; }
  .metrics div { background:#0e151f; border:1px solid var(--line); border-radius:8px; padding:9px 11px; }
  .metrics span { display:block; color:var(--muted); font-size:11.5px; text-transform:uppercase; letter-spacing:.04em; }
  .metrics strong { font-size:15.5px; }
  .flags { color:#ffb4a2; margin:10px 0 4px; padding-left:18px; line-height:1.5; font-size:14px; }
  .noflags { color:var(--accent); font-size:14px; margin:10px 0 4px; }
  details { margin-top:10px; }
  summary { cursor:pointer; color:var(--accent); font-size:14px; }
  table { width:100%; border-collapse:collapse; margin-top:10px; font-size:13px; }
  th, td { border-bottom:1px solid var(--line); padding:7px 8px; text-align:left; vertical-align:top; }
  th { color:var(--muted); font-weight:600; }
  td.pts { white-space:nowrap; font-weight:700; }
  td.formula { color:var(--muted); }
  .coverage { color:var(--muted); font-size:12.5px; }
  .memo-link a { color:var(--accent); }
  footer { color:var(--muted); font-size:13px; line-height:1.6; border-top:1px solid var(--line); margin-top:28px; padding-top:16px; }
  footer a, .lede a { color:var(--accent); }
</style>
</head>
<body>
<div class="wrap">
  <h1>🔭 Solana New-Pool Scout</h1>
  <p class="lede">An autonomous agent that scouts newly created Solana DEX pools, scores each one with a fully transparent risk model, and writes a sourced due-diligence memo per token. Every number below traces to a CoinGecko API field — expand any breakdown to see the exact input and formula behind each point.</p>
  ${demo ? '<div class="demo-banner">DEMO DATA — this dashboard was generated from bundled sample fixtures, not live market data. Run with a CoinGecko API key for live results.</div>' : ''}
  <p class="source">Generated ${esc(generatedAt)} · Source: <code>${esc(sources.pools.endpoint)}</code> fetched ${esc(sources.pools.fetchedAt)} (${esc(sources.pools.mode)}) · Token checks: <code>GET /onchain/networks/solana/tokens/{address}/info</code></p>
  ${cards}
  <footer>
    <p>Data provided by <a href="https://www.coingecko.com/en/api" rel="noopener">CoinGecko</a> (onchain DEX data powered by GeckoTerminal). Solana network id: <code>solana</code>.</p>
    <p>Scores are structural risk screens based only on the sourced inputs shown — they are not financial advice and do not predict price movement. Always verify contracts and teams independently.</p>
    <p>Built for the Superteam Earn × CoinGecko “Long Tail” hackathon, AI Agents track.</p>
  </footer>
</div>
</body>
</html>
`;
}
