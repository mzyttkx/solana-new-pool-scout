// Transparent risk model for new Solana pools.
//
// The score is a SAFETY score from 0 (most dangerous) to 100 (safest).
// Six components, each computed from a single sourced input value with a
// published formula — no black box, no invented numbers. When a component's
// input is unavailable (e.g. token-info endpoint returns nothing), the
// component is excluded and the total is renormalized over the available
// components; the coverage percentage says how much of the model ran.
//
// Components (max points):
//   liquidity   25  log-scaled reserve depth: 25 * clamp(log10(liq/1k)/2)
//   age         15  linear to 24h: 15 * clamp(ageHours/24)
//   flow        20  24h volume/liquidity ratio bands (wash-trading aware)
//   volatility  15  worst of |1h change| and |24h change|/4, banded
//   holders     15  top-10 holder concentration bands
//   security    10  mint renounced +4, freeze renounced +3, not honeypot +3

export const COMPONENTS = [
  { key: 'liquidity', label: 'Liquidity depth', max: 25 },
  { key: 'age', label: 'Pool age', max: 15 },
  { key: 'flow', label: 'Volume / liquidity flow', max: 20 },
  { key: 'volatility', label: 'Price volatility', max: 15 },
  { key: 'holders', label: 'Holder concentration', max: 15 },
  { key: 'security', label: 'Contract security flags', max: 10 },
];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const round1 = (x) => Math.round(x * 10) / 10;

export function poolAgeHours(pool, nowMs) {
  if (!pool.createdAt) return null;
  const created = Date.parse(pool.createdAt);
  if (!Number.isFinite(created)) return null;
  return Math.max(0, (nowMs - created) / 3_600_000);
}

function scoreLiquidity(pool) {
  const liq = pool.reserveUsd;
  if (liq === null || liq === undefined) return null;
  const points = 25 * clamp01(Math.log10(Math.max(liq, 1) / 1000) / 2);
  return {
    points: round1(points),
    input: `reserve_in_usd = $${liq.toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
    formula: '25 × clamp(log10(liquidity / $1,000) / 2, 0, 1)',
  };
}

function scoreAge(pool, nowMs) {
  const age = poolAgeHours(pool, nowMs);
  if (age === null) return null;
  return {
    points: round1(15 * clamp01(age / 24)),
    input: `pool age = ${age.toFixed(1)}h (created ${pool.createdAt})`,
    formula: '15 × clamp(ageHours / 24, 0, 1)',
  };
}

function scoreFlow(pool) {
  const liq = pool.reserveUsd;
  const vol = pool.volumeH24Usd;
  if (liq === null || vol === null || liq <= 0) return null;
  const ratio = vol / liq;
  let points;
  if (ratio <= 0) points = 0;
  else if (ratio < 0.05) points = 4;
  else if (ratio < 0.2) points = 12;
  else if (ratio < 1) points = 20;
  else if (ratio < 3) points = 16;
  else if (ratio < 8) points = 8;
  else points = 3;
  // A healthy ratio on a near-zero absolute volume is not a real market.
  if (vol < 1000) points = Math.min(points, 4);
  return {
    points,
    input: `volume_h24 / liquidity = ${ratio.toFixed(2)} ($${vol.toLocaleString('en-US', { maximumFractionDigits: 0 })} / $${liq.toLocaleString('en-US', { maximumFractionDigits: 0 })})`,
    formula: 'bands: <0.05→4, <0.2→12, <1→20, <3→16, <8→8, ≥8→3 (wash-trading suspicion); capped at 4 when 24h volume < $1,000',
  };
}

function scoreVolatility(pool) {
  const h1 = pool.priceChangeH1Pct;
  const h24 = pool.priceChangeH24Pct;
  if (h1 === null && h24 === null) return null;
  const worst = Math.max(Math.abs(h1 ?? 0), Math.abs(h24 ?? 0) / 4);
  let points;
  if (worst <= 5) points = 15;
  else if (worst <= 15) points = 12;
  else if (worst <= 30) points = 8;
  else if (worst <= 60) points = 4;
  else points = 1;
  // A flat price with almost no trades is staleness, not stability.
  const txns = (pool.txnsH24?.buys ?? 0) + (pool.txnsH24?.sells ?? 0);
  if (txns < 10) points = Math.min(points, 5);
  return {
    points,
    input: `price change 1h = ${h1 ?? 'n/a'}%, 24h = ${h24 ?? 'n/a'}% (worst scaled move ${worst.toFixed(1)}%, ${txns} txns/24h)`,
    formula: 'worst = max(|1h|, |24h|/4); bands: ≤5%→15, ≤15%→12, ≤30%→8, ≤60%→4, else→1; capped at 5 when <10 txns/24h',
  };
}

function scoreHolders(info) {
  if (!info || info.top10HolderPct === null || info.top10HolderPct === undefined) return null;
  const pct = info.top10HolderPct;
  let points;
  if (pct <= 20) points = 15;
  else if (pct <= 35) points = 11;
  else if (pct <= 50) points = 7;
  else if (pct <= 70) points = 3;
  else points = 0;
  return {
    points,
    input: `top-10 holders own ${pct.toFixed(1)}%${info.holders !== null ? ` across ${info.holders.toLocaleString('en-US')} holders` : ''}`,
    formula: 'bands: ≤20%→15, ≤35%→11, ≤50%→7, ≤70%→3, else→0',
  };
}

function scoreSecurity(info) {
  if (!info) return null;
  const parts = [];
  let points = 0;
  let known = 0;
  if (info.mintAuthorityRenounced !== null && info.mintAuthorityRenounced !== undefined) {
    known++;
    if (info.mintAuthorityRenounced) { points += 4; parts.push('mint authority renounced (+4)'); }
    else parts.push('mint authority ACTIVE (+0)');
  }
  if (info.freezeAuthorityRenounced !== null && info.freezeAuthorityRenounced !== undefined) {
    known++;
    if (info.freezeAuthorityRenounced) { points += 3; parts.push('freeze authority renounced (+3)'); }
    else parts.push('freeze authority ACTIVE (+0)');
  }
  if (info.honeypot !== null && info.honeypot !== undefined) {
    known++;
    if (!info.honeypot) { points += 3; parts.push('not flagged as honeypot (+3)'); }
    else parts.push('HONEYPOT flagged (+0)');
  }
  if (known === 0) return null;
  return { points, input: parts.join('; '), formula: 'mint renounced +4, freeze renounced +3, not honeypot +3' };
}

export function hardFlags(pool, info, nowMs) {
  const flags = [];
  const age = poolAgeHours(pool, nowMs);
  if (pool.reserveUsd !== null && pool.reserveUsd < 5000) flags.push(`Liquidity under $5,000 ($${pool.reserveUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}) — exit may be impossible`);
  if (age !== null && age < 1) flags.push(`Pool younger than 1 hour (${age.toFixed(2)}h)`);
  if (pool.reserveUsd > 0 && pool.volumeH24Usd !== null && pool.volumeH24Usd / pool.reserveUsd > 8) flags.push(`Volume/liquidity ratio ${(pool.volumeH24Usd / pool.reserveUsd).toFixed(1)}× — possible wash trading`);
  if (info?.top10HolderPct !== null && info?.top10HolderPct !== undefined && info.top10HolderPct > 50) flags.push(`Top-10 holders control ${info.top10HolderPct.toFixed(1)}% of supply`);
  if (info?.mintAuthorityRenounced === false) flags.push('Mint authority still active — supply can be inflated');
  if (info?.freezeAuthorityRenounced === false) flags.push('Freeze authority still active — wallets can be frozen');
  if (info?.honeypot === true) flags.push('Flagged as honeypot — sells may be blocked');
  if ((pool.txnsH24?.buys ?? 0) + (pool.txnsH24?.sells ?? 0) < 10) flags.push('Fewer than 10 transactions in 24h — no real market yet');
  return flags;
}

export function labelFor(score) {
  if (score >= 70) return 'Lower risk';
  if (score >= 50) return 'Moderate risk';
  if (score >= 35) return 'Elevated risk';
  return 'High risk';
}

export function scorePool(pool, info = null, nowMs = Date.now()) {
  const scorers = {
    liquidity: () => scoreLiquidity(pool),
    age: () => scoreAge(pool, nowMs),
    flow: () => scoreFlow(pool),
    volatility: () => scoreVolatility(pool),
    holders: () => scoreHolders(info),
    security: () => scoreSecurity(info),
  };
  const breakdown = [];
  let earned = 0;
  let available = 0;
  for (const comp of COMPONENTS) {
    const result = scorers[comp.key]();
    if (result === null) {
      breakdown.push({ ...comp, points: null, input: 'input unavailable from API', formula: 'component excluded; total renormalized' });
    } else {
      earned += result.points;
      available += comp.max;
      breakdown.push({ ...comp, points: result.points, input: result.input, formula: result.formula });
    }
  }
  const score = available > 0 ? round1((earned / available) * 100) : 0;
  return {
    score,
    label: labelFor(score),
    coveragePct: round1((available / 100) * 100),
    breakdown,
    flags: hardFlags(pool, info, nowMs),
    ageHours: poolAgeHours(pool, nowMs),
  };
}
