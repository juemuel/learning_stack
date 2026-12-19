# Task 1 后端与跨模块独立审阅

初审结论：Spec FAIL / Quality FAIL，2 项阻断需修复复核。独立运行 workbench-candidate.test.ts，17 项全部通过；现有测试尚未覆盖以下两个问题。

## 阻断 1：发布异常错误被误报为明确拒绝

`workbench-candidate-routes.ts` 的 guard 将所有非 PromptWorkbenchError 映射为 HTTP 409。publisher 的文件写入、rename 或提交后异常可能发生在 reservation 持久化之后，甚至 syllabus 已可见之后。前端明确将 4xx（408 除外）视为拒绝并清除待确认发布 key，因此下一次可创建另一个课程。

必须将未预期的发布异常映射为 500/503（结果未知），保留原 key；确保恢复失败等已有 reservation 后的错误不能假装未执行。增加实际 HTTP 提交后注入故障、未知状态同 key 恢复测试，联动前端分类。

## 阻断 2：目标已存在时核验不完整

publisher.verifyPublished 目前只核对 course title、current syllabus id、revision/contract 存在和 provenance 两个 hash，未比较正式 Contract/Syllabus 内容与冻结 reservation 的期望内容，也未完整核对 revision 目标身份。

verifyAdaptive 只比较 snapshot.activity/questions，未比较 coveredGoals/teachingSummary，计划 slots/coverage，以及 run-ref/job/frozen-input 的完整引用与 hash 链。schema/hash 正确但与 reservation 不同的合法包可能被当作同一发布结果接受。

必须核验预期正式课程与设计内容、plan 范围、完整教学 payload、job/ref/input 关系。保持允许提交可见后产生真实学习进度（session attempts/activity refs 后续扩展）的现有恢复语义，但不可放松首活动不可变来源。增加“目标为 schema/hash 合法的不同内容仍拒绝”的测试。

## 已确认部分

- sourceRef 是服务端 content-hash 冻结引用，验证起点、模式、完整 startContext 和首槽；客户端伪造 JSON 无法凭字段自行取得可信资格。
- 完整新需求候选要求实际 Contract/Outline 上游成功；来源候选要求冻结源；后段/示例发布受限。
- 所选后续版本大纲截断明确，正式计划绑定新身份，不复制学习 evidence。
- staging 隔离，adaptive 先 promote，完整 syllabus 目录 rename 后才可见；候选恢复先于 syllabus/adaptive 扫描。
- 单服务 reservation 锁在分配身份前序列化；成功路径幂等与 10 个 checkpoint 恢复测试通过，无新增 AI。
- snapshot strategy 明确标注 workbench-candidate-import-v1，原 flow hashes/identity mapping 另存，不伪称正式 AI 调用。
- GET candidate/sources 只读；正式学习依既有脱敏 API，前端预览用独立本地试答。

后续最终验收仍应检查正式学习题目脱敏的具体字段断言，以及首 Activity 完成后后续 Activity 实际沿正式管线生成。

## Round 1 阻断修复复审

结论：Spec PASS / Quality PASS（代码审阅范围），两个初审阻断已解决。独立重跑 workbench-candidate.test.ts，23 项通过。

- routes 未预期异常改为 500；reservation 后 resume 异常统一为 503 PUBLICATION_STATUS_UNKNOWN，前端不会将其当明确拒绝清理 key。实际 HTTP 提交后故障及同 key 重试有测试。
- expectedContract/Syllabus/PlanContext/Provenance 统一生成预期结构；恢复核对完整课程内容与目标身份、计划完整对象、snapshot 四字段 payload、run ref、job 及冻结输入 hash 链，而非仅存在检查。
- 可见提交后的真实学习进度仍允许保留；恢复不重置 attempts 或已完成状态，首活动不可变来源继续严格核对。
- 重新签名但内容不同的正式包被拒绝，未以修改 manifest/hash 放松来源一致性。

可以进入真实服务验收。该 PASS 不替代浏览器实际路径、供应商响应和教学内容验收。
