#!/usr/bin/env python3
"""AI trading agent — CLI.

  python main.py markets                 list Liquid symbols
  python main.py brief [--session NAME]  research session → briefs/latest.md + pending trades
  python main.py execute                 review pending trades, approve one by one
  python main.py positions               open positions + equity
  python main.py close SYMBOL            close one position
  python main.py kill                    cancel all orders and close everything
  python main.py backtest SYMBOL [--interval 15m] [--limit 1000]
  python main.py watch [--every 5]       alert loop: new setups + paper stop/target checks
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from dataclasses import asdict
from datetime import datetime
from pathlib import Path

import yaml
from dotenv import load_dotenv

from agent.backtest import backtest
from agent.broker import LiquidBroker, PaperBroker
from agent.research import run_session
from agent.risk import OrderPlan, day_start_equity, size_trade
from agent.strategy import evaluate

ROOT = Path(__file__).resolve().parent
PENDING = ROOT / "data" / "pending.json"
JOURNAL = ROOT / "data" / "journal.jsonl"
MAX_DRIFT = 0.004  # refuse to execute if price moved >0.4% since the brief


def load_cfg():
    return yaml.safe_load((ROOT / "config.yaml").read_text())


def get_broker(cfg):
    live_data = None
    try:
        live_data = LiquidBroker()
    except Exception as e:  # noqa: BLE001
        if cfg["mode"] == "live":
            sys.exit(f"Live mode needs Liquid credentials: {e}")
        print(f"[warn] no Liquid connection ({e}); paper mode needs market data from Liquid.")
    return live_data if cfg["mode"] == "live" else PaperBroker(live_data)


def journal(event: dict):
    JOURNAL.parent.mkdir(exist_ok=True)
    with JOURNAL.open("a") as f:
        f.write(json.dumps({"ts": datetime.now().isoformat(timespec="seconds"), **event}, default=str) + "\n")


def cmd_brief(cfg, args):
    b = get_broker(cfg)
    text, plans = run_session(b, cfg, args.session)
    PENDING.parent.mkdir(exist_ok=True)
    PENDING.write_text(json.dumps({"created": time.time(), "plans": [asdict(p) for p in plans]}, indent=2))
    print(text)
    journal({"event": "brief", "session": args.session, "proposals": len(plans)})


def risk_recheck(p: OrderPlan, b, rcfg) -> str | None:
    """Positions and equity can change between the brief and approval — re-check the hard limits."""
    pos = b.positions()
    if len(pos) >= rcfg["max_open_positions"]:
        return f"already {len(pos)} open positions (max {rcfg['max_open_positions']})"
    if any(x.get("symbol") == p.symbol for x in pos):
        return "already in this market"
    eq = b.equity()
    start = day_start_equity(eq)
    if start and (start - eq) / start * 100 >= rcfg["daily_loss_limit_pct"]:
        return "daily loss limit hit — no new trades today"
    return None


def cmd_execute(cfg, args):
    if not PENDING.exists():
        sys.exit("No pending trades. Run `python main.py brief` first.")
    data = json.loads(PENDING.read_text())
    age_min = (time.time() - data["created"]) / 60
    if age_min > 30:
        sys.exit(f"Pending trades are {age_min:.0f} min old — stale. Run a fresh brief.")
    b = get_broker(cfg)
    live = cfg["mode"] == "live"
    for raw in data["plans"]:
        p = OrderPlan(**raw)
        px = b.price(p.symbol)
        drift = abs(px - p.entry) / p.entry
        print(f"\n{p.side.upper()} {p.symbol}  ${p.size_usd:,.0f} @ {p.leverage}x  "
              f"entry~{p.entry:.6g} now {px:.6g} (drift {drift*100:.2f}%)  SL {p.sl:.6g}  TP {p.tp:.6g}  "
              f"risk ${p.risk_usd:,.2f}")
        if drift > MAX_DRIFT:
            print("  ✗ skipped: price moved too far since the brief"); continue
        if (p.side == "buy" and px <= p.sl) or (p.side == "sell" and px >= p.sl):
            print("  ✗ skipped: price already through the stop"); continue
        blocked = risk_recheck(p, b, cfg["risk"])
        if blocked:
            print(f"  ✗ skipped: {blocked}"); continue
        prompt = f"  Type {p.symbol} to place this {'LIVE' if live else 'paper'} order (anything else skips): "
        if input(prompt).strip() != p.symbol:
            print("  skipped"); journal({"event": "skip", **raw}); continue
        res = b.place(p.symbol, p.side, p.size_usd, p.leverage, p.sl, p.tp)
        print(f"  ✓ {res}")
        journal({"event": "order", "mode": cfg["mode"], **raw, "result": res})
    PENDING.unlink()


def cmd_positions(cfg, args):
    b = get_broker(cfg)
    print(f"Equity: ${b.equity():,.2f}")
    for p in b.positions():
        print(p)


def cmd_close(cfg, args):
    b = get_broker(cfg)
    if input(f"Close {args.symbol}? type yes: ") == "yes":
        print(b.close(args.symbol)); journal({"event": "close", "symbol": args.symbol})


def cmd_kill(cfg, args):
    b = get_broker(cfg)
    if input("Cancel ALL orders and close ALL positions? type KILL: ") != "KILL":
        return
    b.cancel_all()
    for p in b.positions():
        b.close(p["symbol"])
    journal({"event": "kill"}); print("Flat.")


def cmd_markets(cfg, args):
    b = get_broker(cfg)
    for m in b.markets():
        print(m if isinstance(m, (str, dict)) else vars(m))


def cmd_backtest(cfg, args):
    b = get_broker(cfg)
    df = b.candles(args.symbol, args.interval, args.limit)
    rc = cfg["risk"]
    r = backtest(df, {**cfg["strategy"]}, rc["account_risk_pct"],
                 max_notional_x=rc["max_position_pct"] / 100 * rc["max_leverage"])
    print(f"{args.symbol} {args.interval} · {len(df)} bars · {df.time.iloc[0]:%d %b} → {df.time.iloc[-1]:%d %b}")
    for k in ("trades", "win_rate", "return_pct", "max_drawdown_pct", "profit_factor", "final_equity"):
        print(f"  {k:18} {r[k]}")
    out = ROOT / "data" / f"backtest_{args.symbol}_{args.interval}.csv"
    r["trade_log"].to_csv(out, index=False); print(f"  trades → {out}")


def cmd_watch(cfg, args):
    b = get_broker(cfg)
    seen: dict[str, str] = {}
    log = ROOT / "data" / "alerts.log"
    print(f"Watching every {args.every} min. Ctrl+C to stop.")
    while True:
        if isinstance(b, PaperBroker):
            for sym, pnl in b.check_stops():
                msg = f"PAPER exit {sym} pnl ${pnl}"; print(msg); journal({"event": "paper_exit", "symbol": sym, "pnl": pnl})
        for syms in cfg["watchlist"].values():
            for s in syms:
                try:
                    sig = evaluate(s, b.candles(s, cfg["strategy"]["timeframe"], cfg["strategy"]["candles"]), cfg["strategy"])
                except Exception:
                    continue
                if sig.actionable and seen.get(s) != sig.side:
                    plan, why = size_trade(sig, b.equity(), b.positions(), cfg["risk"])
                    msg = (f"{datetime.now():%H:%M} ALERT {sig.side.upper()} {s} @ {sig.price:.6g} "
                           f"score {sig.score} · {', '.join(sig.reasons)} · {why}")
                    print(msg)
                    with log.open("a") as f: f.write(msg + "\n")
                seen[s] = sig.side
        time.sleep(args.every * 60)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("markets"); sp.add_parser("execute"); sp.add_parser("positions"); sp.add_parser("kill")
    p = sp.add_parser("brief"); p.add_argument("--session", default="adhoc")
    p = sp.add_parser("close"); p.add_argument("symbol")
    p = sp.add_parser("backtest"); p.add_argument("symbol"); p.add_argument("--interval", default="15m"); p.add_argument("--limit", type=int, default=1000)
    p = sp.add_parser("watch"); p.add_argument("--every", type=int, default=5)
    args = ap.parse_args()
    load_dotenv(ROOT / ".env")
    cfg = load_cfg()
    globals()[f"cmd_{args.cmd}"](cfg, args)


if __name__ == "__main__":
    main()
