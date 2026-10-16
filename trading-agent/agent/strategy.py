"""Day-trading strategy: trend + VWAP + momentum confluence, ATR-based stop/target.

Score (0-5), long side (mirrored for short):
  1. EMA fast > EMA slow            (intraday trend)
  2. close > session VWAP           (buyers in control today)
  3. RSI between 50 and 70          (momentum, not yet stretched)
  4. volume above 20-bar average    (participation)
  5. Quiver tailwind                (congress/insider buying, gov contracts, WSB buzz)
A trade is proposed only when score >= min_score AND rules 1+2 both agree.
This is a starting point to test, not a proven edge.
"""
from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

from .indicators import add_all


@dataclass
class Signal:
    symbol: str
    side: str            # buy | sell | none
    score: int
    price: float
    stop: float
    target: float
    atr: float
    reasons: list[str]

    @property
    def actionable(self) -> bool:
        return self.side in ("buy", "sell")


def evaluate(symbol: str, df: pd.DataFrame, cfg: dict, quiver_bias: int = 0, quiver_note: str = "") -> Signal:
    d = add_all(df, cfg).iloc[-1]
    px, a = float(d.close), float(d.atr)

    long_r, short_r = [], []
    if d.ema_f > d.ema_s: long_r.append("EMA trend up")
    else: short_r.append("EMA trend down")
    if d.close > d.vwap: long_r.append(f"above VWAP {d.vwap:.4g}")
    else: short_r.append(f"below VWAP {d.vwap:.4g}")
    if 50 < d.rsi < 70: long_r.append(f"RSI {d.rsi:.0f} bullish")
    if 30 < d.rsi < 50: short_r.append(f"RSI {d.rsi:.0f} bearish")
    if d.vol_ma and d.volume > d.vol_ma:
        long_r.append("volume > avg"); short_r.append("volume > avg")
    if quiver_bias > 0: long_r.append(f"Quiver: {quiver_note}")
    if quiver_bias < 0: short_r.append(f"Quiver: {quiver_note}")

    core_long = d.ema_f > d.ema_s and d.close > d.vwap
    core_short = d.ema_f < d.ema_s and d.close < d.vwap
    stop_d = cfg["stop_atr"] * a

    if core_long and len(long_r) >= cfg["min_score"] and len(long_r) >= len(short_r):
        return Signal(symbol, "buy", len(long_r), px, px - stop_d, px + stop_d * cfg["target_rr"], a, long_r)
    if core_short and len(short_r) >= cfg["min_score"]:
        return Signal(symbol, "sell", len(short_r), px, px + stop_d, px - stop_d * cfg["target_rr"], a, short_r)
    best = long_r if len(long_r) >= len(short_r) else short_r
    return Signal(symbol, "none", len(best), px, 0, 0, a, best)


def signals_series(df: pd.DataFrame, cfg: dict) -> pd.DataFrame:
    """Vectorised version for backtesting (no Quiver term — it isn't point-in-time here)."""
    d = add_all(df, cfg)
    L = (d.ema_f > d.ema_s).astype(int) + (d.close > d.vwap).astype(int) + ((d.rsi > 50) & (d.rsi < 70)).astype(int) + (d.volume > d.vol_ma).astype(int)
    S = (d.ema_f < d.ema_s).astype(int) + (d.close < d.vwap).astype(int) + ((d.rsi > 30) & (d.rsi < 50)).astype(int) + (d.volume > d.vol_ma).astype(int)
    d["long"] = (d.ema_f > d.ema_s) & (d.close > d.vwap) & (L >= cfg["min_score"])
    d["short"] = (d.ema_f < d.ema_s) & (d.close < d.vwap) & (S >= cfg["min_score"])
    return d
