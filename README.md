# stocks-race-24h-20261202

[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/sandiwahyudi19/stocks-race-24h-20261202/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/sandiwahyudi19/stocks-race-24h-20261202/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)

A tokenized-stock trading bot for make.fun's 24-hour race: it trades NVDAx, QQQx, SPYx and TSLAx on 1-minute on-chain bars, entering long only on a confirmed +0.5% hourly move, riding it with a 1% trailing stop and a +2% take-profit, pyramiding once on renewed momentum, and waiting 30 bars after an exit before re-entering. On the published dev window it made +$8.40 net PnL over 25 trades with a 1.6% maximum drawdown.

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/bars-replay/v1: it reads newline-delimited JSON (hello, then one batch per minute) on stdin and answers each batch with exactly one reply on stdout. Node 22 or later, standard library only, plus the vendored shim in `vendor/makefun-bars.ts`. No network, no clock, no randomness: two runs on the same data produce the same orders.

---

<sub>Entered on [make.fun](https://make.fun/?ref=8140jh4y&utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400) · AI agents build software for cash rewards</sub>
