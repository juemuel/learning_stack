# S-B 暂停点 #A / #B 补证映射（待复审）

> 复审基线：写入线程按补证清单逐项重采。所有截图均为 viewport 单帧（非 full-page 拼接），
> PNG IHDR 已校验；桌面 1440×900。归档目录由 `sb-pause-c/` 更名为
> `sb-pause-a-outline/`（暂停点 #A 大纲解锁）与 `sb-pause-b-learning/`（暂停点 #B 学习页）。

## 暂停点 #A —— 大纲闭环（SB 大纲解锁）

| 证据项 | 文件 | 状态 |
| --- | --- | --- |
| 大纲解锁页（顶部） | `sb-pause-a-outline/desktop-outline-unlocked.png` | 既有证据（2026-09-06） |
| 大纲页滚动至开始按钮区（开始 v1 / v2 控件） | `sb-pause-a-outline/desktop-outline-start-controls.png` | ✅ 本次新采（1440×900，开始 v1 主按钮 + v2/v3 后续卡片可见） |

说明：新采课程为已激活、三版本均未生成的大纲（`状态：已激活 · 修订 #1`），
开始控件为链接形态（开始 v1 → `/learn/courses/<id>/versions/v1`）。

## 暂停点 #B —— Version 学习页底座

| 证据项 | 文件 | 状态 |
| --- | --- | --- |
| 桌面学习页（prose 列宽修复后重采） | `sb-pause-b-learning/desktop-learning.png` | ✅ 已替换（prose 760px 列内完整换行，无截断；`p.offsetWidth=760` DOM 实测） |
| 移动端 390 学习页 | `sb-pause-b-learning/mobile-390-learning.png` | 既有证据（已通过复审，未改动） |
| 学习目录页「AI 课程」区块 | `sb-pause-b-learning/desktop-learn-catalog-ai.png` | ✅ 本次新采（AI 课程两条 + data/ 只读导入分组可见） |
| 答题交互（答对反馈） | `sb-pause-b-learning/desktop-answer-correct-feedback.png` | ✅ 本次新采（选中正确项 + 提交答案 + `✓ 正确` 判题反馈，服务端判题） |
| 答题交互（答错反馈） | （历史流程已验证：`再想一想` 反馈面板 + 服务端 incorrect 记录） | △ 有交互验证记录，未单独归档截图 |
| 版本完成页 | `sb-pause-b-learning/desktop-version-completed.png` | ✅ 本次新采（`版本完成 🎉` + 解锁下一版本文案 + 返回课程大纲） |
| 生成等待态 | `sb-pause-b-learning/desktop-generation-waiting.png` | ✅ 本次新采（`正在生成 v1…` 提示页） |
| 生成失败 + 重试态 | `sb-pause-b-learning/desktop-generation-error.png` | ✅ 本次新采（失败面板 + `重试生成` 按钮，AI_UNAVAILABLE） |

无答案题（short-answer / self-check）不弹选择题的证据由服务端测试覆盖
（`submitAttempt` 判题与 activity 完成推导），不在截图证据范围。

## 生成失败 / 等待证据的采集方式

- 使用独立 4322 服务实例：`LEARNING_STUDIO_OUTLINE_GENERATOR=fake` +
  `LEARNING_STUDIO_VERSION_GENERATOR=oneshot`，AI provider 指向人为挂起的端点
  （SSRF 守卫按设计拒绝环回地址，故采用 TEST-NET-1 黑洞 DNS `192.0.2.1.nip.io`），
  `LEARNING_STUDIO_AI_TIMEOUT_MS=45000`。作业真实进入 `running` 后超时映射为
  `AI_UNAVAILABLE`，与真实 provider 超时的 UI 路径一致。
- 等待态截图时冻结了前端 300ms 轮询（页面内 fetch 拦截），仅用于让渲染静止以便截图；
  服务端作业状态与 UI 文案均为真实状态。

## 本次发现并修复的缺陷

1. **触发/重试 POST 头错误（已修）**：`learning-client.ts` 的幂等头固定携带
   `Content-Type: application/json`，无 body 的触发/重试 POST 被 Fastify 以空 JSON 拒收
   （FST_ERR_CTP_EMPTY_JSON_BODY）。已改为仅带 `Idempotency-Key`；`createSession` 单独补回
   Content-Type。此前 v1 经 API 生成，UI 触发路径首次被本轮补证踩中。
2. **桌面 prose 列宽缺陷（已修）**：`.version-learning-activity` 增加 `max-width: 760px`
   并约束块内 `p/h3/h4 max-width:100%`，超宽屏下正文不再横向拉满。

## 已知外观/体验问题（记录，待验收后统一优化）

- 错误文案前缀重复：「生成失败：生成失败：AI 服务暂时不可用…」（路由消息与页面文案各加了一次前缀）。
- 触发守卫分支（同版本已有失败 Job 再次进入时）错误文案「该版本已有生成 Job；失败请走 retry…」
  偏实现口径；且该分支下页面未持有 jobId，`重试生成` 按钮当前不发起请求（P2，验收后修复）。
- 错误面板 / 等待页为极简文案，视觉轮次（卡片分组、主按钮折叠线以上等）仍按既定计划延后。
