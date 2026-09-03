# V1 教学记录：价格数据获取

**日期**: 2026-05-12
**版本**: V1 / 9
**代码量**: ~30 行

---

## 引入故事

2006 年，一个叫 David 的量化研究员在回测一个动量策略时发现夏普比率高达 2.8。他兴奋地提交给基金经理，却在两周后被一位老 trader 指出致命问题：他使用的是 Yahoo Finance 下载的"调整后收盘价"，而 Yahoo 的复权算法在 2006 年有个 bug——分拆调整在部分股票上重复计算了一次。这意味着他的回测收益里有一部分是"数据 artifact"。

David 后来去了 Citadel，这个故事成了他们 onboarding 的第一课。

> **量化第一定律**：Garbage in, garbage out。策略再好，数据错了，一切归零。

所以 v1 的目标不是写策略，甚至不是算收益——只是搞清楚你手里那行价格数据到底是什么。

---

## 核心概念

### OHLCV 数据结构

每一行价格数据通常包含 6 个字段：

```
                              最高价 (High)
                              ─┬─
                开盘价 (Open)   │
                    ─┬─        │
                      │    ┌───┴───┐
                      │    │       │
                      │    │  K线  │
                      │    │  实体  │
                      │    │       │
                      │    └───┬───┘
                      │        │
                      │    ────┴────  收盘价 (Close)
                      │
                    ──┴──
                最低价 (Low)
```

| 字段 | 含义 | 注意 |
|------|------|------|
| Open | 该周期第一笔成交价 | 集合竞价可能不连续 |
| High | 该周期最高成交价 | 极端值可能是数据错误 |
| Low | 该周期最低成交价 | 同上 |
| Close | 该周期最后一笔成交价 | 最常用于计算收益 |
| Volume | 该周期成交量（股） | 拆股后需要同步调整 |
| Adj Close | 复权收盘价 | **这个最重要，也最容易出错** |

### 为什么需要"复权"？

```
假设 2020-01-01 你买入 1 股 AAPL，价格 $75。
2020-08-28 AAPL 1 拆 4：你的 1 股变成 4 股，每股价格 $125 → $31.25。

如果不做复权调整，你在回测里看到的价格序列是这样的：
  2020-08-27: $500  ← 拆股前
  2020-08-28: $125  ← 拆股后

直接计算收益率：(125 - 500) / 500 = -75% —— 你会以为一天亏了 75%。
实际上那天 AAPL 涨了 3%。

复权就是把拆股前的价格除以 4（或者把拆股后的价格乘以 4），
让价格序列"看起来像"拆股从来没发生过。
```

复权有两种方向：

| 方式 | 做法 | 适用场景 |
|------|------|---------|
| 前复权 | 把历史价格除以拆股比例 | 回测（保持最新价格不变） |
| 后复权 | 把最新价格乘以拆股比例 | 查看真实历史收益 |

yfinance 的 `Adj Close` 默认是**前复权**。

### 股息复权

除了拆股，分红也会影响价格：

```
股价 $100，分红 $2（除息日）。
除息日当天开盘价理论下跌 $2 → $98。

如果你持有股票，你收到了 $2 现金，总资产还是 $100。
但如果只看价格，你"亏了"2%。

股息复权 = 把分红前的价格乘以 (1 - 分红/前日收盘价)
让价格序列看起来像"分红的钱被立即再投资买入了更多股票"。
```

yfinance 默认同时做拆股和股息复权。但你随时可以用 `history(adjust=False)` 关掉它。

---

## 环境准备

```bash
pip install yfinance pandas matplotlib
```

| 工具 | 说明 |
|------|------|
| yfinance | Yahoo Finance 数据接口，免费、无需 API key |
| pandas | DataFrame 操作 |
| matplotlib | 画图 |

---

## 教学互动

### Step 1：下载第一份数据

```python
import yfinance as yf
import pandas as pd
import matplotlib.pyplot as plt

# 下载 AAPL 过去 5 年的日线数据
aapl = yf.download("AAPL", period="5y")
print(aapl.head())
print(f"\n数据形状: {aapl.shape}")
print(f"列名: {aapl.columns.tolist()}")
```

### Step 2：仔细看你的数据

```python
# 检查数据类型
print(aapl.dtypes)

# 检查有没有缺失值
print(f"\n缺失值:\n{aapl.isnull().sum()}")

# 检查日期是否连续
date_diff = aapl.index.to_series().diff()
print(f"\n日期间隔的分布:\n{date_diff.value_counts().head(10)}")
```

### Step 3：画第一张图

```python
fig, axes = plt.subplots(2, 1, figsize=(14, 8), sharex=True)

# 上图：收盘价
axes[0].plot(aapl.index, aapl['Close'], linewidth=0.8, color='#1a1a2e')
axes[0].set_ylabel('Close Price ($)')
axes[0].set_title('AAPL 过去 5 年收盘价')
axes[0].grid(True, alpha=0.3)

# 下图：成交量
axes[1].bar(aapl.index, aapl['Volume'], width=1, color='#16213e', alpha=0.5)
axes[1].set_ylabel('Volume')
axes[1].set_xlabel('Date')
axes[1].grid(True, alpha=0.3)

plt.tight_layout()
plt.show()
```

### Step 4：对比复权 vs 不复权

```python
# 下载不复权的数据
aapl_raw = yf.download("AAPL", period="5y", auto_adjust=False)

# 找一个拆股日期作为参照
# AAPL 最近一次拆股：2020-08-31 (1:4)
# 查看拆股前后的价格
print(aapl.loc['2020-08-24':'2020-09-04', ['Close']])      # 自动复权后的数据
```

对比一下，你能发现什么？

### Step 5：对比复权收益 vs 不复权收益

```python
# 用调整后的价格计算
aapl['rets_adj'] = aapl['Close'].pct_change()

# 用原始价格计算
aapl_raw_close = aapl_raw['Close']
rets_raw = aapl_raw_close.pct_change()

# 对比
df_compare = pd.DataFrame({
    'rets_adj': aapl['rets_adj'],
    'rets_raw': rets_raw.values
}, index=aapl.index)

# 画出差异最大的几天
diff = (df_compare['rets_adj'] - df_compare['rets_raw']).abs()
print("收益率差异最大的 5 天:")
print(diff.sort_values(ascending=False).head())
```

### Step 6：试试多个标的

```python
# 下载多个股票的数据
tickers = ["AAPL", "MSFT", "GOOGL", "AMZN"]
prices = yf.download(tickers, period="5y")["Close"]

# 归一化到起始日 = 1
prices_norm = prices / prices.iloc[0]

prices_norm.plot(figsize=(14, 7), linewidth=1)
plt.title('过去 5 年累计收益对比')
plt.ylabel('Growth of $1')
plt.grid(True, alpha=0.3)
plt.show()
```

---

## 实验记录

| 实验 | 结果 |
|------|------|
| 下载 AAPL 5 年日线 | 用 `yf.download("AAPL", period="5y")` |
| 检查缺失值 | 用 `.isnull().sum()` 确认数据完整性 |
| 检查日期间隔 | 用 `index.diff().value_counts()` 看是否有周末/假日交易 |
| 画收盘价和成交量 | matplotlib 双面板图 |
| 对比复权 vs 不复权收益 | 找到拆股当天收益率差异最大 |
| 多标的对比 | 归一化到 $1 起点，对比累计收益 |

---

## 常见陷阱

| 陷阱 | 原因 | 解决 |
|------|------|------|
| 周日/周一数据缺失 | 美股周末不休市，是正常的非交易日 | 不是 bug，不要补充 |
| 部分日期有数据、部分没有 | 不同股票上市日不同 | 用 `dropna()` 或只取交集 |
| `Adj Close` 和历史股价对不上 | 复权修改了历史价格 | 正常——对不上才对 |
| yfinance 偶尔请求失败 | Yahoo API 限流 | 等几分钟再试，或用 `yf.download(..., actions=False)` |
| 股息日价格"跳空" | 未经股息复权的价格在除息日会下跌 | 确保 `auto_adjust=True`（默认） |

---

## 阶段检查点

- [ ] 能解释 OHLCV 每个字段的含义
- [ ] 能说出复权价格和原始价格的区别，以及为什么要用复权
- [ ] 能说出前复权和后复权的区别
- [ ] 成功下载至少 3 个股票的价格数据
- [ ] 能画出价格走势图和成交量图
- [ ] 能识别出数据中的缺失值，并判断是数据错误还是正常间隔
- [ ] 知道如何在 yfinance 中切换复权/不复权模式

全部勾选后即可进入 V2。

---

## 版本档案

| 属性 | 值 |
|------|-----|
| 版本号 | V1 |
| 名称 | 价格数据获取 |
| 代码行数 | ~30 |
| 状态 | ⏳ 待开始 |
| 日期 | 2026-05-12 |
| 下一版本 | V2：收益率计算 |
