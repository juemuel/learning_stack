# 自然语言课程入口：独立源码审阅

**Spec PASS；Code Quality PASS。未发现 critical / important 阻塞。** 本结论适用于本次入口改动；允许进入原生浏览器和真实 AI 流程验收，不代表两轮课程生成或最终教材已经验收完成。

## 冻结身份与范围

独立核对 `final-source-hashes.json` SHA256：**640DBE2292FE9C9285AEB8F960BD269FAE516B58C2E4019D7B7B879AA5A8FFA7**。其中全部 **5** 个源码/测试文件及 **3** 个隔离构建文件均与实际文件匹配。HEAD 为 **17c74e51234640799b26c274b186c045f066cf93**，与 manifest 一致。

实际 diff 仅涉及 `PromptFlowRunPanel.tsx`、`styles.css` 和三份现有 web 测试；未涉及后端、共享 DTO、API client、生产提示词、依赖、Page 控制器或流程投影。源码根目录为 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`。Owner 已声明 ALL SOURCE STOP。

## 审阅结论与行证据

- **可见入口及原句映射：** `src/web/components/PromptFlowRunPanel.tsx:185` 将输入框置于高级折叠外；`:146`–`:149` 仅以 trim 判空，将原始 userBrief 原样写入 `seed.seed`，references 为空、source 为 user、draftRevision 为 0，并向已有 API 发送 `contextSource:custom`。形状符合现有 course-contract 自定义上下文验证，不注入教学资料或额外 AI 步骤。
- **空白无外呼：** input() 在预览客户端调用和新 start 请求之前抛出中文错误；不会在请求后才校验，也不会落回示例。新测试 `tests/web/prompt-flow-run-panel.test.tsx:181` 明确检查 start 和 preview 均未调用。
- **迟到预览：** `:83`–`:86` 将输入模式、原句、起点、分支及既有配置纳入签名；`:195` 保留 generation、mounted、当前签名及响应起点/分支检查。修改文本会清除已接受旧预览，迟到旧结果无法重新显示。对应回归在测试 `:189`。
- **切换安全：** simple 仅适用于 adaptive-activity/course-contract；`:192`–`:194` 离开该起点/分支后明确显示 example 来源并移除 simple 选项，`:146` 仍有输入层防御。userBrief 保持独立状态，切回后可以恢复，既有高级 JSON 未被覆盖。测试 `:184` 检查其他起点不发送 startContext，并验证高级 JSON 原样发送。
- **冻结重确认：** `:164` 在调用 input() 之前优先取 unknown 的原 intent，因此清空原句或改变起点不会改变原 key/body，也不会被新的空白校验阻断。既有克隆、单次提交锁、generation/target guard 和 query 合并路径未改变。测试 `:192` 比较两次完整提交 payload 相等并核对原句。
- **范围与来源：** `:186` 保留此前 U1 的实际下一次范围/冻结确认显示；`:189` 明确只到目标版本路线及首个活动、不生成全部活动、不自动发布。simple、example、custom 来源在设置摘要与选项中区分，传入服务端的 simple 记录正确标记为 custom/user。历史图与冻结记录仍由既有 visibleRun 控制。
- **样式与旧能力：** CSS 仅增加带 flow-run-panel 作用域的输入间距和最小高度/字体，两条规则不修改画布、侧栏、对话框或移动端布局机制。safeOps、配置 CAS、独立试跑和前后比较的产品实现均未修改。

新增五项入口测试覆盖默认可见输入及包含空格/换行的原句、空白无外呼、起点/分支和高级 JSON、迟到/过期预览、unknown 原输入重试。三份原测试的适配通过辅助函数仅在 simple 时显式选择 example；custom 场景不会被强制改回示例。原有幂等、双 ID/无关 query、迟到响应、冻结配置、独立节点选择、失败详情等关键断言保留。

## 检查过的真实证据

- `user-course-red.txt`：新增用例 **5 failed / 30 skipped**，exit=1。
- `user-course-green.txt`：**3 files / 76 passed**，12.70s；这是相关控制器范围，未称为全套测试。
- `user-course-typecheck.txt`：两项 tsc 命令，无错误输出；`user-course-diffcheck.txt` 仅有行尾提示。manifest 及 owner 报告记录两者 exit=0。
- `user-course-build.txt`：156 modules，169ms，成功输出至 **web-u1**。manifest 记录 build=0。实际 index.html、**index-BkKfYWSZ.js**、**index-D9mVp-Ak.css** 的 hash 均已核对。

审阅者没有重复运行测试/typecheck/build，没有修改源码/index/HEAD、重启服务、调用 AI 或派生代理；仅写本审查文件。日志与退出状态的来源如上区分记录。

## Declined-to-judge

- 原生浏览器的移动端高度、可见性、滚动、键盘焦点和真实操作顺畅度：需要 root 的页面操作/截图，静态源码与 jsdom 不足以证明。
- 两轮真实课程/活动生成、每步产物来源与耗时、教材内容质量：本审阅没有 AI 请求，不把测试 fixture 当成真实输出。
- 正式课程和 accepted 配置的运行前后不变、服务更新与发布资产身份：由 root 的运行与发布证据验证；本次只核对隔离构建产物。

未发现需先修复再启动第一轮真实体验的源码阻塞。后续真实体验产生的新问题应按既定有界修复、审阅、复跑流程处理。
