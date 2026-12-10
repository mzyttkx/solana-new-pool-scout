import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CoinGeckoClient, resolveConfig, normalizePool, normalizeTokenInfo } from '../src/coingecko.js';

test('resolveConfig selects pro host and header by default', () => {
  const c = resolveConfig({ COINGECKO_API_KEY: 'test-key' });
  assert.equal(c.baseUrl, 'https://pro-api.coingecko.com/api/v3');
  assert.equal(c.headerName, 'x-cg-pro-api-key');
  assert.equal(c.live, true);
});

test('resolveConfig selects demo host and header for demo plan', () => {
  const c = resolveConfig({ COINGECKO_API_KEY: 'test-key', COINGECKO_PLAN: 'demo' });
  assert.equal(c.baseUrl, 'https://api.coingecko.com/api/v3');
  assert.equal(c.headerName, 'x-cg-demo-api-key');
});

test('no key means not live and client falls back to demo mode', () => {
  const c = resolveConfig({});
  assert.equal(c.live, false);
  const client = new CoinGeckoClient(c);
  assert.equal(client.demo, true);
  assert.equal(client.mode, 'demo');
});

test('demo fetchNewPools normalizes fixture pools with sources', async () => {
  const client = new CoinGeckoClient(resolveConfig({}), { demo: true });
  const { pools, source } = await client.fetchNewPools();
  assert.ok(pools.length >= 5);
  assert.match(source.endpoint, /\/onchain\/networks\/solana\/new_pools/);
  assert.equal(source.mode, 'demo');
  const orbit = pools.find((p) => p.baseToken.symbol === 'ORBIT');
  assert.ok(orbit);
  assert.equal(orbit.dex, 'Raydium');
  assert.equal(orbit.reserveUsd, 184250.55);
  assert.equal(orbit.baseToken.address, 'TokenOrbit111111111111111111111111111111');
});

test('demo fetchTokenInfo returns holder and security fields', async () => {
  const client = new CoinGeckoClient(resolveConfig({}), { demo: true });
  const { info, source } = await client.fetchTokenInfo('TokenGhostpup777777777777777777777777777');
  assert.equal(info.honeypot, true);
  assert.equal(info.top10HolderPct, 97.5);
  assert.match(source.endpoint, /tokens\/TokenGhostpup.*\/info/);
});

test('fixture integrity: every pool relationship resolves and every token has info', async () => {
  const { readFile } = await import('node:fs/promises');
  const pools = JSON.parse(await readFile(new URL('../fixtures/new_pools.json', import.meta.url), 'utf8'));
  const info = JSON.parse(await readFile(new URL('../fixtures/token_info.json', import.meta.url), 'utf8'));
  const ids = new Set(pools.included.map((i) => `${i.type}:${i.id}`));
  for (const d of pools.data) {
    for (const [rel, v] of Object.entries(d.relationships)) {
      assert.ok(ids.has(`${v.data.type}:${v.data.id}`), `${d.attributes.name} ${rel} unresolved`);
    }
  }
  for (const t of pools.included.filter((i) => i.type === 'token' && i.attributes.symbol !== 'SOL')) {
    assert.ok(t.attributes.address in info.tokens, `${t.attributes.symbol} missing token info`);
  }
});

test('normalizePool tolerates missing attributes', () => {
  const p = normalizePool({ id: 'solana_X', attributes: {}, relationships: {} }, new Map());
  assert.equal(p.reserveUsd, null);
  assert.equal(p.baseToken.symbol, null);
});

test('normalizeTokenInfo maps API-shaped security fields', () => {
  const info = normalizeTokenInfo({
    data: {
      attributes: {
        holders: { count: 1234, distribution_percentage: { top_10: '33.5' } },
        security: { mint_authority: false, freeze_authority: true, honeypot: false },
        gt_score: { score: 61 },
      },
    },
  }, 'Addr1');
  assert.equal(info.holders, 1234);
  assert.equal(info.top10HolderPct, 33.5);
  assert.equal(info.mintAuthorityRenounced, true);
  assert.equal(info.freezeAuthorityRenounced, false);
  assert.equal(info.gtScore, 61);
});
