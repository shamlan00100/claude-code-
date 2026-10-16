"""Offline tests — synthetic candles, no API keys or network."""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from agent import broker as broker_mod, risk as risk_mod  # noqa: E402
from agent.backtest import backtest  # noqa: E402
from agent.strategy import Signal, evaluate  # noqa: E402

CFG = yaml.safe_load((ROOT / "config.yaml").read_text())


def candles(n=300, drift=0.0005, seed=1):
    rng = np.random.default_rng(seed)
    close = 100 * np.exp(np.cumsum(drift + rng.normal(0, 0.003, n)))
    open_ = np.r_[close[0], close[:-1]]
    hi = np.maximum(open_, close) * (1 + rng.uniform(0, 0.002, n))
    lo = np.minimum(open_, close) * (1 - rng.uniform(0, 0.002, n))
    t = pd.date_range("2026-10-01", periods=n, freq="15min", tz="UTC")
    return pd.DataFrame({"time": t, "open": open_, "high": hi, "low": lo, "close": close,
                         "volume": rng.uniform(100, 200, n)})


@pytest.fixture(autouse=True)
def tmp_state(tmp_path, monkeypatch):
    monkeypatch.setattr(risk_mod, "DAY_FILE", tmp_path / "day.json")
    monkeypatch.setattr(broker_mod.PaperBroker, "STATE", tmp_path / "paper.json")


def sig(price=100.0, stop=99.0, side="buy"):
    tgt = price + 2 * (price - stop)
    return Signal("BTC-PERP", side, 4, price, stop, tgt, 0.5, ["test"])


def test_risk_loss_at_stop_equals_risk_pct():
    plan, why = risk_mod.size_trade(sig(stop=99.0), 10_000, [], CFG["risk"])
    assert why == "ok"
    assert plan.risk_usd == pytest.approx(50.0)  # 0.5% of 10k
    assert plan.size_usd == pytest.approx(5_000)  # 50 / 1% stop


def test_risk_margin_stays_within_max_position_pct():
    r = CFG["risk"]
    plan, _ = risk_mod.size_trade(sig(stop=99.9), 10_000, [], r)  # tight stop → big notional, capped
    assert plan.size_usd <= 10_000 * r["max_position_pct"] / 100 * r["max_leverage"] + 1e-6
    assert plan.leverage <= r["max_leverage"]
    assert plan.size_usd / plan.leverage <= 10_000 * r["max_position_pct"] / 100 + 1e-6


def test_risk_blocks_limits():
    r = CFG["risk"]
    full = [{"symbol": f"X{i}"} for i in range(r["max_open_positions"])]
    assert risk_mod.size_trade(sig(), 10_000, full, r)[0] is None
    assert risk_mod.size_trade(sig(), 10_000, [{"symbol": "BTC-PERP"}], r)[0] is None
    risk_mod.day_start_equity(10_000)
    plan, why = risk_mod.size_trade(sig(), 9_700, [], r)  # -3% today
    assert plan is None and "daily loss" in why


def test_evaluate_produces_consistent_stops():
    s = evaluate("BTC-PERP", candles(drift=0.002), CFG["strategy"])
    assert s.side in ("buy", "sell", "none")
    if s.side == "buy":
        assert s.stop < s.price < s.target
    if s.side == "sell":
        assert s.target < s.price < s.stop


def test_backtest_runs_and_respects_cap():
    r = backtest(candles(1000, drift=0.0), CFG["strategy"], 0.5, max_notional_x=0.75)
    assert r["trades"] > 0
    assert r["final_equity"] > 0
    assert -100 < r["max_drawdown_pct"] <= 0


class FakeSrc:
    px = 100.0

    def price(self, symbol):
        return self.px


def test_paper_broker_round_trip():
    src = FakeSrc()
    b = broker_mod.PaperBroker(src)
    b.place("BTC-PERP", "buy", 1_000, 1, sl=98, tp=104)
    src.px = 104.0
    assert b.check_stops() == [("BTC-PERP", 40.0)]
    assert b.equity() == pytest.approx(10_040)
    assert broker_mod.PaperBroker(src).cash == pytest.approx(10_040)  # persisted


def test_paper_broker_without_data_source_errors_clearly():
    with pytest.raises(RuntimeError, match="no market data"):
        broker_mod.PaperBroker(None).price("BTC-PERP")


def test_analyst_disabled_returns_none():
    from agent.analyst import review_brief
    assert review_brief("# brief", [], {"analyst": {"enabled": False}}) is None
