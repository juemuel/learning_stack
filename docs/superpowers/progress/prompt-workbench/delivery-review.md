# Prompt workbench delivery evidence review

结论：**PASS**。所读验收材料支持按已批准范围交付：九节点提示词工作台、隔离真实单节点试跑、accepted基线正式加载。无阻断项。此为独立只读证据复审，未重复源码审阅/测试，未外呼AI、修改课程或重启服务。

已读acceptance.md、usage-draft.md、formal-after.json、formal-http-before.json、formal-runtime-before.json、real-trial.json、real-trial-raw.txt，并实际查看desktop.png、mobile.png、real-trial.png。

## 独立核对

- 真实请求system含要求feedback以“原创演示：”开头的编辑；user是固定原创复利演示问答，contextSource为example。真实raw确实以该前缀反馈，model dots3-note-prev、耗时30784ms与记录/界面一致。
- 重新按原始UTF-8字节计算real-trial-raw.txt SHA256，等于记录的c00ff6dc24702ba1747a012cec0ac2c2d056fc88ab238fd34d103086053c67d4；文件字符串与trial.rawResponse逐字相等。另独立计算JSON.stringify(request)请求hash及规范JSON bundle hash，均匹配记录，证据链自洽。
- 用formal-runtime-before.json全部144条path/hash逐个读取当前正式runtime重算SHA256，144条全部存在且无改变。并非仅依赖after汇总中的“改变0”。
- 加载前与后四项HTTP证据均200，health、CFA版本总览、CFA v1详情和中华术数v1详情响应hash一致。
- 正式activeProfile为accepted、draft:null、九节点；直接从当前accepted.json计算规范hash，得到a8e58378066564619be3217d7c165c6d22d357e249db4d159b7dff1323bbf0a8，与formal-after一致。真实演示修改hash另存于隔离trial，未被启用为正式默认。
- 桌面截图清楚显示配置状态、固定轨道和详情两列；手机截图显示窄屏折行和单列，未见全页横向裁切。真实试跑截图明确显示一次调用按钮、示例上下文、模型/时间/三个hash，以及“仅节点试跑，未作完整教学验收”。

一次点击和刷新后调用计数不增加的行为由root实际浏览器验收记录与先前已通过的单调用/幂等源码及回归共同支持。本复审没有另发请求复跑，也没有将单份trial文件说成独立的provider账单审计。记录显示录制网关验收与唯一真实provider演示分开，正式runtime没有课程生成/答题POST，日常Activity两次或条件三次预算保持。

## 交付范围与限制

使用说明给出正式页面、实际默认JSON绝对路径、运行配置/试跑目录、保存与启用区别、恢复草稿步骤及生效时机，足以开始维护。网页及文档都未将shape-passed扩大成完整教学质量通过。

保留限制：真实provider只验证一个原创answer-judge节点的编辑生效，并未逐个节点或整门课程做新的教学质量验收；其他节点依赖编译等价、软件回归与录制网关功能验收。默认高并行回归失败日志保留，全量绿色明确是--maxWorkers=2。当前服务仍依赖未合并/未推送的managed worktree，不能归档；本地127.0.0.1入口不是公网部署承诺。accepted为默认正式配置，development必须显式恢复草稿及启用。修改可选语义判定指导仍可能影响其AI verdict，规则评分与required adaptive限制维持既有实现。

root可以完成最终说明/证据归档并交付，不需新增人工确认。
