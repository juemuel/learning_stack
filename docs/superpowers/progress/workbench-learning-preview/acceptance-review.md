# 真实首活动导入独立验收审阅

结论：PASS，无发现的导入/来源/脱敏阻断。只读 GET 与文件核验，无 AI 调用、无正式进度 mutation。

实际 flow：flow-d06a3e11-de9f-4fdb-beb7-ddf7469418de。
隔离课程：wce0997457ad5d66cf（工作台学习预览验收 · 阴阳入门）。

独立读取当前候选 API、正式 run/plan/session/snapshot/jobs/frozen inputs/provenance，以及正式 GET learning session API。详细布尔断言见 acceptance-review-evidence.json。

- 正式首活动完整四字段 payload 与当前冻结候选完全相同；plan slots 相同，共 5 个活动，实际仅导入 1 个。
- content/questions 文件 SHA 与 manifest 一致；snapshot/run/plan 的正式身份及 ref/job/inputHash 一致。
- 来源 flow provenance/hash 与候选相同，strategy 明确 workbench-candidate-import-v1；两个 succeeded 导入 job 的 input 原文 hash 与正式身份一致，无假 history/evidence。
- 独立核验时 session 无 attempts、无 activityProgress、startedAt/endedAt 均为 null，无 evidence 文件；没有预置完成或掌握状态。
- 先前基线 56 个文件逐项重新计算 SHA，变化 0，涵盖源课程现有 syllabus/adaptive/learning 数据；不是仅信任已有 diff 报告。
- 正式 GET /api/learning/sessions/sess-b79e623b74df4850 返回 200，正文与导入教材一致。返回 1 道题，未泄露 feedback/correctChoiceId/correctChoiceIds/accepted/aiEnhanceFeedback 字段。

本结论针对已发布首活动的数据与接口验收，不表示全部课程教材已经生成，也不表示教学质量经人工验收达到原 HTML。后续正式学习浏览与实际后继生成由根代理继续验收。
