# 正式 CFA-Level1 首 Activity 真实生成独立审阅

日期：2026-10-09（Asia/Shanghai）。审阅者：cfa_integration_audit。

**首 Activity 内容及来源门：Yes。** 本门只审正式接入新 runtime 中 v2 的 slot0；不宣称五个活动全部内容已生成或通过语义验收。浏览器实际可读/操作证据另行审阅。

## 身份与调用来源

课程 `cfa--level-1`；大纲 `syl-00b188c8058340e3`；版本 `v2`；run `run-afce7e7ad2ee4728`；计划 `plan-2a8879bc9f824eb0`；首快照 `act-snap-f2453ed4f4464aa5`。

正式服务使用独立持久 runtime `D:/proj/learning_stack/.learning-studio/cfa-adaptive`，导入来源哈希 `ce1261f16e185a2838e25e90916c2568d87a114e654303d2a9eb4a0d2afbd667`。完整十版由旧元数据导入，只有 v1 来源完成事实被承接。已读取原资料保护证据 `legacy-source-verification.json`：九个文件核对，改变数 0。

既有 startupRecovery 按 earliestIdentity 选择 v2 并启动预分配，非目录 GET 导致外呼。计划 job `adapt-job-c681dd2beb8140db` 与活动 job `adapt-job-7b78ea18965144cb` 均 succeeded、attemptNo 1。

本次实际模型响应三个：PLAN 3719 字节、草稿 9334 字节、最终编辑 9322 字节；均完整留存。没有用质量对照旧样本替换正文。冻结计划包含 PV/FV→复利→收益率→描述统计→概率综合五个活动，保留完整 Quant 主题范围，未把两步当全版。

## 原文和发布一致性

独立只读实际诊断原文、阶段元数据、私有输入、发布 content/questions/manifest。草稿原文 SHA-256 `5ec559922772a4a0022f010af9b4701953566d863849860e652c714977540f08`；最终原文 SHA-256 `354ead83b654721304a48ad23dec880383ef1a9b9f46da2d7400ba5069caba44`，均与阶段记录一致，truncated 为 false。

草稿/最终的 phase、jobId、attemptNo、inputHash、requestHash 保持独立绑定。最终 activity、两道 questions 的所有字段、coveredGoals、teachingSummary 与发布结果一致；questions 仅经既有 schema 调整顶层属性顺序，字段值未变。发布 content/questions 实际文件哈希均匹配 manifest。结构校验 passed；自动 semantic 状态仍为 not-run，本文件是独立人工式语义审阅，不改该状态。

## 教学内容核验

情境选择→时间价值直觉→PV/FV 定义→双向公式→参数及元/利率/期数→完整代入→经济含义→参数实验→小结链完整。

- 正向 `1000 × (1 + 0.05) = 1050`；逆向 `1050 / 1.05 = 1000`，利息差额 50 元准确。
- 固定 PV 1000 元、N 一年，利率从 5% 改 10%，FV 从 1050 变 1100，增加 50 元，方向及固定条件准确。
- 独立题用未来 1200 元、8% 一期利率，PV `1200 / 1.08 ≈ 1111.11`，答案唯一；错误选项 1104 是错误直接扣 8%，1296 是错误向前乘，1120 也不正确。题目参数与正文不同，正文及另一题没有该题数值答案。
- 概念题正确原因是正利率下今天资金可以投资生息；另外三个选项的绝对大于、忽略折现率、零利率不等价均不正确。正利率和同风险/可兑现性比较条件已出现；零利率题反馈明确在不考虑通胀的理论模型内比较。
- 实际前证据为空，本活动未臆造先前错误或声称用户已经掌握。正确/错误反馈与题目计算和原因对应；反馈处于提交后机制，未放入教学正文泄露数值答案。

数字检查点是选择题，可验证迁移选择，不能据此证明独立推导或长期掌握。`N` 单位表的“期/年”在本例一年一计息的情境下可理解，但将来多计息频率仍需明确区分。无本 Activity 阻断问题；后续复利及其他活动应继续按实际生成内容审阅，不继承此前两步样本的达标结论。

## 正式入口及实际页面门

**接入、首 Activity 内容及页面总门：Yes。** 最终 reader 为 `c74f2fa45983eb50848bee3c36c0f3603e217fbd`，生成来源为 `5b076564`。后续修改仅目录显示及启动说明，不改此次生成正文或提示词。独立审阅者实际查看 overview-desktop.png、v2-desktop.png、v2-mobile.png、v2-mobile-checkpoint.png、legacy-html-mobile.png，并读取目录/总览/活动/旧 HTML 实际 DOM 证据。

- 4450 正式目录显示一张 CFA Level I 原标题卡，课程 URL 为 `/learn/courses/cfa--level-1`，没有空 AI 课程分组；卡进入十版总览。
- 总览 v1 已完成、无新 AI 快照误链；v2 已生成可进入；v3 至 v10 顺序锁定。原 HTML 学习/总结/进度入口保留。
- 实际 v2 页面显示五活动路线、当前真实 slot0 及进度 0/5。桌面教学/检查点分栏；390 宽度窄屏布局可读，检查点单选及提交按钮可操作。root DOM 量测 client/scroll 为 375/375、MathML 两个、八个 radio；未预选正确项，未展示提交后反馈。
- 原 v2 HTML 实际沙箱 iframe 加载成功，移动截图及 DOM 均能读取其原 Step 内容；页面脚本禁用，旧状态不写新学习记录。
- 真实调用账为 PLAN、draft、final 三次，三条完整响应，零超时；重启同 runtime 新增调用为零，仍为两 jobs/三原文。没有为了验收替用户提交作答或模拟错误，本次未检验下一 Activity 的真实自适应生成。

首活动标题尾部的内部 slot0 和旧资料区原型脚注属于既有文案小项，不影响课程身份、版本总览、真实生成链或页面使用，不作为本接入阻断。正式可学习入口为 `http://127.0.0.1:4450/learn/courses/cfa--level-1`；本总门确认接入可验收及真实首活动可学，不声称未来四个活动已经逐一生成验收。
