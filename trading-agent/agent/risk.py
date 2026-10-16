"""Hard risk gate. Every order passes through here; nothing bypasses it."""
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from .strategy import Signal

DAY_FILE = Path(__file__).resolve().parent.parent / "data" / "day_start_equity.json"


@dataclass
class OrderPlan:
    symbol: str
    side: str
    size_usd: float
    leverage: int
    entry: float
    sl: float
    tp: float
    risk_usd: float
    reward_usd: float


def day_start_equity(equity: float) -> float:
    today = date.today().isoformat()
    if DAY_FILE.exists():
        d = json.loads(DAY_FILE.read_text())
        if d.get("date") == today:
            return d["equity"]
    DAY_FILE.parent.mkdir(exist_ok=True)
    DAY_FILE.write_text(json.dumps({"date": today, "equity": equity}))
    return equity


def size_trade(sig: Signal, equity: float, open_positions: list, rcfg: dict) -> tuple[OrderPlan | None, str]:
    if not sig.actionable:
        return None, "no signal"
    if rcfg["require_stop_loss"] and not sig.stop:
        return None, "missing stop loss"
    if len(open_positions) >= rcfg["max_open_positions"]:
        return None, f"already {len(open_positions)} open positions (max {rcfg['max_open_positions']})"
    if equity <= 0:
        return None, "no equity"
    if any(p.get("symbol") == sig.symbol for p in open_positions):
        return None, "already in this market"

    start = day_start_equity(equity)
    dd = (start - equity) / start * 100 if start else 0
    if dd >= rcfg["daily_loss_limit_pct"]:
        return None, f"daily loss limit hit ({dd:.2f}% down) — no new trades today"

    stop_frac = abs(sig.price - sig.stop) / sig.price
    if stop_frac <= 0:
        return None, "invalid stop distance"
    risk_usd = equity * rcfg["account_risk_pct"] / 100
    notional = risk_usd / stop_frac                       # loss at stop == risk_usd
    max_margin = equity * rcfg["max_position_pct"] / 100
    notional = min(notional, max_margin * rcfg["max_leverage"])
    # lowest leverage that keeps margin (notional / lev) within max_position_pct of equity
    lev = max(1, min(rcfg["max_leverage"], math.ceil(notional / max_margin)))
    real_risk = notional * stop_frac
    reward = notional * abs(sig.target - sig.price) / sig.price
    return OrderPlan(sig.symbol, sig.side, round(notional, 2), lev, sig.price,
                     round(sig.stop, 6), round(sig.target, 6), round(real_risk, 2), round(reward, 2)), "ok"
