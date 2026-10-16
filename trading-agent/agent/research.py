"""The research session: scan watchlist, score setups, size trades, write a brief."""
from __future__ import annotations

from datetime import datetime, timezone, timedelta
from pathlib import Path

from .analyst import review_brief
from .quiver import QuiverSignals, base_ticker
from .risk import size_trade
from .strategy import evaluate

BH = timezone(timedelta(hours=3))
BRIEFS = Path(__file__).resolve().parent.parent / "briefs"


def run_session(broker, cfg: dict, session_name: str = "adhoc") -> tuple[str, list]:
    scfg, rcfg = cfg["strategy"], cfg["risk"]
    qs = QuiverSignals(cfg["quiver"]["lookback_days"])
    equity = broker.equity()
    positions = broker.positions()
    stock_set = set(cfg["quiver"]["stock_universe"])

    rows, plans, errors = [], [], []
    for group, symbols in cfg["watchlist"].items():
        for sym in symbols:
            try:
                df = broker.candles(sym, scfg["timeframe"], scfg["candles"])
                if len(df) < 50:
                    errors.append(f"{sym}: not enough candles"); continue
                q = qs.ticker(base_ticker(sym)) if base_ticker(sym) in stock_set else {"bias": 0, "note": ""}
                sig = evaluate(sym, df, scfg, q["bias"], q["note"])
                plan, why = size_trade(sig, equity, positions + [{"symbol": p.symbol} for p in plans], rcfg)
                if plan:
                    plans.append(plan)
                rows.append((group, sig, plan, why))
            except Exception as e:  # noqa: BLE001
                errors.append(f"{sym}: {e}")

    movers = qs.market_movers(cfg["quiver"]["stock_universe"]) if qs.q else []
    now = datetime.now(BH)
    L = [f"# Market brief — {session_name} — {now:%a %d %b %Y %H:%M} Bahrain",
         f"Mode: **{cfg['mode'].upper()}** · Equity: **${equity:,.2f}** · Open positions: {len(positions)}", ""]

    if positions:
        L.append("## Open positions")
        for p in positions:
            u = p.get("unrealized_pnl")
            L.append(f"- {p['symbol']} {p['side']} ${float(p['size'] or 0):,.0f} @ {p['entry_price']}"
                     + (f" · uPnL ${float(u):,.2f}" if u is not None else ""))
        L.append("")

    L.append("## Trade proposals (need your approval)")
    if plans:
        for i, p in enumerate(plans, 1):
            sig = next(s for _, s, pl, _ in rows if pl is p)
            L.append(f"**{i}. {p.side.upper()} {p.symbol}** — score {sig.score}/5")
            L.append(f"   entry ~{p.entry:.6g} · stop {p.sl:.6g} · target {p.tp:.6g} · size ${p.size_usd:,.0f} @ {p.leverage}x")
            L.append(f"   risk ${p.risk_usd:,.2f} → reward ${p.reward_usd:,.2f} · why: {', '.join(sig.reasons)}")
    else:
        L.append("_No setup met the rules this session. Sitting out is a position._")
    L.append("")

    L.append("## Watchlist scan")
    L.append("| Market | Group | Price | Bias | Score | Notes |")
    L.append("|---|---|---|---|---|---|")
    for group, sig, plan, why in rows:
        bias = {"buy": "Long", "sell": "Short"}.get(sig.side, "—")
        note = ", ".join(sig.reasons[:3]) if plan else (why if why != "no signal" else ", ".join(sig.reasons[:2]))
        L.append(f"| {sig.symbol} | {group} | {sig.price:.6g} | {bias} | {sig.score} | {note} |")
    L.append("")

    if movers:
        L.append("## Quiver alt-data")
        for m in movers[:8]:
            arrow = "▲" if m["bias"] > 0 else ("▼" if m["bias"] < 0 else "•")
            L.append(f"- {arrow} **{m['ticker']}** — {m['note']}")
        L.append("")
    if errors:
        L.append("## Data issues")
        L += [f"- {e}" for e in errors]

    text = "\n".join(L)
    try:
        take = review_brief(text, plans, cfg)
    except Exception as e:  # noqa: BLE001 — the analyst must never block the brief
        take = f"_Claude analyst failed: {e}_"
    if take:
        text += "\n\n## Claude's analyst view\n" + take + "\n"
    BRIEFS.mkdir(exist_ok=True)
    (BRIEFS / f"{now:%Y-%m-%d_%H%M}_{session_name}.md").write_text(text)
    (BRIEFS / "latest.md").write_text(text)
    return text, plans
