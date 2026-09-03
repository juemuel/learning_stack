# V1 教学记录：期货合约基础

**日期**: 2026-05-12
**版本**: V1 / 9
**代码量**: ~50 行

---

## 引入故事

1995 年 2 月，一个 28 岁的交易员 Nick Leeson 在新加坡的监狱里等待审判。他用 7 年时间，通过日经 225 期货合约，把巴林银行——一家有 233 年历史的英国最古老商业银行——亏掉了 13 亿美元。

核心手法出奇的简单：他在新加坡（SIMEX）和大阪（OSE）之间做日经期货的跨市套利。这本该是低风险策略——买便宜的、卖贵的，等价格收敛。但他把套利账户的亏损藏在一个叫"88888"的错误账户中，同时不断追加单向赌方向的头寸。

1995 年 1 月 17 日，阪神大地震。日经暴跌。88888 账户的亏损从 2 亿英镑在一周内膨胀到 8 亿英镑。2 月 23 日，Leeson 登上了飞往吉隆坡的航班，给老板留下一张纸条："I'm sorry."

> 巴林银行倒闭的根源不是地震，不是期货本身，而是一个连合约保证金和交割机制都没搞清楚的人，被放在了一个可以随意下注的位置上。

这就是为什么 v1 不讲策略，只讲一个最基本的问题：**你买的期货到底是什么？**

---

## 核心概念

### 期货 vs 现货

```
你买 1 股 AAPL 股票：
  → 立刻拥有 1/16,000,000,000 的苹果公司所有权
  → 可以一直持有，只要苹果不破产
  → 价值跟随股价波动

你买 1 手 AAPL 期货：
  → 你承诺在某个未来日期，以约定价格买入/卖出 AAPL 股票
  → 你并不拥有苹果公司的一分钱所有权
  → 你需要存入保证金（约合约价值的 3%~12%）
  → 每天收盘后，盈亏会以现金结算（逐日盯市）
  → 到期日你必须平仓或参与实物/现金交割
```

期货本质上是一份**标准化的远期合约**：

| 属性 | 远期合约 (Forward) | 期货合约 (Futures) |
|------|-------------------|-------------------|
| 交易场所 | 场外（OTC），私下签 | 交易所，公开竞价 |
| 标准化 | 每份合约条款可以不同 | 合约规格固定（乘数、到期日、交割方式） |
| 对手方风险 | 存在（对方可能违约） | 交易所清算机构担保 |
| 保证金 | 通常无 | 初始保证金 + 维持保证金 |
| 结算 | 到期一次性 | 每日逐日盯市 |
| 流动性 | 低，难以转手 | 高，随时平仓 |

### 合约规格

以下是一个典型的期货合约规格（以 CME E-mini S&P 500 为例）：

| 参数 | 值 | 含义 |
|------|-----|------|
| 合约代码 | ES | 交易所标识 |
| 标的资产 | S&P 500 指数 | 你不能直接买指数，所以用期货来复制 |
| 合约乘数 | $50 × 指数点数 | 如果指数是 4,000 点，合约名义价值 = $200,000 |
| 最小变动价位 | 0.25 点 = $12.50 | 报价的最小步长 |
| 初始保证金 | ~$12,000 | 开 1 手需要的最低资金 |
| 维持保证金 | ~$10,000 | 账户权益低于此值 → 追加保证金通知（margin call） |
| 到期月 | 3/6/9/12 月的第三个周五 | 到期日必须平仓或展期 |
| 交割方式 | 现金结算 | 到期按最终结算价现金交割，不涉及实物股票 |
| 交易时间 | 周日 17:00 – 周五 16:15 CT | 几乎是 24 小时交易 |

关键公式：

```
合约名义价值 = 合约价格 × 合约乘数
实际杠杆 ≈ 名义价值 / 保证金

例如：
  ES = 4,000 点, 乘数 = $50
  名义价值 = 4,000 × $50 = $200,000
  保证金 = $12,000
  杠杆 ≈ 200,000 / 12,000 ≈ 16.7 倍
```

### 中国期货 vs 国际期货

| 属性 | 中国期货（如 IF） | 国际期货（如 ES） |
|------|------------------|-------------------|
| 交易所 | 中金所/大商所/郑商所/上期所 | CME/CBOT/ICE/Eurex |
| 合约乘数 | IF: ¥300 × 指数点 | ES: $50 × 指数点 |
| 涨跌停板 | 有（±10% 多数品种） | 有熔断机制，无涨跌停 |
| 杠杆 | 约 8-10 倍 | 约 15-20 倍 |
| 数据来源 | tushare/akshare/rqalpha | yfinance/Interactive Brokers |
| 交割方式 | 多数实物交割（商品期货） | 多数现金结算（金融期货） |

### CFTC 持仓报告 (COT Report)

美国商品期货交易委员会 (CFTC) 每周五发布持仓报告，把市场参与者分为三类：

| 类型 | 谁 | 怎么看 |
|------|-----|--------|
| Producer/Merchant (商业头寸) | 套保者：矿商、粮商、航空公司 | 通常与价格方向相反（卖期货锁定卖价） |
| Swap Dealer (互换交易商) | 大银行的互换部门 | 类似套保者，但金融属性更强 |
| Managed Money (资产管理) | 对冲基金、CTA | 通常跟随趋势 |
| Other Reportables | 其他大账户 | 需要自己判断 |
| Non-Reportable | 小账户 | 方向通常与价格一致（散户追涨杀跌） |

核心指标：

```
COT 指标 = Managed Money 净多单 / 总持仓

极端值含义：
  极高（>30%）→ 投机过度看多，可能拥挤交易
  极低（< -10%）→ 投机过度看空，可能空头回补
```

这个数据在 v4（动量与 carry）中会实际用到。现在你只需要知道它存在。

---

## 环境准备

```bash
pip install yfinance pandas matplotlib
```

v1 阶段用 yfinance 获取期货数据即可。后续版本可能需要 Interactive Brokers API 或专业数据源。

---

## 教学互动

### Step 1：获取期货数据

```python
import yfinance as yf
import pandas as pd
import matplotlib.pyplot as plt

# 下载黄金期货连续合约数据
# GC=F: Gold Futures Continuous Contract
# 连续合约 = 把不同到期月的合约拼接成一条连续价格序列
gold = yf.download("GC=F", period="5y")
print(gold.head())
print(f"\n数据形状: {gold.shape}")
```

### Step 2：获取现货对比

```python
# 下载黄金 ETF 作为现货价格代理
# GLD: SPDR Gold Trust, 最大的黄金 ETF
gld = yf.download("GLD", period="5y")

# 对比期货 vs 现货
fig, ax = plt.subplots(figsize=(14, 7))

# 归一化
gold_norm = gold['Close'] / gold['Close'].iloc[0]
gld_norm = gld['Close'] / gld['Close'].iloc[0]

ax.plot(gold.index, gold_norm, label='Gold Futures (GC=F)', linewidth=1)
ax.plot(gld.index, gld_norm, label='Gold ETF Spot (GLD)', linewidth=1)
ax.legend()
ax.set_title('黄金期货 vs 现货 ETF（归一化对比）')
ax.set_ylabel('Growth of $1')
ax.grid(True, alpha=0.3)
plt.show()
```

### Step 3：计算基差

```python
# 基差 = 现货 - 期货
# 需要对齐日期
basis = pd.DataFrame({
    'futures': gold['Close'],
    'spot': gld['Close']
}).dropna()

basis['basis'] = basis['spot'] - basis['futures']
basis['basis_pct'] = basis['basis'] / basis['spot'] * 100  # 基差占现货的百分比

fig, ax = plt.subplots(figsize=(14, 5))
ax.plot(basis.index, basis['basis_pct'], linewidth=0.8, color='#e67e22')
ax.axhline(y=0, color='gray', linestyle='--', linewidth=0.5)
ax.set_title('黄金基差（现货 - 期货）占现货价格的百分比')
ax.set_ylabel('Basis (%)')
ax.grid(True, alpha=0.3)
plt.show()
```

### Step 4：探索更多期货品种

```python
# 各类期货的 Yahoo Finance 代码
futures_tickers = {
    "GC=F": "黄金",
    "CL=F": "原油 (WTI)",
    "NG=F": "天然气",
    "ZC=F": "玉米",
    "ZS=F": "大豆",
    "ES=F": "S&P 500 E-mini",
    "NQ=F": "Nasdaq E-mini",
    "ZB=F": "30年美国国债",
    "6E=F": "欧元/美元",
}

# 下载并对比
prices = {}
for ticker, name in futures_tickers.items():
    try:
        df = yf.download(ticker, period="2y")
        if not df.empty:
            prices[name] = df['Close']
    except Exception as e:
        print(f"{ticker} ({name}) 下载失败: {e}")

# 合并到一张表
df_futures = pd.DataFrame(prices)
print(df_futures.tail())
```

### Step 5：感受杠杆的威力

```python
# 模拟 1 手黄金期货的盈亏
# GC 合约乘数：100 盎司
# 保证金约 $10,000

contract_multiplier = 100  # 盎司/手
margin_per_contract = 10000  # 美元

# 用过去 3 个月的数据模拟
gold_recent = gold.tail(63)  # 约 3 个月交易日
gold_recent['price_change'] = gold_recent['Close'].diff()
gold_recent['pnl_per_contract'] = gold_recent['price_change'] * contract_multiplier
gold_recent['cumulative_pnl'] = gold_recent['pnl_per_contract'].cumsum()
gold_recent['return_on_margin'] = gold_recent['cumulative_pnl'] / margin_per_contract * 100

fig, axes = plt.subplots(2, 1, figsize=(14, 8))

axes[0].plot(gold_recent.index, gold_recent['Close'], linewidth=0.8)
axes[0].set_ylabel('Gold Price ($/oz)')
axes[0].set_title('黄金期货 — 过去 3 个月模拟')
axes[0].grid(True, alpha=0.3)

axes[1].fill_between(
    gold_recent.index, 0, gold_recent['return_on_margin'],
    where=gold_recent['return_on_margin'] >= 0,
    color='green', alpha=0.3, label='盈利'
)
axes[1].fill_between(
    gold_recent.index, 0, gold_recent['return_on_margin'],
    where=gold_recent['return_on_margin'] < 0,
    color='red', alpha=0.3, label='亏损'
)
axes[1].set_ylabel('Return on Margin (%)')
axes[1].set_xlabel('Date')
axes[1].legend()
axes[1].grid(True, alpha=0.3)

plt.tight_layout()
plt.show()

# 看一下极端情况
max_daily_pnl = gold_recent['return_on_margin'].abs().max()
print(f"最大单日保证金收益率波动: {max_daily_pnl:.2f}%")
print(f"这意味着 $10,000 保证金在一天内的盈亏幅度可能达到 ${max_daily_pnl * 100:.0f}")
```

---

## 实验记录

| 实验 | 结果 |
|------|------|
| 下载 GC=F 黄金期货 5 年数据 | 观察连续合约的价格特征 |
| 对比期货 vs 现货 ETF | 两者走势高度相关但不完全一致（基差） |
| 计算基差 | 看基差的波动范围和方向 |
| 下载多种期货 | 感受不同品种的价格量级差异（黄金 ~2000，玉米 ~600，ES ~4000） |
| 模拟保证金收益率 | 理解杠杆的放大效应——小价格变化 × 大合约乘数 / 小保证金 = 大收益率波动 |

---

## 常见陷阱

| 陷阱 | 原因 | 解决 |
|------|------|------|
| 混淆连续合约和具体月份合约 | yfinance 的 `GC=F` 是连续合约，不是真实可交易的 | 实盘交易需要知道具体月份合约代码 |
| 忽略合约到期日 | 期货会到期，不像股票可以永久持有 | 需要在到期前平仓或展期（v3 详解） |
| 忽略保证金要求 | 回测时用了名义价值计算收益率，但实盘只需要保证金 | 计算收益率时明确是"保证金收益率"还是"名义收益率" |
| yfinance 期货数据质量 | Yahoo 的期货数据不如股票可靠，可能有缺口 | 作为学习够用，实盘用专业数据源 |
| 中国期货数据源缺失 | yfinance 不支持中国商品期货 | 用 akshare 或 tushare pro |

---

## 阶段检查点

- [ ] 能说出期货和现货的 3 个本质区别
- [ ] 能解释远期合约和期货合约的区别
- [ ] 能看懂合约规格表里的每个字段
- [ ] 成功下载至少 3 个不同品种的期货价格数据
- [ ] 能计算基差（现货 - 期货）
- [ ] 能用合约乘数计算名义价值和杠杆倍数
- [ ] 知道 CFTC 持仓报告的三类参与者是谁

全部勾选后即可进入 V2。

---

## 版本档案

| 属性 | 值 |
|------|-----|
| 版本号 | V1 |
| 名称 | 期货合约基础 |
| 代码行数 | ~50 |
| 状态 | ⏳ 待开始 |
| 日期 | 2026-05-12 |
| 下一版本 | V2：期限结构 |
