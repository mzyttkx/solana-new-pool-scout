# 🔭 Solana New-Pool Scout

An autonomous agent that scouts newly created Solana DEX pools, scores each one with a fully transparent risk model, and writes a sourced due-diligence memo per token — so a human (or another agent) can decide in minutes which new pools deserve attention and which to avoid.

Built for the **Superteam Earn × CoinGecko "Long Tail" hackathon — AI Agents track**. Data provided by [CoinGecko](https://www.coingecko.com/en/api).

**Live demo:** https://mzyttkx.github.io/solana-new-pool-scout/ (dashboard generated from bundled demo fixtures, clearly labeled; run with a CoinGecko API key for live results)

![Dashboard](screenshots/dashboard-top.png)

## What it does

Every run, the agent:

1. **Discovers** the newest Solana liquidity pools from the CoinGecko onchain API (past-48h new-pool feed).
2. **Enriches** the top candidates (by liquidity) with token-level checks: holder count, top-10 holder concentration, mint/freeze authority status, honeypot flag, GT Score.
3. **Scores** each pool 0–100 with a published, component-by-component safety model. Every point traces to a named API field and a stated formula — expand any breakdown in the dashboard to audit it.
4. **Writes** a per-token due-diligence memo (Markdown), a daily brief, a machine-readable `run.json`, and a self-contained HTML dashboard.

**Grounding rule:** the agent never invents market data. Every number in every output names the endpoint and fetch timestamp it came from. Fields the API does not report render as "not reported by API" and their score components are excluded (with coverage % shown), never estimated.

## Quick start

Requirements: **Node.js ≥ 18** (uses built-in `fetch` and `node:test`). No dependencies to install.

### Demo mode (no API key, runs offline)

```bash
npm run demo
# or: node src/scout.js --demo
```

Runs the full pipeline against bundled fixtures shaped exactly like the CoinGecko API responses. All outputs are labeled **DEMO DATA**. This is the fastest way for judges to verify the agent end-to-end.

### Live mode

```bash
cp .env.example .env
# edit .env: set COINGECKO_API_KEY (free Demo key works)
# COINGECKO_PLAN=demo for a Demo key, pro (default) for Analyst/Pro keys
npm run scout
```

Then open `output/dashboard.html` in any browser.

### Options

```bash
node src/scout.js --limit 5 --pages 1     # fewer candidates / pool pages
node src/scout.js --out ./my-output       # custom output directory
npm test                                   # 22 unit tests (node:test)
```

### Outputs

| File | Contents |
|---|---|
| `output/dashboard.html` | Ranked pools, score bars, expandable sourced breakdowns, memo links. Self-contained — host it anywhere static. |
| `output/brief-YYYY-MM-DD.md` | Daily brief: ranked table + top pick + flag summary. |
| `output/memos/*.md` | Per-token due-diligence memos with verdicts and full score audits. |
| `output/run.json` | Machine-readable run record with per-pool sources (for other agents/schedulers). |

## How CoinGecko API is used

CoinGecko onchain data is the core of every answer the agent gives. Two endpoints drive the whole pipeline:

| Endpoint | Used for | Plan |
|---|---|---|
| `GET /onchain/networks/solana/new_pools?include=base_token,quote_token,dex&page=N` | Discover newly created Solana pools: reserve/liquidity, 24h volume, price + 1h/24h change, FDV/market cap, transaction counts, pool creation time, DEX | Demo ✅ / Pro ✅ |
| `GET /onchain/networks/solana/tokens/{address}/info` | Token checks: holder count, top-10 holder distribution, mint/freeze authority, honeypot flag, GT Score | Demo ✅ / Pro ✅ |

- **Hosts:** Pro/Analyst keys call `https://pro-api.coingecko.com/api/v3` with header `x-cg-pro-api-key`; Demo keys call `https://api.coingecko.com/api/v3` with header `x-cg-demo-api-key`. Selected via `COINGECKO_PLAN`.
- **Rate-limit hygiene:** candidates are pre-ranked by liquidity so token-info calls go to the most relevant pools first; 429s retry with backoff; requests time out at 15s.
- **Attribution:** "Data provided by CoinGecko" with a link to coingecko.com/en/api appears in the dashboard, every memo, and every brief, per the CoinGecko attribution guide.

## How Solana is used

The agent works entirely on **Solana onchain data** (CoinGecko network id: `solana`):

- It scans real Solana DEX pool creations across Raydium, Orca, Meteora, Pump.fun and other Solana DEXes surfaced by the onchain feed.
- Risk inputs are Solana-native facts: pool reserve depth in USD, pool age from `pool_created_at`, SPL token holder distribution, and SPL mint/freeze authority status — the exact levers behind most Solana rug-pulls.
- Token and pool addresses in every memo are Solana addresses, ready to paste into Solscan or a wallet for independent verification.

## The risk model (fully transparent)

Safety score 0–100, six components. Formulas are published in `src/score.js` and printed next to every score:

| Component | Max | Input | Rule |
|---|---|---|---|
| Liquidity depth | 25 | `reserve_in_usd` | `25 × clamp(log10(liq/$1k)/2)` — $1k→0, $100k→25 |
| Pool age | 15 | `pool_created_at` | `15 × clamp(ageHours/24)` |
| Volume/liquidity flow | 20 | `volume_usd.h24 / reserve_in_usd` | Bands peaking at 0.2–1.0×; ≥8× penalized as wash-trading suspicion; capped when absolute volume < $1k |
| Price volatility | 15 | 1h & 24h price change | `max(|1h|, |24h|/4)` banded; capped when <10 txns/24h (staleness ≠ stability) |
| Holder concentration | 15 | top-10 holder % | ≤20%→15 … >70%→0 |
| Contract security | 10 | authority/honeypot flags | mint renounced +4, freeze renounced +3, not honeypot +3 |

Plus hard flags independent of score: liquidity < $5k, pool < 1h old, volume/liquidity > 8×, top-10 > 50%, active mint/freeze authority, honeypot, <10 txns/24h. Unavailable inputs exclude their component and renormalize the total; coverage % is always shown.

## Architecture

```
src/coingecko.js   API client (pro/demo hosts, retries, JSON:API normalization, fixture mode)
src/score.js       transparent risk model + hard flags
src/memo.js        per-token memos + daily brief (Markdown)
src/dashboard.js   self-contained HTML dashboard generator
src/scout.js       CLI pipeline: discover → enrich → score → publish
fixtures/          DEMO DATA mirroring API response shapes
test/              node:test suites for scoring, rendering, client, fixture integrity
```

Plain JavaScript, zero dependencies, ES modules. Scheduling is intentionally external: run it from cron, a Telegram/Discord bot, or another agent — `run.json` is the integration surface.

## What was built from 2026-12-01 onward

Everything. This is a new project created for this hackathon (2026-12-10): the API client, risk model, memo/brief/dashboard generators, fixtures, and tests were all written during the hackathon window. No pre-existing codebase was reused.

## Screenshots

| Dashboard | Score breakdown |
|---|---|
| ![Dashboard](screenshots/dashboard-top.png) | ![Breakdown](screenshots/dashboard-breakdown.png) |

Mobile view: `screenshots/dashboard-mobile.png`. (Screenshots show DEMO DATA; live runs replace the banner with real fetch timestamps.)

## Limitations

- **Structural screen only.** The score uses onchain structure (liquidity, holders, authorities). It cannot see team identity, socials, or off-chain fraud, and it does not predict prices. Memos say so explicitly.
- **Token-info coverage varies.** Very new tokens may lack holder/security records; those components are excluded and coverage drops — visible in every output.
- **Demo fixtures are illustrative.** Token names/addresses in `fixtures/` are samples shaped like API responses, labeled DEMO DATA everywhere they appear.
- **Not financial advice.** A high score means "fewer structural red flags," nothing more.

## License

MIT. Market data © CoinGecko — use of the API is subject to the [CoinGecko API Terms of Service](https://www.coingecko.com/en/api_terms).
