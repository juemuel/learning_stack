# 逐 Activity 学习：可复现验收（2026-10-08）

**最新真实质量状态（2026-10-09）**：逐Activity草稿与AI编辑已完成设计、计划和代码独立审阅。直接答对iteration-7、先错后对iteration-18的原HTML现有两步内容与实际宽窄屏、答题及回看通过，累计99次生成、95份原文、4次历史超时。最终工程验收通过：代码检查点 `6c0652953c1d99988bfccff69f1d67d30ce868c4` 完整回归892通过、5项原有跳过，106文件通过、1文件跳过，耗时191.16秒；顺序类型检查和前后端构建均退出0。实际入口和边界见 [真实对照与验收](../quality/2026-10-08-adaptive-real/comparison-and-acceptance.md)。以下4415—4418是历史零AI协议材料，不能冒作真实教学质量验收。

**历史协议门槛（02845后的两项定向修复）**：96 passed /1 skipped文件、740 passed /5 skipped用例；typecheck两套、实际web/server build、diffcheck通过。当时服务为4418。02845的736用例与4417截图是历史结果，未覆盖本页最后补充的两个组合。

本轮使用实际 `buildServer`、真实 HTTP、构建后的 React 应用和真实临时文件存储。课程标题标注 `Explicit fake protocol fixture`，内容来自确定性测试 provider；真实 AI 调用 **0 次**。这些结果证明协议、页面与恢复流程，不证明真实模型教学质量。

## 启动实际应用

在本分支工作区运行：

```powershell
cd apps/learning-studio
pnpm build
pnpm exec tsx scripts/adaptive-acceptance-server.ts 4418
```

终端输出 `modeSelectionUrl`。打开该 URL，选择「逐 Activity」，再激活大纲。此脚本直接装配实际服务器与 `dist/web`，使用新建的系统临时 runtimeRoot；不读取 `.env`，不写 `data/`，不改默认模式或默认启动配置。contract/outline/adaptive 使用明确注入的假 provider，整版生成和 AI 判题 seam 为 null。换端口可同时运行独立课程；每次启动生成全新的临时课程。

原 Task5 历史验收服务：<http://127.0.0.1:4415>（不是最终修复 build）。原已验课程：

- 大纲与模式：[课程大纲](http://127.0.0.1:4415/author/syllabus/c93645437fcba0fde)。模式已冻结为逐 Activity。
- 历史内容：[已归档 v1](http://127.0.0.1:4415/learn/courses/c93645437fcba0fde/versions/v1)。完成后的三步仍可阅读。
- 下一版：[v2 学习](http://127.0.0.1:4415/learn/courses/c93645437fcba0fde/versions/v2)。由完整 v1 完成触发规划与首步。
- 复习：[课程复习](http://127.0.0.1:4415/review/courses/c93645437fcba0fde)。已进行一次错题原题重练。

服务是本地临时进程，应用/机器退出后上述 URL 可能失效；使用启动命令可重建相同协议场景。临时数据不在仓库内。

## 验收路线

1. 新课程选择逐 Activity 并激活。进入 v1 等待页；规划尚未成功时显示等待，规划成功后展示全部计划标题。未发布槽位锁定。首次仅生成一个规划和第一 Activity。
2. 第一题「100 元年利率 10%，两年后余额？」先选「120 元：仍按初始本金计息」，提交看到错误反馈；再选「121 元」提交。下一步显示按 110 计息得到 121 的余额修复表。已完成首步保留可回看。
3. 第二步阅读后点「我已读完，继续」，等待第三步。阅读只记完成，不伪造 mastery；第三步仍需自己的正确作答，前一步的正确记录不能代替。
4. 第三步选「121 元」并提交。只有全部计划槽位完成才显示「完成本版本」。完成后进入归档结果，可去复习或下一版。
5. 在复习中心选「错题重练」，看到不可变来源中的原题并提交。复习不写主线进度。同 questionId 在不同运行重复时，页面按 review itemId 取对应 `questionItems`。
6. 刷新或等待轮询只读取 GET。客户端已绑定 session 后刷新不再次 POST；未知作答结果保留 key，同一答案重试复用，改答案产生新 key。客户端从 `activitySources` 取得实际快照 ID。

## 失败与恢复

失败显示受控状态，只有点击「重试生成下一步骤」或「继续生成」才 POST continue；GET/刷新不会自动重试失败。此固定成功协议课程没有人为失败按钮。失败入口、保留已完成内容、null provider、重启边界由下面自动验收覆盖：

```powershell
pnpm test -- tests/web/adaptive-learning-page.test.tsx tests/web/adaptive-http-pages.test.tsx tests/acceptance/adaptive-activity-learning.test.ts tests/acceptance/adaptive-activity-recovery.test.ts
```

恢复测试重启真实 buildServer 并复用同一临时树，覆盖 first pending-before-job、next pending-before-job、ref-before-job-success、Evidence-before-progress、archive-before-session。后两个通过保存 crash 时应有的持久化阶段树模拟故障，不声称进行了系统进程强杀。恢复固定身份/endedAt，已提交引用不重复外呼；failed 不自动重试，null provider 不回落整版或假正文。恢复顺序为所有作答事实、所有完成事实、job/publication/bootstrap、mixed review，外呼在锁外。

## 已验证与界限

- 原 Task5 历史全量测试：95 passed / 1 skipped 文件；713 passed / 5 skipped 用例。命令 `pnpm test -- --maxWorkers=4`，29.36 秒。其后实际 V2 两分支测试修正并单独运行：2/2 passed。typecheck、离线 build、diffcheck 通过。
- 实际 V2 的一次答对与先错后对使用相同目标/两槽位规划；后一分支下一正文看到全部错答与正确重试，并输出余额修复，同样覆盖冻结目标。另有三槽位完整版本完成验收。
- 实际 React + 真实 HTTP 集成覆盖模式选择、学习、阅读、完成、归档、复习；旧 data/ 的 48 个文件前后 hash 一致。
- 浏览器检查桌面与 390×844 视口；页面有效 clientWidth/scrollWidth 均为 375（滚动条占 15），无页面横向溢出。键盘 Space/Enter 作答与阅读完成、可聚焦表格滚动已操作。
- 公式显示可访问的 LaTeX 原文/等宽文本，支持横向滚动；**未实现真正 TeX 排版**。表格、callout、锚点题、末尾题均在实际页面显示；不新增数学依赖。
- 不包含真实 AI 内容质量、真实语义评审、真实 provider 网络/限流表现验收。固定 fixture 的修复文字不能证明模型能根据错答产生同样深度的教学。

### 原 Task5 实际页面截图（历史 build）

[桌面学习页](adaptive-activity-learning/desktop.png) · [390px 错答反馈](adaptive-activity-learning/mobile.png) · [390px 下一步余额修复](adaptive-activity-learning/mobile-repair.png) · [390px 原题复习](adaptive-activity-learning/mobile-review.png)

![实际 HTTP 原题复习，390px](adaptive-activity-learning/mobile-review.png)

## 审阅修复补充：归档新标签页与旧整版重启读取

归档 v1 从课程总览链接或历史 URL 进入时，现在以服务器 versions 状态的冻结 sessionId/runId 直接 GET。清空浏览器缓存仍可展开全部三步；缓存误指向下一版时也由服务器身份纠正，不 POST start，不改变原 endedAt/进度，完成主线仍禁止重新 start。实际 React+HTTP 回归已验证上述路线。

本轮另用同一临时 runtime 两次启动真实 buildServer，读取旧整版 learning session、旧 review queue/session 原题；旧 learning/review 记录与快照 manifest/content/questions 共六个文件原字节保持不变，所有 real seams 为 null。最终关联验证 8 文件 / 48 用例通过，typecheck/build/diffcheck 通过；未重复全量测试。

修复后的独立本地服务：[归档 v1](http://127.0.0.1:4416/learn/courses/c93645437fcba0fde/versions/v1)，[课程总览](http://127.0.0.1:4416/learn/courses/c93645437fcba0fde)。此端口使用新 build 和独立临时数据；原 4415 服务未改动，真实 AI 仍为 0。启动方法与前文一致。

此前归档修复轮的应用内浏览器连接曾失效，documented iab selector 报不可用，未切换其他浏览器或 standalone Playwright。因此本次修复的浏览器视觉重查尚未验证；前文截图属于原 Task 5，归档修复由真实 React+HTTP 测试覆盖，4416 可供手动或后续独立验收。

## 最终整分支审阅修复（02845波次历史结果）

02845历史门槛：该波唯一全量测试96 passed / 1 skipped文件，736 passed / 5 skipped用例，32.36秒；两套typecheck、实际web/server build与diffcheck通过。前述713及后续0357基线714均为历史结果。此前截图也只代表对应历史build。

02845波次独立实际服务：[已归档v1](http://127.0.0.1:4417/learn/courses/c93645437fcba0fde/versions/v1)、[课程总览](http://127.0.0.1:4417/learn/courses/c93645437fcba0fde)、[v2首步](http://127.0.0.1:4417/learn/courses/c93645437fcba0fde/versions/v2)。PID37196，新的临时runtime，明确fake/null seams，真实AI仍为0。真实HTTP已完成错→对、阅读、末题与归档；GET确认completion completed、3/3、endedAt2026-10-08T10:45:02.709Z。4415/4416旧进程保留；父代理已用实际应用内浏览器新tab对4417当前build完成桌面与390px视觉复查：标题「v1 · 已完成」、3/3、展开第二Activity的wrong→right余额修复原文/表格/公式、归档状态与复习链接均确认。桌面client/scrollWidth1265/1265，390px视口375/375，无页面横溢；视口已reset并标记deliverable。

完成的安全状态为completion.status = not-started / pending / completed。全部slots完成后，如课程progress、复习或下版pending尚需补偿，即使endedAt已写也显示「完成收尾中」与「继续完成收尾」，调用既有continue。200完成响应也检查此状态；收尾完毕才显示「已完成并归档」，全完成/归档页停止生成轮询。历史DTO无新增可选字段仍兼容；GET不重放intent、不生成。真实React+HTTP单次progress写错、部分review写错、下版pending分配错后，清空缓存fresh mount点击按钮全部恢复；endedAt、原题attempts与v1生成次数固定，无重复作答/阅读POST。

服务端每条Evidence经immutable snapshot/question/binding身份验证后，冻结原题prompt/type/choices ID→text，与所有错答和正确重试一起进入FrozenJobInput与实际请求。两个错误选项使用相同generic feedback也仍可解释；同job retry的题义、inputHash和实际user文本不变。缺题、错binding、串snapshot或非法choice拒绝下一任务。学习/复习DTO不暴露新增原始上下文或判定答案。已有冻结历史输入不静默改hash，新分配输入必含此题义。

规划先拒绝必需slots数超过content-block-count有限上限；每候选发布前为每后续required slot预留至少1block，remainingLoadBudget为扣除预留后的本步可消费预算。重复metric取最严有限maximum，null不得覆盖有限值，发布/完成采用同一归一。两/三slot、null/重复cap、不变refs和同输入合规retry后完整完成均覆盖。LearningLoadRule不增加minimum，也不增加通用领域计数器。

完整[修复报告](adaptive-activity-learning/implementation-reports/final-fix-report.md)记载每项RED/GREEN、实际接口、全部测试阶段失败与最终门槛。[Task3](adaptive-activity-learning/implementation-reports/task-3-report.md)、[Task4](adaptive-activity-learning/implementation-reports/task-4-report.md)、[Task5](adaptive-activity-learning/implementation-reports/task-5-report.md)已从临时SDD目录转入永久文档；scratch副本保留供复审。

最终范围边界及代价：确定性fake不建立真实教学/语义/网络质量，需独立采样才能判断教学深度；LaTeX文本fallback未实现TeX，展示仍可能不同于原HTML；当前仅default学习者/固定路线/单进程，多用户或动态路线需另行设计；已有可计数指标不代表任意领域数量，新增数量需对应计数与评估；故障覆盖限定既定intent/publication/storage持久化边界，任意全runtime损坏隔离仍可能需人工恢复设计。此处不声称全部业务质量或全存储容错。

本波最新截图：[桌面归档](adaptive-activity-learning/final-archive.png) · [390px归档与原文回看](adaptive-activity-learning/final-archive-mobile.png)。

![当前4417 build：390px归档与原文回看](adaptive-activity-learning/final-archive-mobile.png)

## 最终定向复审的两项补修（当前结果）

上一736测试漏掉了两个关键组合：slots=[]仍在queued/running的规划初屏，以及有限block上限的早期任务在后续refs已发布后的重启。父代理依据“直到实现可以验收”的用户授权继续最小定向修复，未扩大领域范围。

空slots表示路线尚未就绪，queued/running继续只GET轮询，首Activity发布后自动出现；只有非空计划全完成、已结束或completion pending才停止。两个controlled React回归覆盖queued/running空规划→首步出现，0 start/generation/retry POST。failed仍不自动重试。

恢复candidate使用冻结prerequisiteRefs对应的前序历史验证当时预算，避免把后续已发布block与预留重复扣除。同时保留全run immutable source/hash核对、ID/绑定/题目冲突检查、block唯一性及累计严格上限。实际buildServer重启在2slot/max2各1block已完成归档后，firstjob为succeeded或ref-before-success的running均保持原run/session/archive/refs/endedAt，0重复provider调用。

有效RED是两个空初屏看不到首步、两个合法completed运行重启误成recovery-required；初次recovery缺provider import的fixture错误另行披露于报告。关联5文件58用例通过；本轮最终全量740 passed /5 skipped，96 passed /1 skipped文件，33.72秒。typecheck/build/diffcheck通过。前述736没有被改写成当前结果；详细记录见[永久修复报告](adaptive-activity-learning/implementation-reports/final-fix-report.md)。

最新实际[4418归档v1](http://127.0.0.1:4418/learn/courses/c93645437fcba0fde/versions/v1)、[课程总览](http://127.0.0.1:4418/learn/courses/c93645437fcba0fde)。PID52356，新临时runtime；session sess-cd2bd40b7d744fbd，run run-55757cc247694339，endedAt2026-10-08T10:58:11.680Z。真实HTTP已完成全路线，completion completed、3/3、realAI0。4417及更早进程保留；先前截图明确属于对应历史build。父代理已在实际应用内浏览器导航4418当前build完成独立视觉验证：v1已完成3/3，展开第二步见余额修复表0/100、1/110、2/121、LaTeX文本、归档与复习链接。桌面1265/1265、390px视口375/375，无页面横溢；视口已reset，tab已标记deliverable。

当前4418截图：[桌面](adaptive-activity-learning/final-4418-desktop.png) · [390px](adaptive-activity-learning/final-4418-mobile.png)。

## 最终独立审阅结论与交付位置

规范与计划均先经独立子代理修订复审，再进入五项实施；每项经独立审阅。整分支审阅的三项Important经修复，两项修复直接引入的回归再经最小修复。最后定向审阅 `02845e26..3b994ffe` 的裁定：两项均ADDRESSED，无Critical/Important残留，Ready to merge: Yes。Task1密集格式是非阻断Minor。

实现分支 `codex/adaptive-activity-learning` 保留在 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack`，未合并或推送；原工作区data修改及旧质量对照文件未纳入本分支。验收服务4418使用本次实际构建与独立临时数据。当前可验收范围是逐Activity协议、前序证据、页面、归档复习及指定故障恢复；真实模型的教学深度另行采样。

裁定6及代价：用户要求自主推进直到可验收，因此最终统一修复后发现两项直接回归时，继续最小修复，超出技能建议的单次最终修复波。代价为额外一轮聚焦修复与审阅；未扩大功能范围或增加真实模型调用。其余五项范围裁定与代价见前文及[永久审阅台账](adaptive-activity-learning/review-ledger.md)。
