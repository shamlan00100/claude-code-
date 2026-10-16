"""Broker layer: Liquid (live) and a local PaperBroker with the same interface.

Liquid SDK methods used (liquidtrading-python):
  get_markets, get_ticker, get_candles, get_account, get_balances, get_positions,
  place_order(symbol, side, type, size, leverage, price, tp, sl), close_position,
  cancel_all_orders.
`size` is treated as USD notional — verify on a tiny order before scaling up.
"""
from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass, asdict, field
from pathlib import Path

import pandas as pd


def _get(obj, key, default=None):
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def candles_to_df(candles) -> pd.DataFrame:
    rows = []
    for c in candles:
        rows.append({
            "time": _get(c, "timestamp", _get(c, "time", _get(c, "t"))),
            "open": float(_get(c, "open", _get(c, "o"))),
            "high": float(_get(c, "high", _get(c, "h"))),
            "low": float(_get(c, "low", _get(c, "l"))),
            "close": float(_get(c, "close", _get(c, "c"))),
            "volume": float(_get(c, "volume", _get(c, "v", 0)) or 0),
        })
    df = pd.DataFrame(rows)
    if not df.empty:
        t = df["time"]
        unit = "ms" if pd.api.types.is_numeric_dtype(t) and t.max() > 1e12 else ("s" if pd.api.types.is_numeric_dtype(t) else None)
        df["time"] = pd.to_datetime(t, unit=unit, utc=True)
        df = df.sort_values("time").reset_index(drop=True)
    return df


class LiquidBroker:
    name = "liquid"

    def __init__(self):
        from liquidtrading import LiquidClient  # imported lazily so paper mode works without it
        key, secret = os.getenv("LIQUID_API_KEY"), os.getenv("LIQUID_API_SECRET")
        if not key or not secret:
            raise RuntimeError("Set LIQUID_API_KEY and LIQUID_API_SECRET in .env")
        self.c = LiquidClient(api_key=key, api_secret=secret, max_retries=3)

    def markets(self):
        return self.c.get_markets()

    def price(self, symbol: str) -> float:
        return float(_get(self.c.get_ticker(symbol), "mark_price"))

    def candles(self, symbol: str, interval: str, limit: int) -> pd.DataFrame:
        return candles_to_df(self.c.get_candles(symbol, interval=interval, limit=limit))

    def equity(self) -> float:
        acct = self.c.get_account()
        for k in ("equity", "total_equity", "account_value", "balance"):
            v = _get(acct, k)
            if v is not None:
                return float(v)
        return float(_get(self.c.get_balances(), "total", 0))

    def positions(self) -> list[dict]:
        out = []
        for p in self.c.get_positions():
            out.append({k: _get(p, k) for k in ("symbol", "side", "size", "entry_price", "unrealized_pnl", "leverage")})
        return out

    def place(self, symbol, side, size_usd, leverage, sl, tp, order_type="market", price=None):
        kw = dict(type=order_type, size=round(size_usd, 2), leverage=leverage, sl=sl, tp=tp)
        if order_type == "limit":
            kw.update(price=price, time_in_force="gtc")
        o = self.c.place_order(symbol, side, **kw)
        return {"id": _get(o, "id", _get(o, "order_id")), "status": _get(o, "status")}

    def close(self, symbol):
        return self.c.close_position(symbol)

    def cancel_all(self):
        return self.c.cancel_all_orders()


@dataclass
class PaperPosition:
    symbol: str
    side: str
    size: float
    entry_price: float
    leverage: float
    sl: float
    tp: float
    opened: float = field(default_factory=time.time)


class PaperBroker:
    """Simulated fills against real Liquid prices (if keys present) or supplied data."""
    name = "paper"
    STATE = Path(__file__).resolve().parent.parent / "data" / "paper_state.json"

    def __init__(self, data_source: LiquidBroker | None = None, start_equity: float = 10_000):
        self.src = data_source
        if self.STATE.exists():
            s = json.loads(self.STATE.read_text())
            self.cash, self.pos = s["cash"], [PaperPosition(**p) for p in s["pos"]]
        else:
            self.cash, self.pos = start_equity, []

    def _save(self):
        self.STATE.parent.mkdir(exist_ok=True)
        self.STATE.write_text(json.dumps({"cash": self.cash, "pos": [asdict(p) for p in self.pos]}, indent=2))

    def markets(self):
        return self.src.markets() if self.src else []

    def _need_src(self):
        if self.src is None:
            raise RuntimeError("no market data: add Liquid read-only keys to .env")
        return self.src

    def price(self, symbol):
        return self._need_src().price(symbol)

    def candles(self, symbol, interval, limit):
        return self._need_src().candles(symbol, interval, limit)

    def _upnl(self, p: PaperPosition, px: float) -> float:
        d = 1 if p.side == "buy" else -1
        return d * (px - p.entry_price) / p.entry_price * p.size

    def equity(self):
        eq = self.cash
        for p in self.pos:
            try:
                eq += self._upnl(p, self.price(p.symbol))
            except Exception:
                pass
        return eq

    def positions(self):
        out = []
        for p in self.pos:
            try:
                px = self.price(p.symbol)
                u = self._upnl(p, px)
            except Exception:
                u = None
            out.append({"symbol": p.symbol, "side": p.side, "size": p.size, "entry_price": p.entry_price,
                        "unrealized_pnl": u, "leverage": p.leverage, "sl": p.sl, "tp": p.tp})
        return out

    def place(self, symbol, side, size_usd, leverage, sl, tp, order_type="market", price=None, fill_price=None):
        px = fill_price or price or self.price(symbol)
        self.pos.append(PaperPosition(symbol, side, size_usd, px, leverage, sl, tp))
        self._save()
        return {"id": f"paper-{int(time.time()*1000)}", "status": "filled", "price": px}

    def check_stops(self):
        """Close paper positions whose SL/TP has been touched. Call from `watch`."""
        closed = []
        for p in list(self.pos):
            px = self.price(p.symbol)
            hit = (p.side == "buy" and (px <= p.sl or px >= p.tp)) or (p.side == "sell" and (px >= p.sl or px <= p.tp))
            if hit:
                pnl = self._upnl(p, px)
                self.cash += pnl
                self.pos.remove(p)
                closed.append((p.symbol, round(pnl, 2)))
        if closed:
            self._save()
        return closed

    def close(self, symbol):
        for p in list(self.pos):
            if p.symbol == symbol:
                self.cash += self._upnl(p, self.price(symbol))
                self.pos.remove(p)
        self._save()

    def cancel_all(self):
        return 0
