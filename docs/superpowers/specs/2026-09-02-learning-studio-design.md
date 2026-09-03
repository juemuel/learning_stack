# Learning Studio 第一版设计规范

日期：2026-09-02  
状态：设计审批通过  
状态补充（2026-09-03）：**冲突一律以 AI-first 新规范为准**（[2026-09-03-learning-studio-ai-first-version-runtime-design.md](./2026-09-03-learning-studio-ai-first-version-runtime-design.md)）；其 §13A 为明确差异表而非保证穷举；未冲突条款继续有效。

## 1. 背景

`learning_stack` 已包含 CFA、JLPT N5/N4、中华术数、OpenCV、量化和 Bitcoin 等 AI 辅助课程。当前课程主要由以下内容组成：

- 课程级 `course-state.json`
- 章节学习记录和总结 Markdown
- 独立生成的章节 HTML 与进度 HTML
- `ai-course-coach` skill 驱动的教学、确认、复习和记录流程

这套方式已经能生产课程，但推进学习仍依赖用户与 Agent 对话；课程之间也缺少统一入口、连续学习体验和可查询的学习记录。

Learning Studio 的第一版要把这些能力收拢成一个本地运行的学习应用，同时保留未来部署成网站、PWA 或 App，并进一步商业化的演进空间。

## 2. 已确认的核心决策

1. 第一版只在个人电脑上运行，通过本地 Web 页面使用。
2. 应用代码位于 `apps/learning-studio/`，课程内容仍归档在 `data/`，运行数据位于仓库根目录的 `.learning-studio/`。
3. 第一版采用模块化单体，但前后端通过 HTTP API 通信，避免把本地文件系统逻辑写入学习页面。
4. 产品顶层分为“学习 / 制作”两个工作区。
5. 课程内容和个人学习进度分离：发布内容使用可版本控制的文件，学习记录使用 SQLite。
6. 核心课程内容在发布前生成并审核；AI 只在按需解释、开放题评价、补充练习和制作流程中调用。
7. Activity 是有完整教学目的的学习段落，不是单个题目或单张 UI 卡片。
8. Question 独立存储，通过 QuestionBinding 绑定到 Activity，因此可以在章节、复习、错题和模拟测试中复用。
9. 章节学习默认采用响应式连续阅读布局；单题沉浸卡只用于复习、抽认和模拟测试。
10. 不同课程共享语义内容协议，但可以选择不同布局预设、主题和领域组件，不能被迫使用同一种视觉样式。

## 3. 产品目标

### 3.1 第一版目标

- 在一个页面看到所有课程、当前进度、今日任务和待复习内容。
- 点击课程即可查看章节地图，并从上次位置继续学习。
- 在章节中连续阅读知识内容，完成与 Activity 绑定的练习并获得反馈。
- 自动保存答题、Activity 完成、章节学习、复习和掌握记录。
- 在制作工作区导入现有课程、生成下一章、审核草稿、预览并发布。
- 兼容现有 `course-state.json`、Markdown 和 HTML，不要求先迁移全部旧内容。
- 具备桌面和 H5 响应式体验。

### 3.2 非目标

第一版不包含：

- 多用户注册、登录和权限系统
- 云端同步与跨设备同步
- 付费、订阅、订单和商业化运营后台
- 社区、排行榜、好友和社交功能
- 原生 iOS/Android 客户端
- 多人协作编辑
- 完整的拖拽式或 WYSIWYG 课程编辑器
- 课程市场和第三方创作者入驻
- 不经人工审核直接发布 AI 内容

## 4. 设计原则

### 4.1 学习优先

学习工作区只呈现学习需要的信息。制作、AI 任务和发布状态不会进入日常学习主导航。

### 4.2 发布内容稳定

AI 生成失败、应用重启或下一版正在生成，都不能破坏当前已发布课程。学习端始终读取一个明确的已发布 revision。

### 4.3 内容语义统一，视觉表达可变

系统统一的是 Course、Lesson、Activity、ContentBlock、Question 和 QuestionBinding 等语义，不是颜色、密度或页面风格。

### 4.4 交互替代对话命令

“继续学习”“再讲一次”“提交答案”“加入复习”“生成下一章”“发布”等高频行为必须由按钮和明确状态驱动。自然语言对话是补充能力，不是推进课程的唯一方式。

### 4.5 本地优先但不绑定本地实现

文件读取、SQLite 和 AI Provider 都位于服务端适配器之后。未来部署服务器时，学习页面和核心业务规则不需要重写。

## 5. 信息架构

### 5.1 顶层工作区

```text
Learning Studio
├── 学习
│   ├── 今日
│   ├── 课程
│   ├── 复习
│   └── 记录
└── 制作
    ├── 课程库
    ├── 草稿
    ├── 发布记录
    └── AI 任务
```

第一版仍是一个应用。双工作区是在信息架构上分离学习者和课程制作者角色，为未来拆分学员端和管理端保留边界。

### 5.2 学习工作区

#### 今日

- 继续上次学习
- 今日学习目标
- 到期复习任务
- 连续学习天数和本周学习时长
- 最近学习的课程

#### 课程

- 所有已导入课程
- 每门课程的当前章节、总体进度和下一动作
- 课程地图：未开始、学习中、待复习、已掌握

#### 复习

- 到期复习队列
- 错题重练
- 闭卷回忆
- 跨章节混合练习

#### 记录

- 学习日历
- 章节完成记录
- 答题与错题历史
- 复习结果与掌握变化
- AI 解释和开放题评价摘要

### 5.3 制作工作区

制作主页采用“课程地图流水线”：

```text
未生成 -> 生成中 -> 草稿 -> 待审核 -> 已发布
                                └-> 退回修改
```

用户可以一眼看到每章状态。点进章节后进入简化编辑与预览；新建课程时使用分步向导，但向导不是日常管理主页。

## 6. 学习体验

### 6.1 标准路径

```text
今日/课程 -> 课程地图 -> 章节 -> Activity -> 绑定练习
                                      -> 下一 Activity
章节完成 -> reviewing -> 闭卷复习 -> mastered / needs-review
```

系统恢复到上次未完成的 Activity，而不是只恢复到章节顶部。

### 6.2 Activity 的含义

Activity 是一个完整、有教学目的的学习段落，例如：

- 导学或故事
- 一个知识点及其例子
- 一组词汇或假名
- 一段情景对话
- 一个公式及推导
- 一个案例分析
- 一个代码实验
- 一个阶段总结

Activity 可以只有内容，也可以绑定一道或多道题。它不等于 Question，也不等于固定大小的 UI 卡片。

### 6.3 QuestionBinding 的呈现规则

绑定描述题目与 Activity 的归属，不要求题目和正文挤在同一个视觉卡片里。

1. 默认位置为 `activity-end`：先完成讲解、示例和小结，再进入练习。
2. `after-block` 仅用于需要立即回忆的微型题，例如假名辨认、公式代入或代码输出判断；必须提供 `anchorBlockId`。
3. 必做题不能放在桌面右侧工具栏。右栏只承载目录、进度、笔记和 AI 助教。
4. 必做题达到通过条件后，Activity 才能完成。
5. 可选题不阻塞推进，可以进入“稍后练习”。
6. 同一道 Question 可以脱离原 Activity，在复习、错题或模拟测试界面中以单题卡片重新出现。

### 6.4 减少无意义确认

不在每段正文后显示“我理解了，下一步”。

- 内容型 Activity：阅读到末尾后显示一次“继续”。
- 带必做题的 Activity：提交并达到通过条件后自动完成。
- 需要主观确认的总结或反思：使用明确的检查点操作。
- AI “换个讲法”不改变进度，除非用户随后完成原检查点。

## 7. 响应式章节布局

### 7.1 桌面端

桌面端保留原课程 HTML 中“章节工作簿”的优势：

- 主栏：章节内容、领域组件、Activity 小结和绑定练习
- 侧栏：章节目录、进度、笔记和按需 AI 助教
- 绑定练习在主栏中跟随所属 Activity，不出现在侧栏
- 章节可以连续滚动，不强制一屏一个 Activity

### 7.2 H5

H5 不是桌面双栏的等比缩小版：

- 使用单列阅读流
- 顶部显示返回、章节名和轻量 Activity 进度
- 章节目标使用更紧凑的标题区
- 目录改为可展开入口，不常驻占据宽度
- 侧栏笔记和 AI 助教改为抽屉或底部面板
- 当前主要操作固定在底部安全区域
- 练习选项全宽排列，避免横向压缩
- 桌面表格在手机上使用横向滚动或领域专用卡片布局
- Activity 之间使用页面分隔，不堆叠多层圆角卡片

### 7.3 建议断点

- `< 768px`：H5 单列模式
- `768px–1023px`：平板单列，目录使用抽屉
- `>= 1024px`：桌面主栏加工具侧栏

断点是实现默认值，最终应以内容是否发生拥挤为判断依据。

## 8. 课程视觉与内容渲染

### 8.1 三层渲染模型

```text
语义内容 -> 布局预设 -> 主题令牌 -> 最终页面
```

#### 语义内容

稳定表达教学含义，不包含任意页面 CSS。

基础 ContentBlock：

- heading
- prose
- list
- callout
- table
- image
- code
- formula
- quote
- divider
- summary

领域 ContentBlock：

- vocabulary-grid
- kana-grid
- dialogue-table
- grammar-pattern
- formula-example
- ethics-scenario
- case-study
- code-lab
- relationship-map

#### 布局预设

布局预设注册表可以保留以下方向：

- `workbook-two-column`：JLPT 等讲义/工作簿课程
- `exam-prep`：CFA 等公式、案例与考试训练课程
- `narrative`：中华术数等叙事、关系解释课程
- `code-lab`：OpenCV、Bitcoin、量化等技术实验课程
- `focused-practice`：复习、抽认和模拟测试

第一版实际实现范围收紧为三个预设：`workbook-two-column`、`focused-practice`，以及由第二门样本课程确定的 `exam-prep` 或 `code-lab`。其他名称属于后续扩展位，不计入第一版验收。

#### 主题令牌

每门课程可以配置：

- 主色、辅助色和状态色
- 字体族与标题比例
- 内容密度
- 标题区样式
- 边框、圆角和阴影
- 表格、代码块、公式和提示框样式

布局预设可以在课程级指定，并允许单个 Lesson 覆盖；主题默认在课程级确定。

### 8.2 自定义能力边界

新内容不能把任意 HTML/CSS 作为唯一 canonical source。课程特色应优先通过 ContentBlock、布局预设和主题令牌实现。

对于暂时无法结构化的旧页面，可以使用受限的 `legacy-html` 渲染器：

- 只读
- 沙箱隔离
- 不访问学习端运行时对象
- 不直接修改学习进度
- 明确标记为待迁移内容

## 9. 内容数据模型

### 9.1 聚合关系

```text
Course
└── Module[]
    └── Lesson[]
        └── Activity[]
            ├── ContentBlock[]
            └── QuestionBinding[] -> Question
```

### 9.2 Activity 示例

```json
{
  "id": "jlpt-n5-v1-activity-1",
  "lessonId": "jlpt-n5-v1",
  "title": "先把 N5 看成一张地图",
  "kind": "concept",
  "contentBlocks": [
    { "id": "intro", "type": "prose", "content": "..." },
    { "id": "map", "type": "list", "items": ["假名", "词汇", "语法"] },
    { "id": "takeaway", "type": "summary", "content": "..." }
  ],
  "questionBindings": [
    {
      "id": "jlpt-n5-v1-a1-binding-1",
      "questionId": "jlpt-n5-q-v1-001",
      "placement": "activity-end",
      "required": true,
      "order": 1,
      "passingRule": { "type": "correct" }
    }
  ],
  "completionPolicy": "required-questions"
}
```

### 9.3 Question 示例

```json
{
  "id": "jlpt-n5-q-v1-001",
  "type": "single-choice",
  "prompt": "「わたし は がくせい です」最接近哪个意思？",
  "choices": [
    { "id": "a", "text": "我是老师" },
    { "id": "b", "text": "我是学生" },
    { "id": "c", "text": "我学习日语" }
  ],
  "answer": { "choiceId": "b" },
  "feedback": {
    "correct": "...",
    "incorrect": "..."
  },
  "knowledgePointIds": ["jp-particle-wa", "jp-copula-desu"],
  "reviewable": true
}
```

支持的第一版题型：

- single-choice
- multiple-choice
- short-answer
- self-check
- recall-prompt

开放题通过 `evaluationPolicy` 明确评价方式：

- `rule`：规则判定
- `ai-assisted`：AI 评价，失败时进入待评队列或转为 self-check
- `self-check`：用户按 rubric 自检
- `ai-required`：必须等待 AI 评价，仅允许用于不阻塞 Activity 的可选题

必做题不能仅依赖 `ai-required`。AI 不可用时，系统必须采用题目声明的排队待评、规则判定或 self-check 降级规则，不能永久阻塞 Activity。AI 返回结构化评分、依据和改进建议，但不能直接改写用户历史答案。

### 9.4 稳定标识

Course、Lesson、Activity、ContentBlock、QuestionBinding 和 Question 都使用稳定 ID。学习记录只引用稳定 ID，不引用显示标题、文件路径或数组下标。发布新 revision 时，未改变语义的对象保留 ID。

QuestionBinding 的稳定 ID 用于区分同一道 Question 在不同 Activity、位置和完成规则下的使用。章节学习中的每次 attempt 必须记录：

- `questionId`
- `bindingId`
- `activityId`
- `lessonId`
- `contentRevisionId`
- `mode`：`lesson`、`review`、`wrong-answer` 或 `mock`

从复习队列发起的 attempt 还要记录 `reviewItemId`，并保留生成该复习项的原始 `bindingId`。这样题目复用不会混淆 Activity 完成度、版本规则或统计来源。

### 9.5 学习端内容隔离

内容服务必须区分内部/制作 DTO 与学习 DTO。学习端获取 Lesson 和 Question 时不得返回：

- 正确答案
- 评分 rubric 的判定细节
- 未提交前的完整反馈
- 只供制作端使用的生成提示和审核信息

答案和评分只能在服务端判定。attempt API 在提交后返回该次作答允许展示的结果、反馈和后续动作，不能依靠前端隐藏答案字段。

## 10. 内容生成与发布生命周期

### 10.1 生成发生的位置

核心课程数据在制作工作区生成，而不是在学习页面临时生成：

```text
课程大纲 + 教学规范 + 已发布前置内容
                -> AI 生成任务
                -> 结构化草稿
                -> Schema 校验
                -> 人工审核/修改
                -> 预览
                -> 发布 revision
                -> 学习端可见
```

学习时调用 AI 的场景仅包括：

- 换个讲法
- 评价开放题
- 生成额外练习
- 对当前知识点追问

这些响应默认记录为学习交互，不自动写回已发布课程。

### 10.2 发布规则

- AI 生成只能创建或更新草稿，不能直接发布。
- 发布前必须通过内容 Schema 校验。
- 发布生成不可变 revision，并原子更新当前发布指针。
- 发布失败时继续提供上一 revision。
- 可以回滚到上一已发布 revision。
- 学习中的用户继续使用进入章节时的 revision，重新进入后再采用新版，避免页面中途变化。
- 创建 LearningSession 时固定 `contentRevisionId`；章节读取、作答、Activity 完成和断点恢复都必须使用该 revision。
- 被 LearningSession、attempt 或学习历史引用的 revision 不得物理删除，只能停止新会话使用。

### 10.3 AI 任务状态

```text
queued -> running -> succeeded
                  -> failed -> retrying
queued/running -> cancelled
```

任务记录输入摘要、模型配置、结果位置、错误信息和重试次数，但不在日志中保存密钥。

## 11. 旧课程导入与迁移

第一版使用渐进迁移，不修改原文件：

### 阶段一：建立课程索引

- 扫描 `data/**/docs/course-state.json`
- 识别课程、章节、状态和现有 HTML/Markdown
- 将 `completed`、`current`、`version-completed` 等旧值映射为规范状态
- 无法识别的字段保留在导入报告中，不静默丢弃

### 阶段二：保留原始视图

- 原章节 HTML 可通过 `legacy-html` 只读打开
- 原始 Markdown 和 HTML 继续作为审计与迁移依据
- 导入过程不覆盖原课程文件
- 第一版对 legacy HTML 只记录打开、阅读时长和用户手动标记完成；内嵌旧题目不能直接写入结构化答题或 Activity 进度
- 需要细粒度题目、错题和掌握记录的章节必须先转换为结构化 Lesson

### 阶段三：结构化转换

- 自动提取标题、段落、列表、表格、代码和常见领域块
- 将可识别练习转换为 Question，并通过 QuestionBinding 放入对应 Activity
- 生成迁移草稿，由用户预览和确认后发布
- 无法可靠识别的片段保留为 legacy block，并在制作端标记

七门现有课程应各有至少一个导入夹具和回归测试。

## 12. 进度与掌握模型

### 12.1 内容状态

课程制作状态：

```text
uncreated -> generating -> draft -> in-review -> published
                                      └-> changes-requested -> draft
```

### 12.2 学习状态

规范学习状态：

```text
not-started -> in-progress -> reviewing -> mastered
                               └-> needs-review -> reviewing
```

- Lesson 完成教学和课内练习后进入 `reviewing`，不直接进入 `mastered`。
- 闭卷回忆通过后进入 `mastered`。
- 复习暴露明显缺口时进入 `needs-review`。
- Course 进度由 Lesson 状态计算，不使用一个可独立漂移的手工百分比。

### 12.3 SQLite 记录

SQLite 至少保存：

- learning_sessions
- activity_progress
- lesson_progress
- question_attempts
- review_items
- review_attempts
- ai_interactions
- content_revision_views
- app_events

运行数据位于 `.learning-studio/`，不写入 `data/` 中的发布课程包。

`learning_sessions` 必须包含固定的 `contentRevisionId`。同一会话中的内容读取、attempt 和完成记录都引用该 revision；恢复会话时不能静默切换到最新发布版本。

## 13. 技术架构

### 13.1 总体结构

```text
Responsive Web UI
       |
    HTTP API
       |
Application Services
  |        |         |
Content  Learning   Authoring
Service  Service    Service
  |        |         |
File      SQLite    Job Runner
Content             |
Repository        AI Gateway
```

第一版是一个进程内的模块化单体；模块只能通过公开接口通信，不能跨模块直接访问表或文件。

### 13.2 建议目录

```text
apps/learning-studio/
├── web/                 # 学习与制作界面
├── server/              # HTTP API 和本地启动入口
├── modules/
│   ├── catalog/         # 课程发现和导入
│   ├── content/         # 发布内容读取与校验
│   ├── learning/        # 会话、进度、答题、复习
│   ├── authoring/       # 草稿、审核、预览、发布
│   ├── ai/              # AI Gateway 与任务队列
│   └── history/         # 学习记录查询
├── shared/              # Schema、ID、错误和公共协议
└── tests/
```

发布课程内容继续位于 `data/`。草稿、任务中间结果、数据库和日志位于 `.learning-studio/`。

### 13.3 核心边界

#### ContentRepository

- 列出课程和发布 revision
- 读取 Course、Lesson、Activity 和 Question
- 校验内容包
- 解析布局预设和主题
- 不保存个人进度

#### LearningRepository

- 保存 Activity、Lesson、答题和复习记录
- 提供事务和幂等写入
- 不读取原始课程文件

#### AuthoringService

- 管理导入、草稿、校验、预览、发布和回滚
- 发布成功后通知 ContentRepository 刷新索引

#### AIGateway

- 隔离模型厂商、密钥和 SDK
- 接受结构化请求并返回结构化结果
- 支持生成、解释、开放题评价和补充练习
- 测试使用 fake gateway，不调用真实服务

#### JobRunner

- 运行耗时 AI 任务
- 持久化任务状态
- 支持安全重试和取消
- 应用重启后恢复 queued/running 任务为可重试状态

## 14. HTTP API 边界

第一版建议 API：

```text
GET  /api/courses
GET  /api/courses/:courseId
GET  /api/lessons/:lessonId
GET  /api/lessons/:lessonId/resume

POST /api/learning/sessions
POST /api/learning/activities/:activityId/complete
POST /api/learning/question-bindings/:bindingId/attempts
GET  /api/learning/reviews
POST /api/learning/review-items/:reviewItemId/attempts
GET  /api/learning/history

POST /api/ai/explanations
POST /api/ai/evaluations
POST /api/ai/extra-practice

POST /api/authoring/imports
GET  /api/authoring/courses/:courseId/pipeline
POST /api/authoring/jobs
GET  /api/authoring/jobs/:jobId
POST /api/authoring/lessons/:lessonId/validate
POST /api/authoring/lessons/:lessonId/publish
POST /api/authoring/lessons/:lessonId/rollback
```

章节 attempt 请求必须携带 `learningSessionId`；服务端从会话解析并校验 `lessonId`、`activityId` 和 `contentRevisionId`，拒绝 Binding、会话和 revision 不匹配的提交。所有写入 API 使用客户端请求 ID 或业务幂等键，防止双击和重试产生重复进度或重复发布。

## 15. 错误处理与恢复

### 15.1 学习端

- 提交答案失败：保留当前选择，显示可重试状态。
- 进度保存失败：本地暂存操作，恢复连接后重放；不能假装保存成功。
- AI 解释失败：显示普通课程内容和重试入口，不阻塞学习。
- 固定 revision 缺失：停止恢复该会话并显示受控恢复提示；保留旧学习记录，由用户明确选择“以当前版本重新开始”。不能把旧 attempt 静默套用到其他 revision。

### 15.2 制作端

- 导入失败：生成逐项报告，不修改源文件。
- AI 生成失败：保留已有草稿和上一发布版本。
- Schema 校验失败：定位到具体 Lesson、Activity、Block 或 Question。
- 发布失败：不移动发布指针。
- 应用异常退出：草稿、任务和数据库事务可以恢复或安全重试。

### 15.3 日志

日志包含时间、模块、操作、稳定对象 ID、结果和错误码。不得记录 API 密钥、完整隐私输入或不必要的 AI 原始上下文。

## 16. 第一版验收范围

### 16.1 必须完成

- 本地一键启动
- 学习/制作双工作区
- 课程总览和课程地图
- 响应式章节学习页面
- Activity 内容与 QuestionBinding 渲染
- 选择题、简答题、自检和回忆题
- Activity/章节进度自动保存与恢复
- 待复习队列、错题和学习历史
- 现有七门课程扫描与导入报告
- 原 HTML 只读访问
- 结构化课程草稿的生成、审核、预览和发布
- AI 解释、开放题评价和补充练习
- 发布 revision 与回滚
- SQLite 数据备份和恢复说明

### 16.2 可以延后

- 自动将所有旧 HTML 完美转换为结构化内容
- 可视化拖拽编辑器
- 高级统计与学习算法个性化
- 音频录制、语音识别和口语评分
- 推送通知
- 云部署和移动端打包

## 17. 测试策略

### 17.1 单元测试

- 内容 Schema 和状态转换
- QuestionBinding 排序、通过条件和完成规则
- 课程进度计算
- 复习调度
- 旧状态映射
- 发布 revision 指针切换

### 17.2 集成测试

- 文件 ContentRepository
- SQLite LearningRepository
- 七门现有课程导入
- 草稿校验、发布和回滚
- 应用重启后的会话与任务恢复
- fake AI Gateway 的成功、超时和失败响应

### 17.3 用户流程测试

- 打开今日页并继续上次学习
- 阅读 Activity、完成绑定题并进入下一段
- 答错后查看反馈并加入复习
- 完成章节后进入 reviewing
- 完成闭卷回忆并更新掌握状态
- 生成课程草稿、审核、预览并发布

### 17.4 响应式与可访问性测试

至少验证 390px、768px 和 1280px：

- 无横向溢出和文字/按钮挤压
- 练习选项和底部操作可触达
- 桌面工具侧栏在 H5 正确转为抽屉
- 键盘可以完成主要学习路径
- 焦点状态清晰
- 颜色不是唯一的状态表达方式
- 标题、列表、表格和表单具有正确语义

## 18. 演进路径

### 阶段一：本地单用户

文件课程包 + SQLite + 本地 HTTP 服务。

### 阶段二：个人云端

将 ContentRepository 切换到对象存储或数据库，将 LearningRepository 切换到服务器数据库，加入账号和同步；Web UI 保持 API 不变。

### 阶段三：商业化平台

在现有边界上增加组织、角色、课程授权、订阅、支付、内容审核和运营能力。制作工作区演化为创作者/管理端，学习工作区演化为学员端。

### 阶段四：App

优先使用成熟 Web/PWA 验证学习体验；需要原生能力时再使用移动壳或原生客户端复用 HTTP API 和内容协议。

## 19. 成功标准

第一版达到以下结果即视为成功：

1. 用户无需与 Agent 对话即可从课程列表进入并完成一次完整 Activity。
2. 重启应用后能恢复到上次未完成位置，答题和复习记录不丢失。
3. 七门现有课程都能被发现并生成可理解的导入报告，原文件不被覆盖。
4. 至少一门课程完成从结构化草稿、审核、预览到发布的完整制作闭环。
5. 同一道题可以在所属 Activity 和复习界面复用。
6. JLPT 类课程在桌面保持工作簿信息密度，在 H5 保持清晰的单列阅读和答题体验。
7. AI 服务不可用时，已发布课程仍可学习，普通进度仍可保存。
8. 新增 AI Provider、内容存储或远程数据库时，不需要重写学习界面和核心领域模型。

## 20. 实施前固定约束

- 不在第一版扩展为多用户 SaaS。
- 不先重写七门课程；先完成导入、兼容和一个代表性课程的结构化迁移。
- JLPT N5 V1 作为首个端到端示范章节，用于验证工作簿布局、Activity 绑定练习和 H5 响应式行为。
- CFA 或量化课程作为第二个差异化样本，用于验证公式/案例或代码实验布局，而不是复制 JLPT 主题。
- 任何 AI 生成结果必须经过 Schema 校验和人工发布。
- 正式实现开始前，先依据本规范编写分阶段实施计划。

## 21. 建议交付顺序

第一版按可独立验收的垂直切片交付：

1. **基础骨架与只读导入**：本地启动、HTTP API、课程发现、状态映射、原 HTML 只读打开。
2. **学习最小闭环**：以 JLPT N5 V1 为样本，实现结构化 Lesson、Activity、QuestionBinding、答题和断点恢复。
3. **响应式与复习闭环**：完成 H5/桌面布局、错题、reviewing、闭卷回忆、mastered 和学习记录。
4. **制作与发布闭环**：课程流水线、草稿校验、预览、revision 发布和回滚。
5. **AI 增强与第二课程样本**：接入 AI Gateway，完成换个讲法、开放题评价、补充练习，并用 CFA 或量化课程验证不同布局预设。
6. **可靠性收尾**：导入七门课程、备份恢复、错误恢复、响应式与可访问性测试。

每个切片结束时都必须保持应用可启动、已有学习数据可迁移，并通过该切片的端到端验收后再进入下一切片。
