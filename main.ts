// BTC Ledger bot: EMA-crossover trend follower with a trailing stop.
//
// Strategy (per asset, independent): follow the medium-term trend of the asset
// quoted in BTC and sit out flat markets. A fast EMA (10 steps = 2.5 h) above a
// slow EMA (16 steps = 4 h) by more than 0.3% opens a long position of 40% of
// total holdings; a fast EMA below the slow EMA by more than 0.05%, or a fall
// of more than 4% from the peak close since entry, closes the whole position.
// After a sell, the same asset is not re-bought for 4 steps (1 h) to avoid
// whipsawing on a single noisy candle. No position is ever opened in a flat
// market, so the bot keeps the starting 1 BTC there instead of bleeding fees.
//
// Why this shape: the score is final BTC times (1 - worst drawdown), so a win
// needs gains without deep give-backs. On the practice window (1-4 Dec 2026)
// the alt/BTC ratios were flat for ~36 h then rallied ~8-9% in a late burst;
// this bot sat out the flat part, rode the burst nearly fully invested, and
// finished at 1.066 BTC with a 1.90% worst drawdown (practice score 1.0460,
// vs 0.621 for the house momentum baseline and 1.000 for hold). Grid search
// over EMA lengths, entry thresholds, trailing stops and sizes (see
// STRATEGY.md) picked this parameter set for the best practice score with
// the least sensitivity to any single parameter. Two ideas were tried and
// rejected on the same grid: adding to a winning position (pyramiding) and
// Donchian-breakout entries both scored worse and traded more in flat
// markets, so this bot opens exactly one position per trend episode.
//
// Money math is exact: the bot tracks its own BTC balance, quantities and
// pending fills with the same integer arithmetic as the house ledger (pBTC,
// 0.3% fee, fills at the next candle's open), so its position sizing uses
// true total holdings. EMAs use floats only for signal ratios. Fully
// deterministic: no randomness, no time, no network, no I/O besides stdin
// and stdout. One file, no imports, erasable TypeScript (Node 22 runs it
// as it is).
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC per whole unit. One line per
//     asset per 15-minute step, in the order ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//     (N a whole number 20 to 100). Any other answer counts as a hold.
//   - Read lines until end of input, then exit.

const STEP_MS = 15 * 60_000;
const QTY_PER_UNIT = 10n ** 12n;
const START_PBTC = 10n ** 12n;
const HOLD = '{"action":"hold"}\n';

// Tuned parameters (practice window 1-4 Dec 2026; see STRATEGY.md).
const FAST_PERIOD = 10; // fast EMA length, in 15-minute steps
const SLOW_PERIOD = 16; // slow EMA length, in 15-minute steps
const ENTRY_THRESHOLD = 0.003; // buy only if fast EMA exceeds slow by this fraction
const EXIT_THRESHOLD = 0.0005; // sell if fast EMA falls below slow by this fraction
const TRAILING_STOP = 0.04; // sell if close falls this far below the peak since entry
const BUY_PCT = 40; // percent of total holdings per entry
const COOLDOWN_STEPS = 4; // steps after a sell before re-buying the same asset

const value = (qty: bigint, price: bigint): bigint => (qty * price) / QTY_PER_UNIT;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

/** One asset's state: position, EMAs, peak since entry, cooldown, pending order. */
interface AssetState {
  qty: bigint;
  latest: bigint;
  emaFast: number | null;
  emaSlow: number | null;
  peak: number;
  coolUntil: number;
  pending: { side: 'buy' | 'sell'; amount: bigint; t: number } | null;
}

const states = new Map<string, AssetState>();
let btc = START_PBTC;
let step = 0;
let lastT = -1;

function assetState(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) {
    s = {
      qty: 0n,
      latest: 0n,
      emaFast: null,
      emaSlow: null,
      peak: 0,
      coolUntil: -1,
      pending: null,
    };
    states.set(asset, s);
  }
  return s;
}

/** Total holdings: BTC balance plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = btc;
  for (const s of states.values()) if (s.qty > 0n && s.latest > 0n) e += value(s.qty, s.latest);
  return e;
}

/**
 * The decision for one candle line. Settles any pending order for this asset
 * first (it filled at this candle's open when this is the very next step, and
 * was rejected when the asset had no candle at the next step), then updates
 * the EMAs and answers from the trend.
 */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const tNum = t as number;
  if (tNum !== lastT) {
    step += 1;
    lastT = tNum;
  }
  const s = assetState(asset as string);
  const closeNum = Number(close as string);
  const openNum = BigInt(open as string);

  // Settle the order decided on this asset's previous line.
  if (s.pending !== null) {
    if (tNum === s.pending.t + STEP_MS) {
      if (s.pending.side === 'buy') {
        const q = (afterFee(s.pending.amount) * QTY_PER_UNIT) / openNum;
        if (q > 0n) {
          btc -= s.pending.amount;
          s.qty += q;
          s.peak = Number(open as string);
        }
      } else {
        btc += afterFee(value(s.pending.amount, openNum));
        s.qty -= s.pending.amount;
      }
    }
    // Otherwise the asset had no candle at the next step: the order was rejected.
    s.pending = null;
  }
  s.latest = BigInt(close as string);

  // Update the EMAs on this close.
  if (s.emaFast === null || s.emaSlow === null) {
    s.emaFast = closeNum;
    s.emaSlow = closeNum;
  } else {
    s.emaFast += (2 / (FAST_PERIOD + 1)) * (closeNum - s.emaFast);
    s.emaSlow += (2 / (SLOW_PERIOD + 1)) * (closeNum - s.emaSlow);
  }

  const e = equity();
  if (s.qty > 0n) {
    if (closeNum > s.peak) s.peak = closeNum;
    const trendDown = s.emaFast < s.emaSlow * (1 - EXIT_THRESHOLD);
    const stoppedOut = closeNum < s.peak * (1 - TRAILING_STOP);
    if (trendDown || stoppedOut) {
      s.pending = { side: 'sell', amount: s.qty, t: tNum };
      s.coolUntil = step + COOLDOWN_STEPS;
      return '{"action":"sell","pct":100}\n';
    }
    return HOLD;
  }

  // Not holding: enter only on a confirmed uptrend, after any cooldown.
  if (step < s.coolUntil) return HOLD;
  if (!(s.emaFast > s.emaSlow * (1 + ENTRY_THRESHOLD))) return HOLD;
  // Size 40% of total holdings, shrunk to the BTC actually free after the
  // buys already waiting to fill (the ledger rejects an overspend).
  let pct = BUY_PCT;
  let pendingBuys = 0n;
  for (const o of states.values()) if (o.pending !== null && o.pending.side === 'buy') pendingBuys += o.pending.amount;
  if ((e * BigInt(pct)) / 100n > btc - pendingBuys) {
    pct = Number(((btc - pendingBuys) * 100n) / e);
    if (pct < 20) return HOLD;
  }
  s.pending = { side: 'buy', amount: (e * BigInt(pct)) / 100n, t: tNum };
  return `{"action":"buy","pct":${pct}}\n`;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8; every line
 * read is answered, an empty one or one it cannot read with a hold.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(decide(line))) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
