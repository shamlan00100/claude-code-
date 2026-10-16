"""Bar-by-bar backtest of the strategy with ATR stop/target, fees and slippage.
One position at a time per market; intrabar stop is assumed hit before target (conservative).
"""
from __future__ import annotations

import pandas as pd

from .strategy import signals_series


def backtest(df: pd.DataFrame, cfg: dict, risk_pct: float = 0.5, fee_bps: float = 5, slip_bps: float = 2,
             start_equity: float = 10_000, max_notional_x: float | None = None) -> dict:
    """max_notional_x caps notional at this multiple of equity (live: max_position_pct/100 * max_leverage)."""
    d = signals_series(df, cfg).dropna().reset_index(drop=True)
    eq, pos, trades, curve = start_equity, None, [], []
    cost = (fee_bps + slip_bps) / 1e4

    for i in range(1, len(d)):
        bar, prev = d.iloc[i], d.iloc[i - 1]
        exited = False
        if pos:
            side, entry, sl, tp, notional = pos
            hit_sl = bar.low <= sl if side == 1 else bar.high >= sl
            hit_tp = bar.high >= tp if side == 1 else bar.low <= tp
            exitp = sl if hit_sl else (tp if hit_tp else None)
            if exitp is not None:
                pnl = side * (exitp - entry) / entry * notional - 2 * cost * notional
                eq += pnl
                trades.append({"time": bar.time, "side": "long" if side == 1 else "short", "pnl": pnl})
                pos, exited = None, True
        if pos is None and not exited and (prev.long or prev.short):
            side = 1 if prev.long else -1
            entry = bar.open
            stop_d = cfg["stop_atr"] * prev.atr
            if stop_d > 0:
                notional = eq * risk_pct / 100 / (stop_d / entry)
                if max_notional_x:
                    notional = min(notional, eq * max_notional_x)
                pos = (side, entry, entry - side * stop_d, entry + side * stop_d * cfg["target_rr"], notional)
        curve.append(eq)

    t = pd.DataFrame(trades)
    c = pd.Series(curve) if curve else pd.Series([start_equity])
    dd = ((c - c.cummax()) / c.cummax()).min() * 100
    wins = t[t.pnl > 0] if len(t) else t
    losses = t[t.pnl <= 0] if len(t) else t
    pf = wins.pnl.sum() / -losses.pnl.sum() if len(losses) and losses.pnl.sum() else float("inf")
    return {
        "trades": len(t),
        "win_rate": round(len(wins) / len(t) * 100, 1) if len(t) else 0,
        "return_pct": round(float(eq / start_equity - 1) * 100, 2),
        "max_drawdown_pct": round(float(dd), 2),
        "profit_factor": round(float(pf), 2) if pf != float("inf") else "inf",
        "final_equity": round(float(eq), 2),
        "curve": c,
        "trade_log": t,
    }
