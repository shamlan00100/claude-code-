"""Claude as a second-opinion analyst on each brief.

Claude reads the brief (scan table + proposals), checks today's news / macro calendar with web search,
and writes a short critique: which proposals it would take, skip or resize, and what could go wrong.
It is advisory only — it never sees API keys, never places orders, and cannot change the risk gate.
Skipped silently when ANTHROPIC_API_KEY (or an `ant auth login` profile) is not available.
"""
from __future__ import annotations

from dataclasses import asdict
from datetime import datetime, timedelta, timezone

SYSTEM = """You are a disciplined intraday trading analyst reviewing a rules-based scanner's brief for a \
retail trader in Bahrain (UTC+3) who trades perps on Liquid: crypto, US stock perps, gold/oil and FX.

The scanner already sized every proposal under hard risk limits (fixed % risk per trade, leverage cap, \
max positions, daily loss stop). You cannot change those limits and must not suggest loosening them. \
Your job is judgment the scanner lacks:
- Use web search to check what matters for the listed markets TODAY: scheduled macro events (CPI, FOMC, \
NFP, Fed speakers), earnings for the stock perps, OPEC/inventory data for oil, major crypto news. \
Flag any proposal whose window collides with a high-impact event.
- Sanity-check each proposal: does the stated reason hold up, is it chasing an extended move, is the stop \
inside normal noise, are several proposals the same bet (e.g. long NVDA + QQQ + BTC = one risk-on bet)?
- Give a verdict per proposal: TAKE, TAKE SMALLER, WAIT (with a trigger), or SKIP, plus one line why.
- Mention any watchlist market without a proposal only if there is a genuinely notable event for it.

Be concise and concrete. Use Markdown with short bullets, no preamble. Cite news sources inline. \
If you are unsure about something, say so rather than guessing. End with one line: \
"Advisory only — you make the call." This is not financial advice."""

BH = timezone(timedelta(hours=3))


def review_brief(brief_md: str, plans: list, cfg: dict) -> str | None:
    acfg = cfg.get("analyst") or {}
    if not acfg.get("enabled", False):
        return None
    try:
        import anthropic
    except ImportError:
        return "_Claude analyst skipped: `pip install anthropic`._"

    try:
        client = anthropic.Anthropic()
    except Exception as e:  # noqa: BLE001 — no credentials configured
        return f"_Claude analyst skipped: {e}_"

    tools = []
    if acfg.get("web_search", True):
        tools.append({"type": "web_search_20260209", "name": "web_search", "max_uses": acfg.get("max_searches", 6)})

    now = datetime.now(BH)
    user = (f"Now: {now:%A %d %B %Y %H:%M} Bahrain time.\n\n"
            f"Proposals as structured data:\n{[asdict(p) for p in plans]}\n\n"
            f"Full brief:\n\n{brief_md}")
    messages = [{"role": "user", "content": user}]

    try:
        for _ in range(4):  # server-side web search may pause a long turn; resume it
            with client.beta.messages.stream(
                model=acfg.get("model", "claude-opus-5-5"),
                max_tokens=16000,
                system=SYSTEM,
                output_config={"effort": acfg.get("effort", "high")},
                tools=tools,
                messages=messages,
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            ) as stream:
                resp = stream.get_final_message()
            if resp.stop_reason != "pause_turn":
                break
            messages.append({"role": "assistant", "content": resp.content})
    except anthropic.AuthenticationError:
        return "_Claude analyst skipped: invalid Anthropic API key._"
    except anthropic.RateLimitError:
        return "_Claude analyst skipped: rate limited — try again in a minute._"
    except anthropic.APIStatusError as e:
        return f"_Claude analyst error ({e.status_code}): {e.message}_"
    except anthropic.APIConnectionError:
        return "_Claude analyst skipped: network error._"
    except TypeError as e:  # raised by the SDK when no credentials are configured
        if "authentication" not in str(e):
            raise
        return "_Claude analyst skipped: set ANTHROPIC_API_KEY in .env to enable it._"

    if resp.stop_reason == "refusal":
        return "_Claude analyst declined to review this brief._"
    text = "".join(b.text for b in resp.content if b.type == "text").strip()
    return text or None
