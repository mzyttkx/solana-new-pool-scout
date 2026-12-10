import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scorePool, hardFlags, labelFor, poolAgeHours } from '../src/score.js';

const NOW = Date.parse('2026-12-10T06:00:00.000Z');

function pool(overrides = {}) {
  return {
    poolAddress: 'PoolTest111',
    name: 'TEST / SOL',
    dex: 'raydium',
    createdAt: '2026-12-09T06:00:00.000Z', // exactly 24h before NOW
    baseTokenPriceUsd: 0.01,
    fdvUsd: 1_000_000,
    marketCapUsd: 900_000,
    reserveUsd: 100_000,
    volumeH24Usd: 50_000,
    priceChangeH1Pct: 1,
    priceChangeH24Pct: 4,
    txnsH24: { buys: 100, sells: 90, buyers: 80, sellers: 75 },
    baseToken: { address: 'TokenTest111', symbol: 'TEST', name: 'Test', decimals: 6 },
    ...overrides,
  };
}

const goodInfo = {
  address: 'TokenTest111', holders: 3000, top10HolderPct: 15,
  mintAuthorityRenounced: true, freezeAuthorityRenounced: true,
  honeypot: false, gtScore: 85,
};

test('healthy pool scores in lower-risk band with full coverage', () => {
  const r = scorePool(pool(), goodInfo, NOW);
  assert.equal(r.coveragePct, 100);
  assert.ok(r.score >= 70, `expected >=70, got ${r.score}`);
  assert.equal(r.label, 'Lower risk');
  assert.deepEqual(r.flags, []);
});

test('liquidity component hits max at $100k and zero near $1k', () => {
  const rich = scorePool(pool({ reserveUsd: 100_000 }), goodInfo, NOW);
  const poor = scorePool(pool({ reserveUsd: 1_000 }), goodInfo, NOW);
  const liq = (r) => r.breakdown.find((b) => b.key === 'liquidity').points;
  assert.equal(liq(rich), 25);
  assert.equal(liq(poor), 0);
});

test('age component saturates at 24h', () => {
  const r = scorePool(pool(), goodInfo, NOW);
  assert.equal(r.breakdown.find((b) => b.key === 'age').points, 15);
  assert.equal(poolAgeHours(pool(), NOW), 24);
});

test('wash-trading flow ratio is penalized and flagged', () => {
  const r = scorePool(pool({ reserveUsd: 2_000, volumeH24Usd: 40_000 }), goodInfo, NOW);
  assert.equal(r.breakdown.find((b) => b.key === 'flow').points, 3);
  assert.ok(r.flags.some((f) => f.includes('wash trading')));
});

test('missing token info excludes holder/security and renormalizes', () => {
  const r = scorePool(pool(), null, NOW);
  assert.equal(r.coveragePct, 75); // 25 of 100 points unavailable
  const holders = r.breakdown.find((b) => b.key === 'holders');
  assert.equal(holders.points, null);
  // Score still computed from remaining components, not zeroed.
  assert.ok(r.score > 50);
});

test('honeypot and active authorities produce hard flags and low security points', () => {
  const bad = { ...goodInfo, honeypot: true, mintAuthorityRenounced: false, freezeAuthorityRenounced: false, top10HolderPct: 90 };
  const r = scorePool(pool(), bad, NOW);
  assert.equal(r.breakdown.find((b) => b.key === 'security').points, 0);
  assert.ok(r.flags.some((f) => f.includes('honeypot')));
  assert.ok(r.flags.some((f) => f.includes('Mint authority')));
  assert.ok(r.flags.some((f) => f.includes('Top-10')));
});

test('young illiquid pool lands in high-risk band', () => {
  const r = scorePool(pool({
    createdAt: '2026-12-10T05:50:00.000Z',
    reserveUsd: 300,
    volumeH24Usd: 100,
    priceChangeH1Pct: 80,
    priceChangeH24Pct: 300,
    txnsH24: { buys: 2, sells: 1, buyers: 2, sellers: 1 },
  }), { ...goodInfo, top10HolderPct: 95, holders: 5 }, NOW);
  assert.ok(r.score < 35, `expected <35, got ${r.score}`);
  assert.equal(r.label, 'High risk');
  assert.ok(r.flags.length >= 3);
});

test('label thresholds', () => {
  assert.equal(labelFor(70), 'Lower risk');
  assert.equal(labelFor(69.9), 'Moderate risk');
  assert.equal(labelFor(50), 'Moderate risk');
  assert.equal(labelFor(35), 'Elevated risk');
  assert.equal(labelFor(34.9), 'High risk');
});

test('dead pool cannot earn flow/volatility points from staleness', () => {
  const r = scorePool(pool({
    createdAt: '2026-12-10T05:57:00.000Z',
    reserveUsd: 310,
    volumeH24Usd: 125,
    priceChangeH1Pct: 0,
    priceChangeH24Pct: 0,
    txnsH24: { buys: 3, sells: 1, buyers: 3, sellers: 1 },
  }), { ...goodInfo, top10HolderPct: 97.5, holders: 4, honeypot: true, mintAuthorityRenounced: false, freezeAuthorityRenounced: false }, NOW);
  assert.equal(r.breakdown.find((b) => b.key === 'flow').points, 4);
  assert.equal(r.breakdown.find((b) => b.key === 'volatility').points, 5);
  assert.ok(r.score < 15, `expected <15, got ${r.score}`);
  assert.equal(r.label, 'High risk');
});

test('hardFlags handles null fields without throwing', () => {
  const flags = hardFlags(pool({ reserveUsd: null, volumeH24Usd: null, createdAt: null }), null, NOW);
  assert.ok(Array.isArray(flags));
});
