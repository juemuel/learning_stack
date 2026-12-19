# AI 提示词工作台：前端现状与最小交互建议

日期：2026-10-09。调查基线：managed worktree HEAD 0f432042。本记录仅调查与建议，没有修改产品代码、调用 AI 或修改课程运行数据。

## 可复用的现状

| 范围 | 现有实现 | 工作台可复用 | 需注意 |
| --- | --- | --- | --- |
| 管理导航 | `src/web/app/App.tsx` 的学习/制作顶栏、制作侧栏、React Router | 在制作侧栏与课程库操作区增加全局“AI 提示词”入口，建议地址 `/author/prompts` | 提示词是系统配置，不挂到单个 course 的编辑地址；旧制作入口维持 |
| 课程管理列表 | `AuthoringCoursesPage.tsx` | 页面标题、说明、链接按钮、loading/error/status 文案模式 | 不把提示词配置混成课程行，不触发创建课程 |
| 草稿编辑 | `CourseMapEditorPage.tsx` | 独立 working/draft、dirty/saving 状态、明确保存按钮、版本冲突提示、只在点击保存时 PUT | 该页面不是可连线图形编辑器，不能直接复用其模块增删行为 |
| AI 设计确认 | `CourseContractPage.tsx`、`SyllabusCoursePage.tsx` | 草稿与已启用状态区分、并发 expected revision、动作忙态、同动作幂等 key、友好 API 错误 | 现有“接受设计/激活大纲”会实际调用生成，工作台保存/启用不能复用那些动作 |
| typed HTTP | `api/syllabus-client.ts`、`api/authoring-client.ts` | 新建专用 `prompt-client.ts`，typed DTO，ApiError，统一 JSON 头和 encodeURIComponent | 不扩充 SyllabusClient 来混合配置职责；预览需独立无 AI 方法 |
| 样式 | `styles.css` CSS 变量、.button/.secondary、.error-panel/.muted、输入框、响应式壳 | 固定流程图用语义 HTML 按钮与 CSS 箭头，详情面板用现有表单风格；无需新增图形依赖 | .content 默认 max-width 1024px；工作台两列应在窄屏改一列；图不能占满屏挤走编辑器 |
| 测试 | `tests/web/App.test.tsx`、client tests、page tests、real HTTP page tests | Vitest/jsdom、Testing Library/userEvent、注入 typed client、fetch 调用数检查、真实 HTTP fixture | 编辑输入不能自动调用 AI；必须测 stale/conflict、不丢输入、未保存内容不启用 |

当前依赖只有 React、React Router、Fastify、Zod 等，没有 React Flow/图形编辑库。固定节点阅读与选择不需要加入新库。

## 推荐交互

1. 页面顶部显示配置名称、当前生效 revision、已保存草稿 revision，以及“未保存修改”标识。说明适用范围与启用后影响的新生成请求；历史已发布正文不重写。
2. 首屏固定节点图按真实调用顺序展示阶段与分支。采用几组清楚的流程轨道，而非一张无限画布：课程设计→大纲；版本内容或逐活动规划→活动初稿→教学编辑→条件检查题核对。节点名、调用次数、条件分支必须由后端真实 registry 描述，不在 UI 手写第二份流程事实。
3. 节点本身是可键盘聚焦的 button，选中后右侧显示节点名称、用途、触发条件、输入来源、输出类型、真实模板文件/片段标识。选中节点不会发生成请求。禁止新增节点、拖动重排或任意连线改变真实 pipeline。
4. 区分“可编辑提示词片段”和“代码固定约束”。前者有 label+textarea 与字符统计，后者可折叠只读展示输出 schema、身份绑定、保护段、选择条件和实际组装顺序。不要把不可编辑约束伪装成可修改文本，也不要隐藏其优先级。
5. 本地输入先只更新 working state；显式“预览实际请求”使用专用无 AI 预览 API。显示所选节点、使用的草稿/已生效 revision、输入 context 来源和最终 system/user 请求文本。若 context 不完整或前置 AI 结果缺失，明确标“示例上下文/缺失字段”，不能声称来自当前课程真实运行。可同时对照生效模板与编辑内容请求差异。
6. Context 选择允许后端提供固定示例，或用户显式选择课程/版本读取经过支持的上下文。只 GET 可读上下文，禁止 preview 调用 generate/session/continue 或写入课程。编辑器默认固定示例，可避免无意读取用户教材。真实 provider 请求预览需脱敏，不显示 auth token、.env 或带凭证 endpoint。
7. “保存草稿”验证并持久化当前可编辑片段，携带 expectedDraftRevision。保存失败保留输入。409 冲突提示重新加载并提供复制当前编辑内容，不静默覆盖另一窗口。
8. “启用已保存草稿”仅在不存在未保存内容、草稿有效且 revision 已知时可点；明确将启用的 revision。启用失败不显示成功，不触发任何课程生成。启用后刷新当前指针与草稿，提示下一次正常创作请求使用该 revision。
9. “恢复”需拆清：`撤销未保存修改`（恢复最近保存草稿，纯本地）；`恢复内置默认`（创建/保存新的默认草稿，尚未生效）；`恢复历史配置`（选 revision 生成草稿，再显式启用）。不把删除配置、覆盖当前生效文件称为恢复。
10. 已保存草稿若与生效一致，禁用无变化保存/启用操作；请求忙态禁用并行写动作；切节点不丢当前 working 编辑。窄屏先图再详情，保留同一选择与草稿状态。

## 最小 typed API 需求（待设计定稿）

- GET 工作台概览：真实节点 registry、不可变连接/条件、当前生效配置、草稿和版本信息。
- PUT 草稿：expected revision + 允许编辑的片段，不接受任意节点/edge/provider 变更。
- POST 请求预览：明确“纯组装”，输入 selected node + working 片段 + 可用 context，返回脱敏 system/user、来源和缺失说明；零 gateway 调用、零课程写入。
- POST 启用：expected current revision + expected saved draft revision；只更新配置指针。
- POST 恢复默认/历史为草稿：固定合法 revision，乐观锁；不直接启用。

若实现采用同一模板文件只存 active 而无 draft，UI 不应声称“已保存草稿”。建议设计先明确 immutable revision、draft、active 指针与 job 冻结模板版本的语义，再锁定页面 DTO。

## 必要验收

- 页面进入、节点选择、文本输入、预览均零 AI gateway 调用、零课程/session/生成 mutations。
- 节点完整反映真实链路与条件，既有正常 pipeline 调用数不变；无法通过 UI 操作修改连线/条件/身份约束。
- 最终请求预览与正式 builder 输出一致，code constraints 与 context 缺失可见，不假冒实际历史请求。
- working/draft/active 三态明确；保存冲突不丢输入；启用只能消费已保存草稿；恢复生成草稿后须启用；失败不假成功。
- App 导航、typed client URL/body、键盘节点选择、桌面/手机布局、无秘密数据展示、现有课程制作学习路由无回归。
