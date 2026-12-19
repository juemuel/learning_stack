# Prompt workbench whole-change independent review

审阅范围：376e2b46 → 18bd1a68；approved design/plan、执行台账、Task1/2修复报告、关键跨层产品源码及验收测试。只读审阅，未修改产品、启动服务或调用AI；未重跑已通过套件。额外执行了一次纯编译器探针（node导入现有dist；无gateway、无磁盘写入），验证下述新边界问题。

合规 verdict：**BLOCKED**。代码质量 verdict：**BLOCKED**。一个 P2 finding 必须闭合后再放行最终源码 gate。浏览器、一次真实原创demo trial和4450安全加载仍由root执行，尚未执行不是本报告的源码缺陷。

## P2 — 自定义上下文只做浅层检查，缺少真实前置契约仍可进入计费试跑

位置：apps/learning-studio/src/modules/prompts/prompt-compiler.ts:26–32；调用链 prompt-workbench-service.ts preview → startTrial → executeTrial。

`course-outline` 仅 `object(o.contract ?? o.approvedContract)`，`version-content` 对 blueprint、learningDesign、teachingNorms 仅检查非空对象类型；因此空对象被当成有效教学上下文。editor/assessment 仅检查 draft/edited 属性是否存在，null 仍被接受。HTTP body 的 context 为 unknown，preview 没有额外上下文schema，startTrial复用preview后会正常预约并调用gateway。

纯编译探针实测以下四项均成功返回request：

- version-content：`{blueprint:{},learningDesign:{},teachingNorms:{},previousSummaries:[]}`。实际user明确把空对象标为“学习设计契约，内容形态的唯一权威，必须满足”。
- course-outline：`{userBrief:"demo",base:null,approvedContract:{}}`。实际user包含“已批准的学习设计契约（教学权威，必须原样内嵌，不得改动/省略/替换）”及 `{}`。
- activity-editor：从 `examplePromptContext("activity-editor", snapshot)` 取合法originalRequest，将draft设为null，仍成功编译。
- activity-assessment：同方式将edited设为null，实际user含 `"edited": null`。

复现HTTP：GET取得合法active.bundle，再向 POST /api/prompt-workbench/preview 提交上述nodeId/context/bundle；当前会200（由当前路由与service调用链确认）。同payload加clientRequestId送 /trials 在有provider时会计费一次。批准spec要求“context提供时按节点实际结构校验，缺前置draft/contract不编成真实上下文，400带可读路径”；当前行为违背此明确边界，且用户得不到应有的缺字段提示。

修复建议：在工作台自定义context入口建立每节点结构校验，复用已有契约/蓝图/教学规范schema并返回字段路径；对编辑/复核需要的前置输入明确拒绝null/缺失。保持生产编辑器对可修复模型草稿的原有容忍性，不要为了工作台防错改变正常两次/条件三次调用及原纠错流程。新增针对错误嵌套类型、空契约/空蓝图、null前置结果的preview和trial回归，断言400、零gateway和零trial reservation。合法九节点示例与现有生产golden应保持通过。

## 已核对的其他边界

- 正式buildServer统一注入同PromptWorkbenchService；accepted为无pointer基线，development恢复仅草稿；直接构造development兼容接缝明确。
- 配置和必要输入同步捕获；adaptive阶段、contract外层重试及outline嵌套沿同snapshot/operation；原调用次数及守恒检查保留。
- readonly schema按基线逐字校验，必要fragment token不能删除；默认fixture源于两个明确旧commit，18个真实请求等价证据保留。
- 每生产外呼前保存immutable bundle及hash/node/operation；judge使用记录不含答案/反馈正文。
- 单实例锁内expected检查、immutable硬链接发布、pointer成功后更新cache；GET/preview空root无写；restore单独成draft。
- Trial durable reservation、同key同payload复用/不同payload409、重启中断失败且不重调；原raw先保存，完整JSON解析，shape标签与教学质量区分。
- UI dirty保存/激活约束、409保留working、显式AI按钮、同payload未知结果重试key、URL刷新GET、卸载清理poll；typed client接线一致。

既有证据：focused286通过；完整相同123文件以maxWorkers=2为1105通过/5跳过；默认高并发失败日志未隐藏。root报告fresh typecheck与build:server成功、完整web build与异cwd九节点JSON探针成功、五条真实HTTP通过。本审阅没有把这些既有通过项重复运行，也没有声称尚待执行的实际浏览器/真实模型质量/上线已经通过。
