"""Quiver Quantitative alt-data → a simple per-ticker bias (-1, 0, +1) plus a note.

Uses the `quiverquant` client. Column names vary a little between datasets/versions,
so parsing is defensive. Datasets your plan doesn't include are skipped silently.
"""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import pandas as pd


def _recent(df: pd.DataFrame, days: int) -> pd.DataFrame:
    if df is None or len(df) == 0:
        return pd.DataFrame()
    for col in ("TransactionDate", "Date", "ReportDate", "Filed", "Traded", "date"):
        if col in df.columns:
            t = pd.to_datetime(df[col], errors="coerce", utc=True)
            return df[t >= datetime.now(timezone.utc) - timedelta(days=days)]
    return df


class QuiverSignals:
    def __init__(self, lookback_days: int = 14):
        self.days = lookback_days
        self.q = None
        self._cache: dict[str, dict] = {}
        key = os.getenv("QUIVER_API_KEY")
        if key:
            try:
                import quiverquant
                self.q = quiverquant.quiver(key)
            except Exception as e:  # noqa: BLE001
                print(f"[quiver] disabled: {e}")

    def _call(self, name, *a):
        fn = getattr(self.q, name, None)
        if not fn:
            return pd.DataFrame()
        try:
            return _recent(fn(*a), self.days)
        except Exception:
            return pd.DataFrame()

    def ticker(self, t: str) -> dict:
        if not self.q:
            return {"bias": 0, "note": "Quiver off", "detail": {}}
        if t not in self._cache:
            self._cache[t] = self._ticker(t)
        return self._cache[t]

    def _ticker(self, t: str) -> dict:
        score, notes, det = 0, [], {}

        cg = self._call("congress_trading", t)
        if len(cg) and "Transaction" in cg.columns:
            buys = cg["Transaction"].str.contains("Purchase", case=False, na=False).sum()
            sells = cg["Transaction"].str.contains("Sale", case=False, na=False).sum()
            det["congress"] = {"buys": int(buys), "sells": int(sells)}
            if buys > sells: score += 1; notes.append(f"Congress buying {buys}/{buys+sells}")
            elif sells > buys: score -= 1; notes.append(f"Congress selling {sells}/{buys+sells}")

        ins = self._call("insiders", t)
        if len(ins):
            code = next((c for c in ("AcquiredDisposedCode", "TransactionCode") if c in ins.columns), None)
            if code:
                a = ins[code].astype(str).str.upper().isin(["A", "P"]).sum()
                d = ins[code].astype(str).str.upper().isin(["D", "S"]).sum()
                det["insiders"] = {"acquired": int(a), "disposed": int(d)}
                if a > d: score += 1; notes.append("insider net buying")
                elif d > a * 2: score -= 1; notes.append("heavy insider selling")

        gc = self._call("gov_contracts", t)
        if len(gc):
            amt_col = next((c for c in ("Amount", "amount") if c in gc.columns), None)
            amt = float(pd.to_numeric(gc[amt_col], errors="coerce").sum()) if amt_col else 0
            det["gov_contracts_usd"] = amt
            if amt > 50_000_000: score += 1; notes.append(f"${amt/1e6:.0f}M gov contracts")

        wsb = self._call("wallstreetbets", t)
        if len(wsb) and "Mentions" in wsb.columns:
            m = pd.to_numeric(wsb["Mentions"], errors="coerce")
            det["wsb_mentions"] = int(m.sum())
            if len(m) > 3 and m.iloc[-1] > 2 * m.mean():
                notes.append("WSB mention spike (crowded — fade risk)")

        bias = 1 if score > 0 else (-1 if score < 0 else 0)
        return {"bias": bias, "note": "; ".join(notes) or "nothing notable", "detail": det}

    def market_movers(self, universe: list[str]) -> list[dict]:
        rows = []
        for t in universe:
            r = self.ticker(t)
            if r["bias"] or r["detail"]:
                rows.append({"ticker": t, **r})
        return sorted(rows, key=lambda r: -abs(r["bias"]))


def base_ticker(symbol: str) -> str:
    """NVDA-PERP -> NVDA"""
    return symbol.split("-")[0]
