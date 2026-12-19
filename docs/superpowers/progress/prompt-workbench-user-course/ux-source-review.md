# U2–U6 独立最终源码审阅

**Spec PASS；Code Quality PASS。未发现 critical / important 阻塞。** 可进入 root 的原生浏览器验收及后续第二轮实际生成；不据此声明页面像素、正式发布或教材质量已经验收。

## 冻结身份

独立计算 `ux-final-source-hashes.json` SHA256 为 **AF50044AFA6872970C33C2A582DED3D28FD1A19876AE7091737F82AA7DB2A4F5**，与指定值一致。全部 **12** 个产品/测试文件及 **3** 个隔离产物均匹配 manifest。HEAD 为 **17c74e51234640799b26c274b186c045f066cf93**；实际工作区含预期十个 tracked 修改及两个新增文件（计时组件、新 UX 测试）。其中此前自然语言入口改动仍未提交，已纳入本次冻结范围。

源目录：`C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`。已读实际产品差异、完整新组件与新测试、相关旧测试适配、实现报告及实际验证输出。后端模块、shared、web API、依赖清单/锁文件的只读 diff 为空。本轮审阅未改 source/index/HEAD、未运行测试/构建、未启动服务或调用 AI；只写本报告。

## 核心核验

- **U2：真实值可展开。** `src/web/components/PromptReadableValue.tsx:19`–`:44` 直接展示传入 JSON 值；列表和对象每次增加八项，关闭时不挂载子树，长文本展开后可读完整内容。中文标签保留技术 key，未知字段不删除，没有合成教材、写入结果或 unsafe HTML。activity 初始展开元信息，教材块/段落/表格/题目继续按真实结构展开。`PromptFlowStepDetails.tsx:55`–`:67` 保留完整输入输出、原始请求/raw、hash、normalization 与 gate；派生 AI 原文预览仍注明未经后续检查，整理/定稿只称试跑未发布且不代表完整教学质量验收。
- **U3：时间语义。** `PromptFlowRunPanel.tsx:208` 使用 run.startedAt 与 run.durationMilliseconds，切换步骤不再换计时起点。新 `PromptFlowElapsed.tsx:7`–`:16` 只在 active 下设清理完备的定时器，真实终态 duration 用秒显示；unconfirmed 不再显示持续增长的估算。`PromptFlowStepDetails.tsx:45` 使用真实 step 时间，接收流程读取中断，并将本步骤 GET 错误计入待确认条件。原 mounted/generation/双身份检查仍在 `:21`–`:31`，没有新增轮询或请求。
- **U4：失败显性与准确定位。** `PromptFlowRunPanel.tsx:135` 按真实 error.stepId 查找成员，没有 error ID 才使用真实 failed record；`:211` 将错误放在折叠外，选择该 template 的 artifacts 标签。未匹配 ID 时显示原标识并不提供猜测跳转。只改变 sidebar 选择，不修改 flowId、不 POST、不自动重试。
- **U5：working 来源。** `PromptWorkbenchPage.tsx:13`–`:15` 使用按 key 排序的实际文本/baseProfile 签名；`:84` 先比较 active，再比较 draft，最后判为未保存编辑。`:189`–`:190` 的来源标签不借历史 run hash，也不把 accepted baseProfile 冒充当前生效状态。保存/启用/恢复、CAS 及 trial/controller 实现没有变更。
- **U6：初稿与定稿。** `PromptFlowExecutionCanvas.tsx:69` 改成中性“初稿已生成”。`prompt-flow-business.ts:50`–`:51` 仅在活动定稿组成功且实际 activity-final-gate 成功时选它为默认详情；failed 和 cursor 仍优先。未运行或失败的整理结果不会因此被标成最终检查通过，业务成员 ID 与真实边不变。
- **既有安全不变量。** 本轮展示修订没有改变冻结提交、unknown 原 intent、单次 POST 锁、query 合并、GET 身份恢复、预览 generation、safeOps 或独立试跑比较。自然语言入口与相关回归仍在；原始用户文本、空白校验和不兼容起点处理保留。

新 `tests/web/prompt-workbench-ux.test.tsx` 覆盖嵌套/未知字段/完整长文、真实教材与题目和原 JSON、总耗时跨步骤、流程及步骤读取中断、真实失败成员/未知身份、完成定稿选择。Page 新三分支用例验证 draft/active/dirty，含 draft 与 active 内容相同但 revision 不同的 active 优先。此前入口的 run-panel 和 unified 测试 hash 与上一已审 manifest 相同；Page 原断言只调整新来源标签，关键配置/URL/未知提交断言保留。

## 实际证据

- `ux-red.txt`：9 failed；`ux-u6-red.txt`：1 failed；`ux-step-read-red.txt`：1 failed。独立的测试语法失败文件不充当功能 RED。
- `ux-green.txt`：**7 files / 114 passed**，17.99s。manifest/报告记录 exit=0；这是受影响范围，不是全仓全套。
- `ux-typecheck.txt`：两项 tsc，无诊断；manifest/报告记录 exit=0。
- `ux-diffcheck.txt`：tracked=0；newComponent=1、newTest=1 是对空文件 no-index 差异返回值，无空白诊断，未误称为 0。`ux-new-whitespace.txt` 明确两新文件含 EOF 均 clean。
- `ux-build.txt`：157 modules，158ms，成功隔离输出 **web-ux**；manifest build=0。实际资产 **index-C_Fgd5BA.js / index-BbWzxk9X.css** 与 index.html 均已独立核 hash。

## Declined-to-judge

原生 details 的实际点击展开、手机/桌面宽高与滚动、侧栏拖拽和焦点体验由 root 浏览器验收；源码和 jsdom 不能代替该证据。正式 4450 发布资产及运行数据不变亦未在此复核。本报告未进行第二轮 AI 生成、不判断其教学质量；结构 PASS 与显示正确均不能证明教材有效或全课完成。新实验提示词与 UI 同时变化，不能将两轮内容差异归因于 UI。
