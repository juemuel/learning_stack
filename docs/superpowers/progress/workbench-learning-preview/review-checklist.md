# 独立审阅核对清单

1. sourceRef 仅由服务端冻结并校验；客户端完整-looking JSON、示例或后段 seed 不获得完整课程发布资格。
2. 定稿 payload/context/plan/Contract/Outline 的 hash、身份、所选版本和首槽一致；实际上游步骤成功，不靠 run.status 单独判断。
3. 私有 staging 无列表可见性；adaptive 先 promote、完整 syllabus 原子提交；候选恢复先于普通恢复，各中断点不重复 AI。
4. 导入 job/input/snapshot provenance 明确来自工作台，保留实际请求与身份映射；不伪造正式 AI 调用或学习 evidence。
5. 正式学习 API 题目脱敏，导入首活动通过正式入口恢复；派生新课程不修改来源，后续版本截断明确。
6. 预览 GET、刷新、试答和重置无正式 session/progress/evidence/AI 副作用；共享 renderer 不改变正式提交及完成行为。
7. 未确认发布沿用同一冻结请求及 key；并发相同 key 只分配一个课程，同 key 不同请求拒绝。
8. flow/outputHash/source 变化重置本地状态；过期异步结果不污染新身份，StrictMode 清理后仍可正常加载与冻结。
