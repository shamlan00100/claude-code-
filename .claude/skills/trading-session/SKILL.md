---
name: trading-session
description: Run a trading research session. Scan the watchlist, read the brief, review each proposal against today's news and the user's open positions and journal, and give a clear take/skip view. Use when the user asks for a brief, a market scan, "what should I trade", or a session review.
---

# Trading session

1. From `trading-agent/`, run `python main.py brief --session <name>`. Use `midday` or `us_open`
   if the user named one, otherwise `adhoc`. If it fails on missing keys, say which key is missing
   (never print `.env`) and stop.
2. Read `briefs/latest.md`. Also read the last ~50 lines of `data/journal.jsonl` if it exists, to see
   recent orders, skips and paper exits.
3. For each proposal, give one verdict (TAKE / TAKE SMALLER / WAIT for a trigger / SKIP) with one line
   of reasoning. Check:
   - high-impact events today (CPI, FOMC, NFP, earnings, OPEC/EIA): search the web if you can;
   - correlation: several proposals that are really one bet (for example NVDA + QQQ + BTC long);
   - whether the stop sits inside normal noise or the entry is chasing an extended move;
   - the user's recent journal: a losing streak or the same market stopped out earlier today.
   If the brief includes "Claude's analyst view", say where you agree or disagree with it.
4. Close with the exact command to act, `python main.py execute`, and remind the user that
   proposals expire 30 minutes after the brief. Never run `execute` yourself.

Keep the summary short: a table of proposals with your verdicts, then at most 5 bullets of context.
