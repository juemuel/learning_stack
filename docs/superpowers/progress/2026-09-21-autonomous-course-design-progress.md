# Autonomous Course Design Progress

计划：[2026-09-21-autonomous-course-design-plan.md](../plans/2026-09-21-autonomous-course-design-plan.md)  
设计：[2026-09-21-autonomous-course-design-design.md](../specs/2026-09-21-autonomous-course-design-design.md)  
状态：`not-started`（Plan 已完成，等待执行方式确认）

| Task | 内容 | 状态 | Commit | 验证 | 风险/备注 |
|---|---|---|---|---|---|
| 1 | CourseSeed、Contract identity、独立 ContractStore | done | feat: persist autonomous course design contracts | `pnpm test`（425 passed）+ `pnpm typecheck` + `pnpm build` | Contract Draft/rev-N 包/current 指针独立持久化；读取边界注入 policy 兼容默认；生成 schema 必填 |
| 2 | AI Contract 推导与确定性 Contract Gate | not-started | — | — | 不引入学科词表 |
| 3 | Contract Draft/Approve 与 SyllabusService API | not-started | — | — | 已确认 Contract 可无大纲恢复 |
| 4 | SyllabusDraft/Revision 绑定 ApprovedContract | not-started | — | — | 历史 revision 只读兼容 |
| 5 | VersionSnapshot contractRevisionId 溯源 | not-started | — | — | 生成、读取、恢复均校验 identity |
| 6 | 无前置问卷 Web 流程与跨学科验收 | not-started | — | — | Contract 摘要确认暂停点 |
| 7 | 全量回归、文档和最终收口 | not-started | — | — | `pnpm test/typecheck/build` |

## 执行记录

- 2026-09-21：设计规范获批准，附 4 条 Plan 裁定。
- 2026-09-21：完成 Plan，明确 Contract 独立存储、快照绑定和跨学科夹具策略。
- 2026-09-21 Task 1 done（feat: persist autonomous course design contracts）：新增 `contract-store.ts`（draft 原子单文件 + rev-N 不可变包 + current 指针，fail-closed 读取）、`course-intent.ts`（CourseSeed/CourseIntent/Assumption/Evidence/Unresolved 类型、policy 兼容默认值、mode 差异→unresolved）；`LearningDesignContract` 增加 `interactionPolicy`/`masteryPolicy`（生成 schema 必填、teaching-norms 读取边界注入默认）；AI Contract prompt 同步要求两个策略对象（保持 B-1 链路在新 schema 下可用）。既有夹具 5 处补齐策略字段；teaching-norms 测试新增默认注入用例。
