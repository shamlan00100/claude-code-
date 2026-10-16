# Trading Agent — Liquid + Quiver

A Python day-trading research agent. Twice a day it scans your watchlist (crypto, US stock perps,
gold/oil, FX) on Liquid, layers in Quiver alt-data (congress trades, insiders, gov contracts, WSB),
scores setups, sizes them under hard risk limits, and writes a brief. **Nothing is traded until you
type the symbol to approve it.**

## Setup (your laptop or a small VPS)
```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # add Liquid + Quiver keys
python main.py markets        # confirm exact symbol names, then fix config.yaml watchlist
```
Use a **read-only** Liquid key while in paper mode. Create a trade-scope key only when you switch to live.

## Daily flow
```bash
python main.py brief --session midday    # writes briefs/latest.md + pending trades
python main.py execute                   # approve/skip each proposal (expires after 30 min)
python main.py watch --every 5           # optional: alerts + paper stop/target exits
python main.py positions
python main.py kill                      # emergency flat
```

## Claude in the loop
Two ways Claude helps, both advisory only, so you still approve every order yourself:

1. **Analyst view in every brief** (`agent/analyst.py`). Add `ANTHROPIC_API_KEY` to `.env` and Claude
   reviews each brief. It searches today's news and macro calendar (CPI, FOMC, earnings, OPEC), flags
   correlated proposals and events that collide with your trades, and gives TAKE / TAKE SMALLER / WAIT / SKIP
   per proposal. Tune it under `analyst:` in `config.yaml`, or set `enabled: false`.
2. **Claude Code as your copilot.** Open this repo in Claude Code and run `/trading-session`, or just ask
   ("scan now", "backtest SOL on 5m", "why did we skip TSLA?"). The repo's `CLAUDE.md` sets the rules.
   Claude cannot run `execute`, `close` or `kill` (blocked in `.claude/settings.json`) and will not loosen
   risk limits or switch to live mode.

Run the offline tests any time with `python -m pytest -q`.

## Automate the two sessions (Bahrain time)
`crontab -e` (server clock set to Asia/Bahrain), Mon–Fri:
```
0 13 * * 1-5  cd ~/trading-agent && .venv/bin/python main.py brief --session midday  >> data/cron.log 2>&1
0 17 * * 1-5  cd ~/trading-agent && .venv/bin/python main.py brief --session us_open >> data/cron.log 2>&1
```
US cash session = 16:30–23:00 Bahrain until 1 Nov 2026, then 17:30–00:00 after US clocks change.
The 17:00 brief lands ~30 min after the open; move it to 18:00 in November.

## Safety rails (config.yaml → risk)
| Rule | Default |
|---|---|
| Risk per trade (loss at stop) | 0.5% of equity |
| Max leverage | 3x (Liquid allows up to 200x — don't) |
| Max open positions | 3 |
| Daily loss limit → no new trades | 2% |
| Stop loss on every order | required |
| Price drift since brief | >0.4% → order refused |
| Stale proposals | >30 min → refused |

Every brief, order, skip and exit is logged to `data/journal.jsonl`.

## Go-live checklist
1. `python main.py backtest BTC-PERP --limit 1000` (and 3–4 other markets). Profit factor > 1.2 after fees, or don't go live.
2. Run **paper** for at least 2 weeks of sessions; compare the journal to the backtest.
3. Place one tiny live order manually to confirm `size` = USD notional on Liquid.
4. Set `mode: live`. Start with a small funded balance you can afford to lose.

## Strategy (agent/strategy.py)
Score 0–5: EMA9>EMA21 trend · price vs session VWAP · RSI momentum zone · volume > 20-bar avg ·
Quiver tailwind. Needs trend + VWAP agreement and score ≥ 3. Stop = 1.5×ATR, target = 2R.
It's a starting template — expect to tune it per market after backtesting.

Not financial advice. Leveraged day trading loses money for most participants.
