# CFA-Level1 正式入口接入记录

目标：课程列表只有一个CFA-Level1，点击进入完整十版本总览，再选择v2逐Activity真实生成；旧HTML/记录原字节保留。

设计与计划独立审阅：cfa_integration_audit均Yes。使用同ID `cfa--level-1`，离线导入配置来源legacy-data（非AI正文）；以正常SyllabusService批准/激活事务、无生成器/调度器完成配置转换，真实返回修订绑定只有v1明确completedAt的完成事实，再原子发布新独立runtime。旧v2当前Step不转换成新作答/掌握。

实施进行中：cfa_import导入CLI及测试，cfa_entry_ui同ID合并课程/版本总览与旧HTML访问；root装配真实服务。独立持久runtime计划 D:/proj/learning_stack/.learning-studio/cfa-adaptive；原4433只读样本保留，正式新服务端口4450。凭据从原.env仅进程读取，不复制、不打印。


代码审阅Yes（5b076564导入、UI af8857d0等），root相关4files52tests通过3.32秒，整体typecheck、两个CLI tsc与web/server build退出0。后UI6999721c去除空AI分组，启动描述c74f2fa4准确记录原startupRecovery会自动bootstrap当前未完成版本；不改生成行为，旧错误推断撤回。

真实导入已成功：syl-00b188c8058340e3 / ctr-30d7fd8dbe6e4e10，同课程cfa--level-1，十蓝图，承接v1完成。4450真实配置服务启动后，正常startupRecovery按来源完成进度选择v2，自动生成规划（PLAN已成功）与首Activity（正在外呼）。规划固定五槽：PV/FV→复利→收益率→统计描述→概率整合，完整v2范围，没有把两步质量样本当整个Quant。实际课程卡进入十版总览，旧HTML入口保留，v2中已展示五步等待；新增调用只本次首步，暂无模拟作答或后续Activity生成。


## 最终结果（2026-10-09）

独立接入、真实首Activity内容及实际页面总门Yes。正式入口：[CFA Level I课程版本总览](http://127.0.0.1:4450/learn/courses/cfa--level-1)，学习：[v2](http://127.0.0.1:4450/learn/courses/cfa--level-1/versions/v2)。这是同一旧课程身份，不是质量样本随机课程。九个旧源文件原字节hash均未变化；旧HTML以只读iframe保留。

v2 PLAN与首Activity草稿/编辑共3次真实请求，3份完整原文、0超时，2jobs成功；生成代码5b076564，最终页面/工程代码c74f2fa45983eb50848bee3c36c0f3603e217fbd。原文与发布四字段、阶段hash和发布manifest匹配。首步1000×1.05=1050、1050/1.05=1000、r10%实验1100；独立1200/1.08≈1111.11与唯一原因题未预泄答案。两题为MC识别/迁移选择，不证明自主推导或长期掌握。原Bearer配置未映射providerThinking，不能把结果归因于推理开关。后续四个Activity尚未生成，不称整版教学已验；需用户完成当前检查点后携带实际信息推进。

root最终相关4files52tests通过（3.50秒），整体typecheck、两CLI独立类型与web/server build退出0，Git差异格式检查通过。CSS index-Dx9eTDfc.css / JS index-BK5_WS2n.js。未把此前892项全量历史测试冒称本轮完整回归。实际桌面与390px、公式/题选项与旧HTML验收通过：窄屏client/scroll375/375、2个MathML、8个radio，consoleerror/warn空。没有替用户提交作答，保持0/5。

服务重启、只读导入重放后仍为2jobs/3raw，进度文件bytehash相同，新增AI0。运行使用原.env仅进程内读取，无复制或提交凭据；原4416/4433服务未覆盖。实施隔离分支codex/adaptive-activity-learning保留。

## 使用及重启

日常操作：打开课程总览→点击v2→阅读并提交检查点；后续Activity由服务器按实际作答生成。制作端可查看该同ID大纲，已生成内容按原规则冻结；无需重新创建CFA课程。

服务停止后，在PowerShell按以下命令恢复同一持久runtime（不要改成旧runtime或重复新建课程）：

```powershell
Set-Location 'C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio'
pnpm exec tsx scripts/start-cfa-learning.ts D:/proj/learning_stack/data D:/proj/learning_stack/.learning-studio/cfa-adaptive cfa--level-1 D:/proj/learning_stack/apps/learning-studio/.env 4450
```

启动前校验导入包/来源及激活事务，真实配置缺失或fake标记拒绝启动。正常既有startupRecovery会恢复/准备最早未完成版本，既有已成功首步不重发调用。此版本保留独立runtime；不将原整版AI课程的未知身份记录强行归入CFA，也不把旧HTML当前Step改写为新系统作答或掌握。

[代码审阅](cfa-course-integration/integration-code-review.md) · [真实首步及页面独立验收](cfa-course-integration/first-activity-review.md) · [测试日志](cfa-course-integration/focused-tests.txt)。全部实际原文与绑定在同目录adaptive-diagnostics及accepted-runtime-run保留，提供方原文不手改。
