# Autonomous Course Design Progress

计划：[2026-09-21-autonomous-course-design-plan.md](../plans/2026-09-21-autonomous-course-design-plan.md)  
设计：[2026-09-21-autonomous-course-design-design.md](../specs/2026-09-21-autonomous-course-design-design.md)  
状态：`not-started`（Plan 已完成，等待执行方式确认）

| Task | 内容 | 状态 | Commit | 验证 | 风险/备注 |
|---|---|---|---|---|---|
| 1 | CourseSeed、Contract identity、独立 ContractStore | done | feat: persist autonomous course design contracts | `pnpm test`（425 passed）+ `pnpm typecheck` + `pnpm build` | Contract Draft/rev-N 包/current 指针独立持久化；读取边界注入 policy 兼容默认；生成 schema 必填 |
| 2 | AI Contract 推导与确定性 Contract Gate | done | feat: infer course design contracts from minimal seeds | `pnpm test`（443 passed）+ `pnpm typecheck` | 信封 = intent+contract+元数据单次输出；低置信度假设必须同 key 暴露为 needs-confirmation；完成证据≠掌握证据；运行指令黑名单为通用字面特征 |
| 3 | Contract Draft/Approve 与 SyllabusService API | done | feat: add persisted contract approval flow | `pnpm test`（455 passed）+ `pnpm typecheck` + `pnpm build` | 5 个新 API；approve 凭据先行（approve.json）保证同 key 重放收敛；shim 走部分显式注入原则 |
| 4 | SyllabusDraft/Revision 绑定 ApprovedContract | not-started | — | — | 历史 revision 只读兼容 |
| 5 | VersionSnapshot contractRevisionId 溯源 | not-started | — | — | 生成、读取、恢复均校验 identity |
| 6 | 无前置问卷 Web 流程与跨学科验收 | not-started | — | — | Contract 摘要确认暂停点 |
| 7 | 全量回归、文档和最终收口 | not-started | — | — | `pnpm test/typecheck/build` |

## 执行记录

- 2026-09-21：设计规范获批准，附 4 条 Plan 裁定。
- 2026-09-21：完成 Plan，明确 Contract 独立存储、快照绑定和跨学科夹具策略。
- 2026-09-21 Task 1 done（feat: persist autonomous course design contracts）：新增 `contract-store.ts`（draft 原子单文件 + rev-N 不可变包 + current 指针，fail-closed 读取）、`course-intent.ts`（CourseSeed/CourseIntent/Assumption/Evidence/Unresolved 类型、policy 兼容默认值、mode 差异→unresolved）；`LearningDesignContract` 增加 `interactionPolicy`/`masteryPolicy`（生成 schema 必填、teaching-norms 读取边界注入默认）；AI Contract prompt 同步要求两个策略对象（保持 B-1 链路在新 schema 下可用）。既有夹具 5 处补齐策略字段；teaching-norms 测试新增默认注入用例。
- 2026-09-21 Task 2 done（feat: infer course design contracts from minimal seeds）：新增 `contract-generator.ts`（seam + FakeContractGenerator）、`ai-contract-generator.ts`（单次信封推导：intent/contract/assumptions/evidence/unresolved；mode 差异折叠为 informational unresolved）、`contract-quality-gate.ts`（10 项确定性检查：能力动词、progression 证据、策略完整性、完成≠掌握、required/excluded 冲突、低置信度暴露、blocking 阻断、evidence 锚点防幻觉、运行指令污染、与 Learning Design Gate 分工）；`outline-provider.ts` 增加 `createContractGeneratorFromEnv`（fake 显式开关 / 未配置 → null → AI_UNAVAILABLE）。Contract 阶段失败 → outline 阶段 0 次调用已由测试固定。
- 2026-09-21 Task 3 done（feat: add persisted contract approval flow）：SyllabusService 新增 generateContract/getContract/reviseContract/approveContract/generateOutlineFromContract（全部课程锁内；生成/修改过 gate，批准前 gate 复检；approve 顺序 = 凭据→不可变包→指针→删草稿，同 key 重放经 approve.json 收敛到同一 revision）。新路由：POST /api/authoring/contract/generate、GET/PUT /api/authoring/courses/:id/contract、POST .../contract/approve、POST .../syllabus/generate（正式，未批准 → 409 CONTRACT_NOT_APPROVED）。旧 POST /api/authoring/syllabus/generate 成为 §13.5 shim：provider 可用时同步落未批准 Contract Draft（best-effort，失败不破坏旧链路）。错误码扩展 6 个。关键裁定：app.ts 部分显式注入原则——显式注入 outlineGenerator 而未注入 contractGenerator 时后者取 null，避免测试机上环境级真实 provider 经 shim 劫持旧链路（该问题曾使 8 个验收文件超时）。实现偏差：新大纲方法命名为 generateOutlineFromContract（计划作 generateOutline 重载），避免破坏旧 shim 语义与既有测试调用点。
