# 已完成版本只读详情：独立代码审阅

结论：**PASS（最终源代码及 completion recovery 补审）**。2026-10-09，symbolic_final_review。审阅 C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack 的未提交前后端实现与回归测试；只读源码和已有测试日志，没有外呼 AI、修改源码或正式运行数据。

完整 suite 曾暴露阻断（失败证据保留 full-first-run.txt）：adaptive completion intent 在 progress 已写 completed、但 review/next-run 持久化尚未结束时，列表 completed 标记导致旧学习 URL 重定向详情，阻断原“继续完成收尾”恢复路径。最终修复已通过补审：versionStatuses 的 completed 仅在 progressCompleted 且无 pending completion intent 时为真；无 run 历史完成不受影响。getCompletedContent 也只读拒绝 pending intent，手动直达详情不能把未收尾当完成。读取没有 replay 或调度，修复仍由显式 continue 触发；不修改 progress 完成事实或现有顺序解锁规则。

新增真实 HTTP review/next-run 持久化故障测试先失败后通过，确认故障时状态 completed=false、详情409，GET 不改变 session/run/provider 输入；continue 后详情200与 completed=true，原 attempts 与 endedAt 不变。直接读取 backend-recovery-focused.txt 为 **4 文件、35 测试通过**，recovery-focused.txt 为 **2 文件、16 测试通过**。原 React 三类 progress/review/next-run 故障恢复断言未放宽；新详情回看测试改为读取真实三段已学正文、零答题和零 POST，符合新入口行为。

两个实际边界问题已落实修复：

1. Classic 快照整个目录消失，原来枚举快照目录无法发现 dangling 已学会话而回退历史 HTML。现在 LearningStore.listEndedSessionsForVersion 只读扫描当前 course/revision/blueprint/learner 的真实 ended 会话，据其 snapshotId 读取必需来源。缺失或损坏快照拒绝 RECOVERY_REQUIRED，新增真实临时 LearningStore 回归覆盖目录不存在情况。
2. 旧学习 URL 的版本状态 GET 失败，原来吞错后可能 POST 创建会话。现在 HTTP 错误、网络失败和查询缺失目标版本均受控显示错误并立即 return；三类新增测试明确只出现一次版本状态 GET，无 POST 及学习操作按钮。

其余范围核对通过：

- API 先核对当前大纲版本、同修订进度与完成标记；真实完成时间和 ended session 一致。Classic 从已学会话引用取来源，不取最新未学快照，核对 manifest 身份、两文件 SHA 和完成活动记录。
- Adaptive 只读核对 completed run、ended session、completion archive、plan、published refs、job/input provenance 和活动来源。缺失、不完整或身份不一致失败关闭，不执行 ensurePending、intent replay、生成调度或进度写入。
- DTO 仅返回 id/title/purpose/contentBlocks、真实 summary 和版本元信息，未输出 questions、grading、questionBindings、completionRule 或用户 attempts。历史教材保持原始来源，以空权限 sandbox iframe 展示。
- 课程总览及制作端完成入口可进入详情，制作端复习入口保留。直接旧学习 URL 在完成预检后、顺序锁与任何 session POST 之前重定向。未完成、未来锁定、正常学习及复习代码路径保持现有行为；状态无法确认时新增失败关闭是必要边界。
- 缺正文历史版本明确显示“暂无保存的学习正文”；详情页仅 GET，没有答题、生成、完成按钮。TeachingSections 复用正文渲染，不复用学习启动流程。

测试覆盖元信息回退、旧 HTML、已学与最新未学快照区分、无评分载荷、版本/修订/结束时间、缺失目录、损坏来源、archive mismatch、只读副作用、双入口链接及直接 URL 重定向。直接读取 backend-focused.txt 最新结果为 **3 文件、33 测试通过**。frontend-precheck-verification.json 记录修复前 3 个真实失败、修复后 **5 文件、52 测试通过**（标注为观察输出摘要，并非原始命令日志）；对应三类回归源码已阅读。最新 root typecheck/build 日志完成。最新完整 suite 当时仍进行中，由 root 最后核验，不能以修改前结果充作最终验证。

未发现剩余源代码阻断。最新完整 suite、最终类型/构建、4450 中华术数 v1 真实点击、浏览器展示及运行数据哈希不变仍由 root 完成后才能宣称交付；本源审 PASS 不替代这些验证。
