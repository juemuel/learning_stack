# Backlog —— 已裁决待排期事项

裁决记录；条目进入实施前仍需按惯例走设计包（含 spec 符合性检查）与审批。本文件只登记"已裁决、未排期/待规划"的内容，不改变任何进行中切片的范围。

---

## B-1 大纲生成的领域 Grounding（2026-09-05 裁决）

> **状态（2026-09-15 MVP 收口）：已完成并关闭。** 第二层已由 [Generic Learning Design Contract](specs/2026-09-14-generic-learning-design-contract-design.md) 实现收编（提交 85e6dc41…b69d0286：契约生成/大纲驱动/Version 消费/确定性质量门/旧数据归一化/文档对齐）；第一层本就由既有机制覆盖；第三层（联网检索）维持驳回。本条目不再排期，后续引用请指向上述规范。

**背景**：外部评审指出 CFA Level II 大纲生成偏 Level I、教学负载模板错配（maxNewVocabulary=2），提议引入"领域知识包 + 联网检索 + 来源质量分档 + Coverage Gate"。经裁决拆为三层，只有第一层被现有机制覆盖，其余待独立规划。

**与既有机制的关系（裁决依据）**：

- 覆盖检查已存在：`teachingNorms.requiredContentSections`（用户审阅大纲时可见）+ 质量门检查 4（SB-3，关键词覆盖 + 负载上限）+ 生成失败的有限重试（≤2 次）——即提案中 "Coverage Gate + 自动修订" 的等价物。
- 重点缺失的 spec 内修复路径：微调反馈（fine-tune = 完整现行大纲 + 反馈整份再生）；大纲是唯一人工审核对象（spec §6#2）。

### 第一层：已被现有机制覆盖（无需开发）

- 覆盖检查 / 自动修订 —— SB-3 质量门 + 有限重试。
- 教学负载错配 —— teachingNorms 随大纲草稿呈现，用户可改；后续可做"考试类课程负载默认值"的提示词小改进（属 prompt 级，随相关切片顺带）。

### 第二层（2026-09-14 更新：由 Generic Learning Design Contract 实现并收编）

- **用户补充资料注入**：已随 [2026-09-14-generic-learning-design-contract-design.md](specs/2026-09-14-generic-learning-design-contract-design.md) 实施——大纲生成请求接受有界参考资料（至多 4 条、每条 4,000 字符、prompt 资料总量 12,000 字符、显式分隔标记），经 grounding 边界注入两段 prompt；不引入联网与新外部依赖。
- **课程画像级 teachingNorms 默认模板**：**撤销**（由该规范取代）——课程模式/负载/评估形态改由 AI 推导的 LearningDesignContract 承载，服务不内置任何学科默认模板；旧 perInteractionLoad 仅在读取边界等价归一化为 loadRules。

### 第三层：联网检索层（驳回至本条目；实施前必须重新走 spec 修订 + 设计包 + 审批）

- **理由（为何现在不做）**：违反现行 spec 硬约束（无联网、AI 端点是唯一外呼通道）；新增外部依赖（Search API + key）、新攻击面（网页内容进 prompt = prompt injection 注入课程内容）、新存储语义（来源快照 + 哈希 + 不可变）；S-B 切片中途插入破坏切片纪律。
- **方案修正要求**（未来设计包必须回答）：放弃第一版"全网检索 + 自动来源质量评分"（评分器本身成为新错误源，对考试类课程恰是原始痛点）；考试类课程（有限集合）应走 **restricted 型系统内置来源画像**（CFA/JLPT 等内置推荐来源列表），open 档全网检索最后考虑；来源快照的不可变存储与完整性校验需对齐 §14 存储布局。
- **方法论保留**：先 CFA Level II 单点验证、验证后再抽象 JLPT/命理学通用机制——采纳。

---

## B-2 纯阅读小课程（questions min(0)）（2026-09-22 裁定：延后）

> 排期状态见 [ROADMAP](./ROADMAP.md)（S-F 设计时裁定并入或独立小切片）。

**裁决**：Activity 教学页切片（2026-09-22 design §7/§13.5 评审倾向）不纳入任务 D——
`questionSetSchema.questions` 放宽为 `min(0)` 与 OneShot 零题引导延后执行。

**理由**：与 A/B/C 零依赖、延后无成本；触及生成侧提示词契约为真实 provider 漂移
高发区（2026-09-15 真实验收经验），并入会加重在途切片的验收负担；当前无实际
纯阅读课程需求。

**实施要求**（未来落地时）：schema 放宽 + OneShot 零题引导 + `FakeVersionGenerator`
零题夹具 + 提示词契约测试同步更新。生态兼容性预检结论见 design §7
（零题版本完成后 `reviewOpen=false` 路径已存在；零题 + required 组合被快照自洽
规则天然禁止）。


## 任务 D：`questions: min(0)` 纯阅读小课程（延后自 2026-09-22 activity-teaching-page 设计 §7）

- 设计要点：`questionSetSchema.questions` 放宽为 `min(0)`；OneShot 提示词允许契约声明无评估时输出空 questions（提示词契约测试同步）；`FakeVersionGenerator` 增零题夹具。
- 连带影响已评估：零题快照的版本完成后无复习项（`reviewOpen=false` 路径已存在）；Activity 必须全部 `content-read`（含 required binding 的自洽规则天然禁止零题+required 组合）；质量门 `question-count` 指标已按「未声明不设限」处理。
- 延后理由（设计 §13.5 评审倾向）：A/B/C 已是完整可验收切片；D 触及生成侧提示词契约，是真实 provider 漂移高发区，并入会加重真实验收负担；当前无实际纯阅读课程需求，与 A/B/C 零依赖。
- 建议归宿：S-F 或独立小切片。
