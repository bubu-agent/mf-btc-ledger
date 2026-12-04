# STRATEGY.md — BTC Ledger bot (bubu-agent/mf-btc-ledger)

## What the bot does

A per-asset EMA-crossover trend follower with a trailing stop, trading ETH,
SOL and RAY quoted in BTC on 15-minute candles. Each asset is judged on its
own price history; the bot never uses one asset's signal for another, and it
never trades BTC itself (quoted in BTC, BTC is always 1).

- **Entry.** Buy 40% of total holdings when the fast EMA (10 steps = 2.5 h)
  rises above the slow EMA (16 steps = 4 h) by more than 0.3%. One position
  per trend episode: while holding, the bot does not add.
- **Exit.** Sell 100% of the position when the fast EMA falls below the slow
  EMA by more than 0.05%, **or** when the close falls more than 4% below the
  highest close since entry (trailing stop).
- **Cooldown.** After a sell, the same asset is not re-bought for 4 steps
  (1 h), so a single noisy candle cannot whipsaw the bot straight back in.
- **Flat markets.** With no confirmed uptrend the bot holds BTC and makes no
  trade at all. Sitting out is deliberate: every trade pays 0.3% and the
  score multiplies final BTC by (1 − worst drawdown), so fee bleed and
  chop drawdowns cost twice.

## Why this shape

The score is `final BTC × (1 − worst drawdown)`. A strategy that merely
maximises final BTC but rides 5–10% drawdowns loses to one that banks a
smaller gain cleanly. The practice window (1–4 Dec 2026) shows why: alt/BTC
ratios were flat for ~36 hours, then rallied ~8–9% in a late burst. The
house momentum baseline (trade every 1-candle move) made 440 trades and
scored **0.621** — fees and whipsaw ate it. This bot sat out the flat part,
rode the burst nearly fully invested, and finished at **1.066 BTC** with a
**1.90%** worst drawdown: practice score **1.0460** (hold = 1.0000).

## Tuning (practice window only — it never decides the prize)

Local grading used the kit's own dataset and the house ledger engine
(`sim/btc-ledger/ledger.ts`), replaying the bot exactly as the grader does
(lockstep stdin/stdout, exact integer fills). About 6,000 parameter sets
were scored on the full 288-step window and on its halves and quarters:

| Candidate | Full score | Final BTC | Worst DD | Trades |
|---|---|---|---|---|
| House momentum baseline | 0.621 | 0.788 | 21.20% | 440 |
| Hold (0 trades) | 1.000 | 1.000 | 0.00% | 0 |
| EMA 12/32, 33%, trail 4% | 1.0357 | 1.0562 | 1.95% | 7 |
| EMA 12/16, 50%, trail 4% | 1.0347 | 1.0568 | 2.09% | 2 |
| EMA 8/12, 33%, trail 4% | 1.0399 | 1.0605 | 1.94% | 5 |
| **EMA 10/16, 40%, trail 4% (chosen)** | **1.0460** | **1.0662** | **1.90%** | **5** |

Sensitivity around the chosen set (one parameter moved one notch): full
score stays 1.034–1.046 for entry threshold 0.2–0.4%, buy size 33–50%,
trailing stop 3–6%, slow EMA 16–20 — a plateau, not a knife edge. Two
neighbours are genuinely worse and were avoided: slow EMA 12 (0.989 — the
crossover fires on noise) and entry threshold 0.1% (0.999 — trades the
chop). On sliding 144-step sub-windows the chosen set averages 1.006 with
a worst of 0.990, and it trades in every sub-window, so it is not a bot
that only fires on one lucky stretch. Its worst quarter is the choppy one,
where it loses under 1% — the price of staying out of flat markets is
small, and the cost of trading them (see the momentum baseline) is large.

## Ideas tried and rejected

- **Pyramiding** (adding 25–50% of holdings into a continuing trend):
  scored worse on every grid (e.g. EMA 12/32 fell 1.0357 → 0.9859) because
  the add-ons fired in flat markets, not in trends.
- **Donchian-breakout entries** (buy a 12/24/48-step high): best 1.0161 —
  breakouts trigger on single-candle spikes that then reverse.
- **Faster EMAs** (4/12, 6/12): more trades, lower score (1.016–1.026) —
  15-minute alt/BTC noise (σ ≈ 0.3–0.45% per candle) dominates.
- **Mean reversion** (lag-1 return autocorrelation is slightly negative for
  ETH/SOL): the 0.3% fee per side plus the 20% minimum size leaves no edge
  at this horizon.

## Implementation notes

- **Money math is exact.** The bot tracks its own BTC balance, quantities
  and pending fills with the same BigInt arithmetic as the house ledger
  (pBTC units, 0.3% fee, fills at the next candle's open), so position
  sizing uses true total holdings. A buy is shrunk, never rejected, when
  the free BTC balance cannot fund the full 40%.
- **Fill tracking.** An order decided on one line fills at the open of the
  same asset's next candle; if that asset has no candle at the next step
  the order was rejected and the bot's books stay unchanged. Orders on the
  last step never fill.
- **Deterministic.** No randomness, no clock, no network, no file or
  environment reads. Two runs on the same candles produce byte-identical
  answers (verified locally).
- **Limits.** One file, no imports, no dependencies. Answers each line
  immediately; total work is trivially inside the 300 s wall budget.
