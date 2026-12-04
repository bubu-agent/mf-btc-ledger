# BTC Ledger bot

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/bubu-agent/mf-btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/bubu-agent/mf-btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Entry for [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) — a trading bot that starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, scored on final BTC × (1 − worst drawdown).

## Strategy

EMA-crossover trend follower with a trailing stop, per asset: buy 40% of total holdings when the fast EMA (10 steps) exceeds the slow EMA (16 steps) by more than 0.3%; sell everything when the fast EMA crosses back below the slow EMA or the close falls 4% below its peak since entry; 4-step cooldown after a sell. It sits out flat markets entirely instead of bleeding fees. Full rationale, tuning results and rejected ideas: [STRATEGY.md](STRATEGY.md).

Practice window (1–4 Dec 2026, kit dataset): **score 1.0460** — final 1.0662 BTC, worst drawdown 1.90%, 5 trades. House momentum baseline: 0.621. Hold: 1.000.

## Run

```sh
node main.ts
```

Reads candle lines on stdin (`{"asset":"ETH","t":…,"open":"…","high":"…","low":"…","close":"…","volume":"0"}`), answers each with one decision line (`{"action":"hold"}` or `{"action":"buy","pct":N}` / `{"action":"sell","pct":N}`), exits at end of input. Node 22+, no dependencies, deterministic.

## License

MIT — see [LICENSE](LICENSE).
