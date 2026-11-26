// Token launch radar: a peer-multiple model built only from the snapshot's own figures.
//
// Method (stated on the dashboard's method view, and the only method used):
//   1. Yardsticks. Every protocol in the snapshot that already has a token carries a market
//      cap and a TVL. The ratio mcap / TVL is what the market pays today for one dollar of
//      that kind of protocol's TVL. Per category we take the median ratio of its tokenised
//      members (ratios winsorised to [0.02, 8] so one outlier cannot bend a category), then
//      shrink it toward the global median with weight 5, so a category with two members is
//      mostly the market's overall answer and one with thirty is mostly its own.
//   2. Base value. A pre-token protocol's base is its own TVL times its category's multiple.
//   3. Adjustments, each bounded and each computed from the snapshot alone:
//      - momentum:  1 + 0.35 * tanh(change_7d / 25)   (a hot week helps, a bad week hurts, both saturate)
//      - seasoning: 1 + 0.22 * min(log10(1 + age_days / 45), 1.2)   (years run with no token earn a premium)
//      - breadth:   1 + 0.05 * min(chains - 1, 5)     (more chains, wider the launch distribution)
//      A field the snapshot does not report (change_7d, listed_at) adjusts by exactly 1: absent
//      evidence is neutral, never a penalty and never a bonus.
//   implied_value_usd = round(TVL * multiple * momentum * seasoning * breadth)
//
// No protocol name is ever special-cased: one function scores every row, and the tokenised
// protocols are set aside as yardsticks, never ranked.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  peer_multiple: number;
  momentum_mult: number;
  seasoning_mult: number;
  breadth_mult: number;
  watchlist: boolean;
}

export interface CategoryMultiple {
  category: string;
  peers: number;
  median_ratio: number;
  used_multiple: number;
}

export interface PeerRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  rows: BoardRow[];
  categories: CategoryMultiple[];
  peers: PeerRow[];
  counts: { protocols: number; tokenised: number; yardsticks: number; candidates: number; board: number; watchlist: number };
  global_multiple: number;
}

export const MODEL_VERSION = 'peer-multiple-1';
export const BOARD_ROWS = 280;
const SHRINK_WEIGHT = 5;
const RATIO_FLOOR = 0.02;
const RATIO_CAP = 8;
const PEER_MIN_TVL = 1_000_000;

/** Categories whose products are a wrapped, staked or bridged form of a token that already trades. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** True when the snapshot records no token for the protocol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

/** True when the protocol is a rankable pre-token candidate: no token recorded, and not a
 *  wrapped, staked, bridged or exchange product of one that trades. Mirrors the watchlist's
 *  own exclusions, applied to the whole snapshot rather than only above the floor. */
export function isCandidate(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (!(p.tvl_usd > 0)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The yardstick table: one shrunk mcap/TVL multiple per category, plus the global median. */
export function peerMultiples(snapshot: Snapshot): { global: number; byCategory: Map<string, CategoryMultiple> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd < PEER_MIN_TVL) continue;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, RATIO_FLOOR, RATIO_CAP);
    all.push(ratio);
    const key = p.category ?? '(uncategorised)';
    const list = ratiosByCategory.get(key);
    if (list === undefined) ratiosByCategory.set(key, [ratio]);
    else list.push(ratio);
  }
  const global = all.length === 0 ? 0.17 : median(all);
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [category, ratios] of ratiosByCategory) {
    const med = median(ratios);
    const used = clamp((ratios.length * med + SHRINK_WEIGHT * global) / (ratios.length + SHRINK_WEIGHT), RATIO_FLOOR, RATIO_CAP);
    byCategory.set(category, { category, peers: ratios.length, median_ratio: med, used_multiple: used });
  }
  return { global, byCategory };
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

export interface Scored {
  protocol: SnapshotProtocol;
  implied: number;
  multiple: number;
  momentum: number;
  seasoning: number;
  breadth: number;
  age: number | null;
}

/** Score one candidate. Pure: the same snapshot always yields the same numbers. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  multiples: { global: number; byCategory: Map<string, CategoryMultiple> },
): Scored {
  const entry = multiples.byCategory.get(p.category ?? '(uncategorised)');
  const multiple = entry === undefined ? multiples.global : entry.used_multiple;
  const momentum = p.change_7d === null ? 1 : 1 + 0.35 * Math.tanh(p.change_7d / 25);
  const age = ageDays(asOf, p.listed_at);
  const seasoning = age === null ? 1 : 1 + 0.22 * Math.min(Math.log10(1 + age / 45), 1.2);
  const breadth = 1 + 0.05 * Math.min(Math.max(p.chains.length - 1, 0), 5);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * momentum * seasoning * breadth));
  return { protocol: p, implied, multiple, momentum, seasoning, breadth, age };
}

/* ---------------------------------- farm plans ---------------------------------- */

/** Working-capital band and weekly time budget, scaled to the protocol's size. */
function tierOf(tvl: number): { capital: string; weekly: string; label: string } {
  if (tvl >= 200_000_000) return { capital: '$2,000-$10,000', weekly: '2-3 hours a week', label: 'large' };
  if (tvl >= 50_000_000) return { capital: '$1,000-$5,000', weekly: 'about 2 hours a week', label: 'large' };
  if (tvl >= 10_000_000) return { capital: '$500-$2,500', weekly: 'about 90 minutes a week', label: 'mid-size' };
  return { capital: '$100-$750', weekly: 'about an hour a week', label: 'early' };
}

/** Rough per-action gas band by the chain the plan works on. */
function gasBand(chain: string): string {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return '$5-$25 a transaction on Ethereum mainnet';
  if (c.includes('solana')) return 'about $0.01-$0.05 a transaction on Solana';
  if (['arbitrum', 'base', 'optimism', 'zksync era', 'linea', 'scroll', 'mantle', 'blast', 'mode'].some((x) => c.includes(x)))
    return 'about $0.10-$1 a transaction on that layer-2';
  if (['bsc', 'polygon', 'avalanche', 'gnosis', 'celo', 'fantom', 'moonbeam'].some((x) => c.includes(x)))
    return 'about $0.05-$0.50 a transaction there';
  return 'about $0.50-$3 a transaction there';
}

/** The two middle steps of a plan, shaped by what the protocol does. */
function categorySteps(category: string | null, name: string, chain: string): [string, string] {
  switch (category) {
    case 'Dexs':
      return [
        `Trade on ${name} itself: swap ${chain} assets through its main pools two or three times a week, $100-$500 a swap, so your wallet builds real volume history instead of one large wash trade.`,
        `Provide liquidity to one of ${name}'s deepest pairs with the other half of your capital and leave it at least four weeks; concentrated ranges earn more but need weekly rebalancing, about 20 minutes.`,
      ];
    case 'Lending':
    case 'Uncollateralized Lending':
      return [
        `Supply blue-chip collateral (ETH or a major stablecoin) to ${name} on ${chain} and keep it supplied; lenders who stay through snapshots matter more than lenders who spike for a day.`,
        `Borrow a modest amount against your supply, at most 40% of what the health factor allows, and re-supply or farm it in the same market for two to four weeks, then repay and repeat the loop once.`,
      ];
    case 'Derivatives':
      return [
        `Trade perps on ${name} with small size, $50-$200 a position, favouring maker orders two or three sessions a week; steady volume over eight weeks beats one big week.`,
        `Keep a standing deposit in ${name}'s margin or vault side if it offers one, and hold part of every week's trading there so your balance history is as old as your volume history.`,
      ];
    case 'Yield':
    case 'Yield Aggregator':
    case 'Farm':
      return [
        `Deposit into ${name}'s flagship vault on ${chain} and stay deposited; yield farmers are usually measured on time-weighted balance, so an unbroken eight-week deposit beats churn.`,
        `Split a second tranche across one or two of ${name}'s other vaults and claim or compound rewards weekly, keeping the gas receipts as your own record of continuous use.`,
      ];
    case 'CDP':
    case 'CDP Manager':
    case 'Algo-Stables':
    case 'Dual-Token Stablecoin':
      return [
        `Open a small vault or mint position on ${name} with $200-$1,000 of collateral on ${chain}, well above the liquidation line, and keep it open rather than minting once and leaving.`,
        `Use the minted asset inside ${name}'s own ecosystem (its pools or partner markets) a few times a month so your wallet shows the full loop: mint, use, repay, mint again.`,
      ];
    case 'RWA':
      return [
        `Complete ${name}'s onboarding or allowlist steps early if it asks for them, then hold its entry-level real-world-asset position for a full quarter; RWA user bases are small, so early holders stand out.`,
        `Add to the position monthly in small tranches instead of one deposit, and take part in any holder briefings or votes ${name} runs, which are cheap signals of a real user.`,
      ];
    case 'Launchpad':
      return [
        `Register on ${name} and complete its identity or allowlist steps before any sale you join; launchpads reward accounts that were ready early, not accounts made on sale day.`,
        `Take part in one or two sales on ${name} with small tickets and hold at least one resulting position for a month, so your history shows a participant, not a flipper.`,
      ];
    case 'Prediction Market':
      return [
        `Trade a few markets on ${name} every week with $10-$50 positions, taking both sides across the month; consistent small traders are the user base a launch snapshot can see.`,
        `Provide liquidity or hold open positions through market resolutions on ${name} rather than closing everything early; resolved-position history is the harder record to fake.`,
      ];
    case 'Chain':
      return [
        `Bridge a working balance to ${name} and use two or three of its native apps weekly (a swap, a lend, a mint), so the chain's own activity record shows a resident, not a tourist.`,
        `Hold part of your balance on ${name} continuously for eight weeks and vote or stake in any pre-token governance or points scheme the chain runs from the same wallet.`,
      ];
    case 'Cross Chain Bridge':
      return [
        `Route real transfers through ${name} in both directions, two or three a month at $100-$500 each, instead of a single large bridge; route history is the record bridges keep.`,
        `Use ${name} as the bridge leg inside other farming routes (arrive by it, farm, leave by it) so your volume is spread across months and corridors.`,
      ];
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
    case 'Liquidity Manager':
      return [
        `Allocate to one of ${name}'s curated vaults on ${chain} and stay allocated a full quarter; curator vaults measure depositors by time-weighted share.`,
        `Follow the vault's rebalances without withdrawing for at least eight weeks, and join the curator's public channels so your questions and votes are on record.`,
      ];
    case 'Basis Trading':
    case 'Leveraged Farming':
      return [
        `Open a modest basis or leveraged position on ${name} ($200-$1,000) and hold it through funding cycles for six weeks; these strategies reward wallets that stayed, not wallets that visited.`,
        `Rebalance or top up the position weekly in small steps and keep leverage conservative, under half the maximum, so a volatile week cannot wipe the history you are building.`,
      ];
    case 'Privacy':
      return [
        `Use ${name}'s core privacy flow end to end a few times a month with small amounts, exactly as a normal user would; complete, ordinary usage is what its team can count.`,
        `Keep a small standing balance or note history on ${name} for eight weeks and take part in its community calls or votes, which privacy protocols weight heavily.`,
      ];
    case 'Restaking':
    case 'Staking Pool':
      return [
        `Stake a modest amount through ${name} on ${chain} and leave it staked at least eight weeks; unstaking early usually erases the record the stake was building.`,
        `Claim and re-stake rewards on a monthly cadence from the same wallet, and add a second small stake later so your history shows growth, not one deposit.`,
      ];
    case 'Synthetics':
    case 'Options':
    case 'Options Vault':
    case 'Interest Rate Derivatives':
      return [
        `Trade or mint small synthetic or options positions on ${name} two or three times a month, $50-$250 a position, across at least two different markets it lists.`,
        `Hold one position on ${name} to expiry or settlement each month instead of closing everything early; settled history is what these protocols can verify later.`,
      ];
    case 'Payments':
    case 'Crypto Card Issuer':
      return [
        `Use ${name} for real payments or transfers a few times a month with ordinary amounts, and keep the account active every week; payment products count active months, not deposits.`,
        `Hold a working balance in ${name} between payments and complete every profile, verification and referral step it offers early, while the user base is small.`,
      ];
    case 'Indexes':
      return [
        `Buy and hold one of ${name}'s index products on ${chain} for a full quarter, adding a small amount monthly; index holders are counted by holding period.`,
        `Take part in any rebalancing votes or holder programmes ${name} runs, and keep at least one index position untouched for eight weeks as your anchor history.`,
      ];
    case 'Insurance':
      return [
        `Buy a small cover policy through ${name} for a position you actually hold elsewhere, and renew it once; real policyholders are a tiny, visible set.`,
        `Stake a modest amount in ${name}'s underwriting or risk pool for at least eight weeks if it offers one, claiming rewards monthly from the same wallet.`,
      ];
    default:
      return [
        `Use ${name}'s main product on ${chain} the way its own documentation leads a new user to, two or three times a week with ordinary amounts, so your wallet reads as a user and not a passer-by.`,
        `Take the second surface ${name} offers as well (its vault, pool, governance or rewards page) and keep a small standing position there for at least eight weeks.`,
      ];
  }
}

/** A concrete five-step farm plan for one protocol, generated from its own snapshot record. */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const tier = tierOf(p.tvl_usd);
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = gasBand(chain);
  const ageNote =
    age === null
      ? 'DefiLlama gives no listing date for it, so treat it as unproven and size down'
      : age >= 730
        ? `it has run ${Math.floor(age / 365)}+ years with no token, so its user record is long`
        : age >= 180
          ? `it has run about ${Math.round(age / 30)} months with no token`
          : 'it is young, so positions should stay small until it survives a few more months';
  const [core, second] = categorySteps(p.category, p.name, chain);
  return [
    `Set up one wallet for ${p.name} and fund it on ${chain} with ${tier.capital} of working capital; setup takes about 30 minutes and gas runs ${gas}. One wallet, used consistently: ${ageNote}.`,
    core,
    second,
    `Show up where ${p.name} decides things: join its governance forum or Discord, vote in at least two proposals or polls a month, and complete any official quest or points programme it runs. Cost is $0 and about 20 minutes a month.`,
    `Keep records and stay ready: screenshot your positions monthly, keep total time near ${tier.weekly} for 8-12 weeks, and if a token or snapshot is announced, do not move funds in a panic in the final week; steady history is the whole point.`,
  ];
}

/* ---------------------------------- the board ---------------------------------- */

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const multiples = peerMultiples(snapshot);
  const watch = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter(isCandidate)
    .map((p) => scoreProtocol(p, snapshot.as_of, multiples))
    .sort((a, b) => b.implied - a.implied || (a.protocol.slug < b.protocol.slug ? -1 : 1));
  const chosen = new Map<string, Scored>();
  for (const s of scored.slice(0, BOARD_ROWS)) chosen.set(s.protocol.slug, s);
  for (const s of scored) if (watch.has(s.protocol.slug)) chosen.set(s.protocol.slug, s);
  const final = [...chosen.values()].sort((a, b) => b.implied - a.implied || (a.protocol.slug < b.protocol.slug ? -1 : 1));
  return final.map((s, i) => ({
    slug: s.protocol.slug,
    name: s.protocol.name,
    rank: i + 1,
    implied_value_usd: s.implied,
    farm_steps: farmSteps(s.protocol, s.age),
    category: s.protocol.category,
    chains: s.protocol.chains,
    tvl_usd: s.protocol.tvl_usd,
    change_7d: s.protocol.change_7d,
    age_days: s.age,
    peer_multiple: Number(s.multiple.toFixed(4)),
    momentum_mult: Number(s.momentum.toFixed(4)),
    seasoning_mult: Number(s.seasoning.toFixed(4)),
    breadth_mult: Number(s.breadth.toFixed(4)),
    watchlist: watch.has(s.protocol.slug),
  }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const multiples = peerMultiples(snapshot);
  const onBoard = new Set(board.map((r) => r.category ?? '(uncategorised)'));
  const categories = [...multiples.byCategory.values()]
    .filter((c) => onBoard.has(c.category))
    .sort((a, b) => b.used_multiple - a.used_multiple);
  const peers = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= PEER_MIN_TVL)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: Number(clamp(p.mcap_usd! / p.tvl_usd, RATIO_FLOOR, RATIO_CAP).toFixed(3)),
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd)
    .slice(0, 12);
  const tokenised = snapshot.protocols.filter((p) => !recordsNoToken(p)).length;
  const yardsticks = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= PEER_MIN_TVL).length;
  const candidates = snapshot.protocols.filter(isCandidate).length;
  return {
    board,
    radar: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      rows: board,
      categories,
      peers,
      counts: {
        protocols: snapshot.protocols.length,
        tokenised: tokenised,
        yardsticks,
        candidates,
        board: board.length,
        watchlist: snapshot.watchlist.length,
      },
      global_multiple: Number(multiples.global.toFixed(4)),
    },
  };
}

/** The data file the dashboard reads: the same board, as a script that sets one global. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

/** Parse and shape-check the sealed snapshot; refuse anything else. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (typeof raw.as_of !== 'string' || typeof raw.floor_usd !== 'number' || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot is not the shape this radar scores');
  }
  for (const p of raw.protocols) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Array.isArray(p.chains)) {
      throw new Error(`snapshot protocol ${String(p.slug)} is missing a field this radar needs`);
    }
  }
  return raw;
}

/** Every gate rule for the board, checked locally before anything is handed in. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100-4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  let allEqual = board.length > 1;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (!slugs.has(row.slug)) return `row ${row.slug} is not one of the snapshot's protocols`;
    if (seen.has(row.slug)) return `row ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${row.slug} carries rank ${row.rank}, expected ${i + 1}`;
    if (!(row.implied_value_usd > 0) || row.implied_value_usd > 100_000_000_000_000) return `row ${row.slug} has an implied value out of range`;
    if (row.implied_value_usd > previous) return `implied value rises at rank ${row.rank}`;
    if (row.implied_value_usd !== board[0]!.implied_value_usd) allEqual = false;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.slug} has a farm step of ${len} characters`;
    }
  }
  if (allEqual) return 'every implied value is the same: the board ranks nothing';
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  return null;
}
