#!/usr/bin/env node
// Solana New-Pool Scout — CLI entry point.
//
// Usage:
//   node src/scout.js                 live mode (needs COINGECKO_API_KEY)
//   node src/scout.js --demo          offline demo on bundled fixtures
//   node src/scout.js --limit 5 --pages 1 --out output
//
// Pipeline: fetch new Solana pools from CoinGecko onchain API -> enrich
// top candidates with token-info -> transparent risk score -> write
// per-token memos, a daily brief, run.json, and dashboard.html.

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CoinGeckoClient, resolveConfig } from './coingecko.js';
import { scorePool } from './score.js';
import { renderMemo, renderBrief } from './memo.js';
import { renderDashboard } from './dashboard.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

async function loadDotEnv() {
  const path = join(ROOT, '.env');
  if (!existsSync(path)) return;
  const text = await readFile(path, 'utf8');
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

function parseArgs(argv) {
  const args = { demo: false, limit: null, pages: null, out: join(ROOT, 'output') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--demo') args.demo = true;
    else if (a === '--limit') args.limit = Number(argv[++i]);
    else if (a === '--pages') args.pages = Number(argv[++i]);
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

const HELP = `Solana New-Pool Scout

  node src/scout.js [--demo] [--limit N] [--pages N] [--out DIR]

Modes:
  live   COINGECKO_API_KEY set in env or .env (see .env.example).
         COINGECKO_PLAN=pro (default) or demo selects the API host.
  demo   --demo flag, or no key present: runs on bundled fixtures
         labeled DEMO DATA so the pipeline works end-to-end offline.

Outputs (default ./output):
  dashboard.html        ranked pools with score breakdowns
  brief-YYYY-MM-DD.md   daily brief
  memos/*.md            per-token due-diligence memos
  run.json              machine-readable run record with sources
`;

export async function runScout({ demo = false, limit = 10, pages = 2, outDir } = {}) {
  const config = resolveConfig();
  const client = new CoinGeckoClient(config, { demo });
  const isDemo = client.demo;

  const { pools, source: poolsSource } = await client.fetchNewPools({ pages });
  const nowMs = isDemo ? Date.parse(poolsSource.fetchedAt) : Date.now();

  // Pre-rank by liquidity so token-info calls (rate-limited) go to the
  // most relevant candidates first.
  const candidates = [...pools]
    .sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0))
    .slice(0, limit);

  const ranked = [];
  for (const pool of candidates) {
    let info = null;
    let infoSource = null;
    if (pool.baseToken.address) {
      try {
        const res = await client.fetchTokenInfo(pool.baseToken.address);
        info = res.info;
        infoSource = res.source;
      } catch (err) {
        infoSource = { endpoint: `GET /onchain/networks/solana/tokens/${pool.baseToken.address}/info`, fetchedAt: new Date().toISOString(), mode: client.mode, error: String(err.message ?? err) };
      }
    }
    const scored = scorePool(pool, info, nowMs);
    const sym = (pool.baseToken.symbol ?? 'token').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const memoFile = `${sym}-${(pool.baseToken.address ?? 'unknown').slice(0, 6)}.md`;
    ranked.push({ pool, info, scored, memoFile, sources: { pools: poolsSource, info: infoSource } });
  }

  ranked.sort((a, b) => b.scored.score - a.scored.score);

  const generatedAt = new Date(nowMs).toISOString();
  await mkdir(join(outDir, 'memos'), { recursive: true });
  for (const r of ranked) {
    const memo = renderMemo({ pool: r.pool, info: r.info, scored: r.scored, sources: r.sources, demo: isDemo });
    await writeFile(join(outDir, 'memos', r.memoFile), memo);
  }
  const brief = renderBrief({ ranked, sources: { pools: poolsSource }, demo: isDemo, generatedAt });
  await writeFile(join(outDir, `brief-${generatedAt.slice(0, 10)}.md`), brief);
  const dashboard = renderDashboard({ ranked, sources: { pools: poolsSource }, demo: isDemo, generatedAt });
  await writeFile(join(outDir, 'dashboard.html'), dashboard);
  await writeFile(join(outDir, 'run.json'), JSON.stringify({
    generatedAt,
    mode: client.mode,
    demo: isDemo,
    sources: { pools: poolsSource },
    pools: ranked.map((r) => ({
      symbol: r.pool.baseToken.symbol,
      tokenAddress: r.pool.baseToken.address,
      poolAddress: r.pool.poolAddress,
      dex: r.pool.dex,
      score: r.scored.score,
      label: r.scored.label,
      coveragePct: r.scored.coveragePct,
      flags: r.scored.flags,
      memo: `memos/${r.memoFile}`,
      infoSource: r.sources.info,
    })),
  }, null, 2));

  return { ranked, demo: isDemo, mode: client.mode, outDir, generatedAt };
}

async function main() {
  await loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(HELP); return; }
  const limit = args.limit ?? Number(process.env.SCOUT_LIMIT ?? 10);
  const pages = args.pages ?? Number(process.env.SCOUT_PAGES ?? 2);
  const { ranked, demo, mode, outDir } = await runScout({ demo: args.demo, limit, pages, outDir: args.out });
  console.log(`Solana New-Pool Scout — mode: ${mode}${demo ? ' (DEMO DATA)' : ''}`);
  console.log(`Scanned and ranked ${ranked.length} pools:\n`);
  ranked.forEach((r, i) => {
    const sym = r.pool.baseToken.symbol ?? '?';
    console.log(`${String(i + 1).padStart(2)}. ${sym.padEnd(12)} score ${String(r.scored.score).padStart(5)}  ${r.scored.label.padEnd(14)} flags: ${r.scored.flags.length}`);
  });
  console.log(`\nDashboard: ${join(outDir, 'dashboard.html')}`);
  console.log(`Memos:     ${join(outDir, 'memos')}`);
  console.log('Data provided by CoinGecko — https://www.coingecko.com/en/api');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(`Scout failed: ${err.message}`);
    console.error('Tip: run with --demo to verify the pipeline offline, or check COINGECKO_API_KEY / COINGECKO_PLAN.');
    process.exit(1);
  });
}
