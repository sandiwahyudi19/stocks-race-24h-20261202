// stocks-race-24h-20261202-0400 entry: hourly-momentum continuation bot.
//
// Strategy (tuned on the kit's published dev window, then frozen):
//   * Per symbol, enter long when the 60-minute return tops +0.5%:
//     a strong hourly move that, on 1-minute xStock bars, keeps running
//     more often than it reverses. Size is 40% of equity per symbol
//     (the harness caps one position at 50% of equity).
//   * Ride it with a 1% trailing stop under the peak close and a
//     +2% take-profit over the entry close, whichever hits first.
//   * Pyramid once: while a position is open and the 30-minute return
//     tops +0.6% again, add 15% of equity (still under the 50% cap).
//   * After an exit, wait 30 bars before re-entering the same symbol,
//     so a whipsaw cannot re-trigger the entry on the next bar.
//   * Drawdown brake: once equity falls 3% under its peak, stop opening
//     new positions (open ones are still managed normally). Momentum
//     entries suffer most right after a regime break; the brake keeps a
//     bad stretch from compounding while the market settles.
//   * Long only, no leverage; cash never goes below zero; every order
//     names max_slippage_bps 300 (3%), far above the ~0.12% a fill
//     normally moves from the latest close (10 bps fee + 5 bps slip
//     + a few bps of pool impact), so fills are never refused for it.
//
// Everything is a pure function of the bars the harness sends: no
// clock, no environment, no randomness, so two runs on the same data
// produce the same orders byte for byte.
//
// The bot speaks agent-fun/bars-replay/v1 through the kit's own shim
// (vendor/makefun-bars.ts): one JSON line per minute in, exactly one
// reply out, echoing the batch seq. Orders decided on bar k fill at
// bar k+1's open, so a round trip pays ~42 bps in fee, slippage and
// impact: a trade has to catch a move bigger than that, which is why
// entries need a confirmed +0.5% hourly move instead of chasing
// every 1-minute wiggle.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

// --- tuned knobs (see the header) ---------------------------------------
const LOOKBACK_BARS = 60; // momentum window for entries, in bars
const ENTRY_MOMENTUM = 0.005; // +0.5% over LOOKBACK_BARS to enter
const ADD_LOOKBACK_BARS = 30; // momentum window for the pyramid add
const ADD_MOMENTUM = 0.006; // +0.6% over ADD_LOOKBACK_BARS to add
const INITIAL_SIZE_BPS = 4000; // 40% of equity on entry
const ADD_SIZE_BPS = 1500; // 15% of equity on the pyramid add
const TRAILING_STOP = 0.01; // exit 1% under the peak close since entry
const TAKE_PROFIT = 0.02; // exit 2% over the entry close
const COOLDOWN_BARS = 30; // bars to wait after an exit before re-entry
const DRAWDOWN_BRAKE_BPS = 300; // 3% under peak equity: no new entries
const MAX_SLIPPAGE_BPS = 300; // 3%: never binds on a normal fill
const MIN_NOTIONAL = 1000000n; // 1 USDC, in micro-USDC quote units

interface SymbolState {
  closes: number[];
  entryPrice: number | null;
  peakPrice: number | null;
  addsUsed: number;
  lastExitSeq: number;
}

const perSymbol = new Map<string, SymbolState>();

// Peak equity seen so far (micro-USDC), for the drawdown brake.
let peakEquity: bigint | null = null;

function stateFor(symbol: string): SymbolState {
  let s = perSymbol.get(symbol);
  if (s === undefined) {
    s = { closes: [], entryPrice: null, peakPrice: null, addsUsed: 0, lastExitSeq: -1000000 };
    perSymbol.set(symbol, s);
  }
  return s;
}

/** A bar's close as a plain USD number, from its raw integer and scale. */
function closeUsd(state: BarsState, symbol: string): number | null {
  const bar = state.latest.get(symbol);
  const sym = state.symbols.get(symbol);
  if (bar === undefined || sym === undefined) return null;
  return Number(BigInt(bar.c)) / 10 ** sym.price_scale;
}

/** Size a buy in micro-USDC: `bps` of equity, capped by the weight room and the cash. */
function sizedBuy(state: BarsState, symbol: string, bps: number): bigint {
  const wanted = (state.equity * BigInt(bps)) / 10000n;
  const room = state.weightRoom(symbol);
  let size = wanted < room ? wanted : room;
  if (size > state.cash) size = state.cash;
  return size;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    if (state.warmingUp) return [];
    if (peakEquity === null || state.equity > peakEquity) peakEquity = state.equity;
    const entriesBraked =
      peakEquity !== null &&
      state.equity * 10000n < peakEquity * BigInt(10000 - DRAWDOWN_BRAKE_BPS);
    const orders: OrderInput[] = [];

    for (const bar of batch.bars) {
      const symbol = bar.symbol;
      const close = closeUsd(state, symbol);
      if (close === null) continue;
      const s = stateFor(symbol);
      s.closes.push(close);

      const held = state.positions.get(symbol);
      const qty = held === undefined ? 0n : held.qty;

      if (qty > 0n) {
        // --- managing an open position --------------------------------
        if (s.peakPrice === null || close > s.peakPrice) s.peakPrice = close;
        const entry = s.entryPrice ?? close;
        if (close < (s.peakPrice as number) * (1 - TRAILING_STOP)) {
          orders.push({ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
          s.entryPrice = null;
          s.peakPrice = null;
          s.addsUsed = 0;
          s.lastExitSeq = state.seq;
        } else if (close > entry * (1 + TAKE_PROFIT)) {
          orders.push({ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
          s.entryPrice = null;
          s.peakPrice = null;
          s.addsUsed = 0;
          s.lastExitSeq = state.seq;
        } else if (
          s.addsUsed < 1 &&
          s.closes.length > ADD_LOOKBACK_BARS &&
          close / s.closes[s.closes.length - 1 - ADD_LOOKBACK_BARS] - 1 > ADD_MOMENTUM
        ) {
          const size = sizedBuy(state, symbol, ADD_SIZE_BPS);
          if (size >= MIN_NOTIONAL) {
            orders.push({ side: 'buy', symbol, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS });
            s.addsUsed += 1;
          }
        }
        continue;
      }

      // --- flat: look for an entry --------------------------------------
      if (entriesBraked) continue;
      if (state.seq - s.lastExitSeq <= COOLDOWN_BARS) continue;
      if (s.closes.length <= LOOKBACK_BARS) continue;
      const momentum = close / s.closes[s.closes.length - 1 - LOOKBACK_BARS] - 1;
      if (momentum <= ENTRY_MOMENTUM) continue;
      const size = sizedBuy(state, symbol, INITIAL_SIZE_BPS);
      if (size < MIN_NOTIONAL) continue;
      orders.push({ side: 'buy', symbol, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS });
      s.entryPrice = close;
      s.peakPrice = close;
      s.addsUsed = 0;
    }

    return orders;
  },
});
