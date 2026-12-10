// CoinGecko onchain API client for Solana New-Pool Scout.
//
// Live mode calls the CoinGecko onchain (GeckoTerminal-powered) REST API:
//   pro  plan -> https://pro-api.coingecko.com/api/v3  (x-cg-pro-api-key)
//   demo plan -> https://api.coingecko.com/api/v3      (x-cg-demo-api-key)
// Demo mode (no key, or --demo) reads bundled fixtures that mirror the
// API's JSON:API response shape, so the full pipeline runs offline.
//
// Every fetch returns { payload, source } where source records the exact
// endpoint and fetch timestamp. Downstream renderers attach that source
// to every number they print — the agent never invents market data.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, '..', 'fixtures');

export const NETWORK = 'solana';

export function resolveConfig(env = process.env) {
  const apiKey = (env.COINGECKO_API_KEY || '').trim();
  const plan = (env.COINGECKO_PLAN || 'pro').trim().toLowerCase() === 'demo' ? 'demo' : 'pro';
  const baseUrl = plan === 'demo'
    ? 'https://api.coingecko.com/api/v3'
    : 'https://pro-api.coingecko.com/api/v3';
  const headerName = plan === 'demo' ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key';
  return { apiKey, plan, baseUrl, headerName, live: apiKey.length > 0 };
}

async function fetchJson(url, headers, { timeoutMs = 15000, retries = 2 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers, signal: controller.signal });
      if (res.status === 429 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`CoinGecko API ${res.status} for ${url}: ${body.slice(0, 200)}`);
      }
      return await res.json();
    } catch (err) {
      lastError = err;
      if (attempt < retries && err.name === 'AbortError') continue;
      if (attempt >= retries) throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

function indexIncluded(payload) {
  const map = new Map();
  for (const item of payload?.included ?? []) {
    map.set(`${item.type}:${item.id}`, item);
  }
  return map;
}

function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizePool(raw, included) {
  const a = raw.attributes ?? {};
  const rel = raw.relationships ?? {};
  const baseRef = rel.base_token?.data;
  const dexRef = rel.dex?.data;
  const baseToken = baseRef ? included.get(`token:${baseRef.id}`) : undefined;
  const dex = dexRef ? included.get(`dex:${dexRef.id}`) : undefined;
  const tx = a.transactions?.h24 ?? {};
  return {
    poolAddress: a.address ?? raw.id?.replace(/^solana_/, '') ?? null,
    name: a.name ?? null,
    dex: dex?.attributes?.name ?? dexRef?.id ?? null,
    createdAt: a.pool_created_at ?? null,
    baseTokenPriceUsd: num(a.base_token_price_usd),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    reserveUsd: num(a.reserve_in_usd),
    volumeH24Usd: num(a.volume_usd?.h24),
    priceChangeH1Pct: num(a.price_change_percentage?.h1),
    priceChangeH24Pct: num(a.price_change_percentage?.h24),
    txnsH24: {
      buys: num(tx.buys), sells: num(tx.sells),
      buyers: num(tx.buyers), sellers: num(tx.sellers),
    },
    baseToken: {
      address: baseToken?.attributes?.address ?? baseRef?.id?.replace(/^solana_/, '') ?? null,
      symbol: baseToken?.attributes?.symbol ?? (a.name ? a.name.split('/')[0].trim() : null),
      name: baseToken?.attributes?.name ?? null,
      decimals: num(baseToken?.attributes?.decimals),
    },
  };
}

export function normalizeTokenInfo(payload, address) {
  const a = payload?.data?.attributes ?? payload?.attributes ?? payload ?? {};
  const holders = a.holders ?? {};
  const distribution = holders.distribution_percentage ?? {};
  const top10 = num(distribution.top_10 ?? a.top10_holder_pct);
  const security = a.security ?? {};
  return {
    address,
    holders: num(holders.count ?? a.holders_count ?? a.holders),
    top10HolderPct: top10,
    mintAuthorityRenounced: typeof security.mint_authority === 'boolean'
      ? !security.mint_authority
      : (typeof a.mint_authority_renounced === 'boolean' ? a.mint_authority_renounced : null),
    freezeAuthorityRenounced: typeof security.freeze_authority === 'boolean'
      ? !security.freeze_authority
      : (typeof a.freeze_authority_renounced === 'boolean' ? a.freeze_authority_renounced : null),
    honeypot: typeof security.honeypot === 'boolean' ? security.honeypot
      : (typeof a.honeypot === 'boolean' ? a.honeypot : null),
    gtScore: num(a.gt_score?.score ?? a.gt_score),
  };
}

export class CoinGeckoClient {
  constructor(config = resolveConfig(), { demo = false } = {}) {
    this.config = config;
    this.demo = demo || !config.live;
  }

  get mode() {
    return this.demo ? 'demo' : `live-${this.config.plan}`;
  }

  async #get(path) {
    const url = `${this.config.baseUrl}${path}`;
    const headers = { accept: 'application/json', [this.config.headerName]: this.config.apiKey };
    const payload = await fetchJson(url, headers);
    return { payload, source: { endpoint: `GET ${path}`, url, fetchedAt: new Date().toISOString(), mode: this.mode } };
  }

  async fetchNewPools({ pages = 2 } = {}) {
    if (this.demo) {
      const payload = JSON.parse(await readFile(join(FIXTURES, 'new_pools.json'), 'utf8'));
      const included = indexIncluded(payload);
      return {
        pools: (payload.data ?? []).map((raw) => normalizePool(raw, included)),
        source: {
          endpoint: 'GET /onchain/networks/solana/new_pools?include=base_token,quote_token,dex',
          url: 'fixtures/new_pools.json (DEMO DATA)',
          fetchedAt: payload._recorded_at ?? new Date().toISOString(),
          mode: 'demo',
        },
      };
    }
    const pools = [];
    let source = null;
    for (let page = 1; page <= pages; page++) {
      const path = `/onchain/networks/${NETWORK}/new_pools?include=base_token,quote_token,dex&page=${page}`;
      const { payload, source: s } = await this.#get(path);
      source = s;
      const included = indexIncluded(payload);
      pools.push(...(payload.data ?? []).map((raw) => normalizePool(raw, included)));
    }
    return { pools, source };
  }

  async fetchTokenInfo(address) {
    const path = `/onchain/networks/${NETWORK}/tokens/${address}/info`;
    if (this.demo) {
      const fixture = JSON.parse(await readFile(join(FIXTURES, 'token_info.json'), 'utf8'));
      const raw = fixture.tokens?.[address];
      return {
        info: raw ? normalizeTokenInfo(raw, address) : null,
        source: { endpoint: `GET ${path}`, url: 'fixtures/token_info.json (DEMO DATA)', fetchedAt: fixture._recorded_at ?? new Date().toISOString(), mode: 'demo' },
      };
    }
    const { payload, source } = await this.#get(path);
    return { info: normalizeTokenInfo(payload, address), source };
  }
}
