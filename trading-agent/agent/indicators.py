import numpy as np
import pandas as pd


def ema(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(span=n, adjust=False).mean()


def rsi(s: pd.Series, n: int = 14) -> pd.Series:
    d = s.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    rs = up / dn.replace(0, np.nan)
    return (100 - 100 / (1 + rs)).fillna(50)


def atr(df: pd.DataFrame, n: int = 14) -> pd.Series:
    pc = df["close"].shift()
    tr = pd.concat([df["high"] - df["low"], (df["high"] - pc).abs(), (df["low"] - pc).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1 / n, adjust=False).mean()


def session_vwap(df: pd.DataFrame) -> pd.Series:
    """VWAP reset each UTC day (works for 24/7 crypto and for stock perps)."""
    tp = (df["high"] + df["low"] + df["close"]) / 3
    vol = df["volume"].replace(0, 1)  # some markets report no volume
    day = df["time"].dt.date
    return (tp * vol).groupby(day).cumsum() / vol.groupby(day).cumsum()


def add_all(df: pd.DataFrame, cfg: dict) -> pd.DataFrame:
    df = df.copy()
    df["ema_f"] = ema(df["close"], cfg["ema_fast"])
    df["ema_s"] = ema(df["close"], cfg["ema_slow"])
    df["rsi"] = rsi(df["close"], cfg["rsi_len"])
    df["atr"] = atr(df, cfg["atr_len"])
    df["vwap"] = session_vwap(df)
    df["vol_ma"] = df["volume"].rolling(20).mean()
    return df
