import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMemo, renderBrief } from '../src/memo.js';
import { renderDashboard } from '../src/dashboard.js';
import { scorePool } from '../src/score.js';

const NOW = Date.parse('2026-12-10T06:00:00.000Z');
const pool = {
  poolAddress: 'PoolTest111', name: 'TEST / SOL', dex: 'raydium',
  createdAt: '2026-12-09T06:00:00.000Z', baseTokenPriceUsd: 0.01,
  fdvUsd: 1_000_000, marketCapUsd: null, reserveUsd: 100_000,
  volumeH24Usd: 50_000, priceChangeH1Pct: 1, priceChangeH24Pct: 4,
  txnsH24: { buys: 100, sells: 90, buyers: 80, sellers: 75 },
  baseToken: { address: 'TokenTest111', symbol: 'TEST', name: 'Test Token', decimals: 6 },
};
const info = {
  address: 'TokenTest111', holders: 3000, top10HolderPct: 15,
  mintAuthorityRenounced: true, freezeAuthorityRenounced: true,
  honeypot: false, gtScore: 85,
};
const sources = {
  pools: { endpoint: 'GET /onchain/networks/solana/new_pools?include=base_token,quote_token,dex', fetchedAt: '2026-12-10T06:00:00.000Z', mode: 'demo' },
  info: { endpoint: 'GET /onchain/networks/solana/tokens/TokenTest111/info', fetchedAt: '2026-12-10T06:00:00.000Z', mode: 'demo' },
};
const scored = scorePool(pool, info, NOW);

test('memo carries score, sources, attribution, and demo label', () => {
  const memo = renderMemo({ pool, info, scored, sources, demo: true });
  assert.match(memo, /DEMO DATA/);
  assert.match(memo, /Data provided by \[CoinGecko\]/);
  assert.match(memo, /Safety score: \d+(\.\d+)?\/100/);
  assert.match(memo, /\/onchain\/networks\/solana\/new_pools/);
  assert.match(memo, /fetched 2026-12-10T06:00:00\.000Z/);
  assert.match(memo, /Liquidity depth/);
  // Null market cap must be reported as missing, never invented.
  assert.match(memo, /Market cap \| not reported by API/);
});

test('memo without token info states the gap instead of fabricating', () => {
  const noInfo = scorePool(pool, null, NOW);
  const memo = renderMemo({ pool, info: null, scored: noInfo, sources, demo: false });
  assert.match(memo, /returned no record/);
  assert.match(memo, /excluded/);
  assert.doesNotMatch(memo, /DEMO DATA/);
});

test('brief ranks pools and cites the source endpoint', () => {
  const ranked = [{ pool, info, scored, memoFile: 'test-TokenT.md', sources }];
  const brief = renderBrief({ ranked, sources: { pools: sources.pools }, demo: true, generatedAt: '2026-12-10T06:00:00.000Z' });
  assert.match(brief, /daily brief 2026-12-10/);
  assert.match(brief, /\| 1 \| TEST \|/);
  assert.match(brief, /Data provided by \[CoinGecko\]/);
});

test('dashboard is self-contained HTML with attribution and memo links', () => {
  const ranked = [{ pool, info, scored, memoFile: 'test-TokenT.md', sources }];
  const html = renderDashboard({ ranked, sources: { pools: sources.pools }, demo: true, generatedAt: '2026-12-10T06:00:00.000Z' });
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /DEMO DATA/);
  assert.match(html, /Data provided by <a href="https:\/\/www\.coingecko\.com\/en\/api"/);
  assert.match(html, /memos\/test-TokenT\.md/);
  assert.match(html, /Score breakdown/);
  // No external assets: no http(s) src/href except the CoinGecko credit link.
  const external = [...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
  assert.ok(external.every((u) => u.includes('coingecko.com')), `unexpected external refs: ${external}`);
});
