# 归档前端实施结果

状态：实现与专项回归完成，待独立审阅。没有构建、部署、重启、调用 AI、浏览器或写运行数据。

设计/计划通过后按已读取的 TDD 技能实施。范围只有两个产品 web 文件：`src/web/api/workbench-library-client.ts`、`src/web/components/WorkbenchLibrary.tsx`。新增 `tests/web/workbench-archive.test.tsx`、`tests/web/workbench-archive-client.test.ts`；原 `workbench-library.test.tsx` 只将相关课程查询的精确断言加入 archive:'all'。没有编辑 shared/backend、PromptFlowRunPanel、CSS 或提示词配置。

客户端 records 保留 corrupt archived:null，旧缺字段默认 false/null。真实客户端支持 PUT /flows/:id/archive，boolean body，并校验返回身份和目标状态；HTTP/格式错误显式拒绝。archive 方法在注入接口可选，旧 mocks 与旧无能力客户端不被迫实现写接口。

记录库默认 active 范围，新增未归档/已归档/全部范围选择。请求附 archive 值，列表过期响应继续通过原 token/AbortController 隔离，分页仍绑定当前筛选。相关课程入口切 all，保留对主区/working/next/inflight 的隔离。

卡片归档/恢复按钮只对支持能力、可读且终态记录启用。queued/running/unavailable 禁用；corrupt null 显示“归档状态不可确认”，不猜成 active。全局单写 pending ref 阻止重复请求，显示忙碌状态；失败明确保留原 flowId+target 与重试，切筛选不改变重试身份。成功只重读当前记录库，不调用主区选择/课程创建回调。卸载令 mutation token 失效；StrictMode effect setup 恢复 mounted。沿用现有卡片/button 样式，不改变画布预算。

## 验证

实际 cwd：`C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`，Node：`D:/Dev/runtimes/node/current/node.exe`。

- RED：先运行两份新增行为测试，10 failed/10 total，日志 red.log；失败来自尚无范围、归档按钮与 client.archive，未写产品前执行。
- 初版 GREEN：两新测试与 library/client/navigation，26/26，5 files，green-initial.log。
- 最终 GREEN：补充 StrictMode+晚到 mutation 只重读当前筛选、卸载不额外 GET，运行以下相关 9 files，**81/81 exit 0**，green.log：

```text
vitest run tests/web/workbench-archive.test.tsx tests/web/workbench-archive-client.test.ts tests/web/workbench-library.test.tsx tests/web/workbench-library-client.test.ts tests/web/workbench-navigation.test.tsx tests/web/workbench-selected-terminal.test.tsx tests/web/workbench-source-input.test.tsx tests/web/prompt-workbench-unified.test.tsx tests/web/prompt-flow-run-panel.test.tsx
```

- `tsc --noEmit` **exit 0，无诊断**，typecheck.log。曾误用不存在的 tsconfig.web.json，立即检查 package scripts 改用真实默认 tsconfig，初次 TS5058 保存于 web-tsc.log，不冒称初次通过。

前端类型检查在 backend 写入 archive optional shared DTO 后执行，没有自行修改共享类型。服务端类型/后端行为由另一个实施者负责；这里不冒称独立运行后端或全仓测试。

## 证据及剩余项

before/after 保留五个范围文件（两新文件 before 不存在）；manifest.json 保存准确 SHA256，actual C 与 after 五份一致。changes.diff 保存 no-index 完整变化（diff 有变 exit1 是正常）；implement.mjs 保存从 before 构造 staged 的脚本，snapshot.mjs 保存只读当前 C→D 快照过程。C 写入使用 exact scoped escalated Copy-Item，仅上述五文件。

React 检查：mutation refs 防双写、独立请求身份、StrictMode setup/cleanup、卸载 guard、旧列表 token 保留；按钮 disabled 与范围 label 可访问；归档纯记录库 mutation，不新增 formal 学习状态。没有多个 TSX 产品组件更改，未引入库或样式框架。

下一步独立审阅、根代理统一 build/deploy、真实终态归档/恢复与原 runtime hashes 保护验收。当前没有实页截图或部署结果，不能把组件测试称为真实操作验收。
