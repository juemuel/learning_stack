# 工作台记录库与渐进检查点阶段验收

状态：**三项功能完成，新四题活动已通过独立教学审阅并正式发布，最终独立证据审阅PASS，可验收**。审阅见[final-review.md](final-review.md)。本轮验收针对当前单期PV/FV活动与工作台往返功能，不代表整个v2或所有主题已达到原HTML质量。

## 已完成的功能和验证

- 工作台持久创作记录分页、搜索/状态筛选、所有现有课程入口及来源相关记录；多发布、pending、missing、unknown与损坏issues分别显示。GET只读，无AI/发布恢复，摘要无raw/幂等key；正式返回来自可信origin。无历史节点记录的旧课程不补造trace，不可承接课程仅查看。
- 当前查看记录、下次需求、inflight及unknown原key/body独立。输入/配置覆盖面板不挤主画布，节点侧栏和折叠JSON可达；终态库摘要自动刷新，来源记录显示本地创建时间，缺失/非法时间明确未知。
- 普通新教学默认3–4渐进题，契约、允许题型和整版剩余预算优先。起草/编辑形成题组；复核保留题量/ID/顺序/绑定，不新增AI评分。旧一题教材不重写。
- 后端专项17/17、兼容60/60；完整前端364/364，后续状态隔离55/55、终态刷新51/51、时间显示19/19。第四轮通用prompt兼容33/33。机械标签补充作者回归206/206、独立专项38/38及server tsc通过，独立审阅mechanical-kp-code-review.md PASS。数字不合并相加冒称一套独立测试。
- 前后端tsc和Vite构建通过。frontend-round3/source-manifest.json实际/after一致；构建三个资产及SHA见build-manifest.json，日期实页见deployment-round4/browser.txt，自动终态见terminal-round3-auto-refresh.txt。部署round5精确idle重启已加载机械标签后端；构建仍有既有单JS包>500kB提示。

## 布局实测

| 方法与浏览器视口 | 画布高度 | 高度占比 | 横向溢出 |
|---|---:|---:|---|
| 原生主浏览器1280×720 | 505px | 70.14% | 未发现 |
| 同源实际应用iframe1280×800 | 585px | 73.13% | 无 |
| 同源实际应用iframe1440×900 | 685px | 76.11% | 无 |
| 同源实际应用iframe520×800 | 585px | 73.13% | 无 |

iframe未冒充OS窗口调整。主浏览器输入/配置打开仍505px；原页面只有89.81px且推出首屏。layout-before/after/input-open/config-open.json、layout-viewports.json留存原测量。

## 当前配置与数据保护

正式active：`3088f7137f169ad904a3480ee75f681b52b7e477b8a9189f6d671d68a2cd9828`。
通用compact草稿基线：`ce6d53aef56c846b32fbcde529d50c8a0661c3f99fb9b82385ca2edc2cecdaf7`。
当前实验草稿：`7efa0dc9ad4afabdf17c422d0c51e1546b2ed74d24364d6fa50f3c91443fd74a`。

editor-feedback-verification.json证明实验仅改activity-editor.system.guidance、active不变，compact-v1及其它字段/schema不变。此前通用迁移只改三个guidance，active legacy/草稿compact各自保留；CAS保护原revision。旧成功flow完整snapshot深等归档，原prompt hash仍3c88ef...。第四轮新增规则通过保存active/draft显式迁移；该轮未更新内置defaults，恢复内置默认不应被说成含最新规则。

after-mechanical-kp-deploy-runtime-diff.json原learning/adaptive/syllabus基线74文件changed=[]、added=[]。没有覆盖原正式教材/学习进度；未通过的新候选均未发布。assessment只见edited/冻结要求，不独立持有原brief，由上游内容携带场景。

机械适配只将非法非空knowledgePointIds标签可逆UTF8hex编码，合法ID保持、payload全扫描碰撞拒绝；原文raw、精确path/from/to审计及旧missing-flag规则保留，500事件合计上限、raw-first/wx失败即停。没有改变题目/绑定/选项ID、正文、答案或gate。保证限定当前opaque标签和payload碰撞范围；未来registry/mastery升级须namespace，不能凭prefix解码任意合法历史ID。结构成功仍不代表教学成功。

## 真实样本与未通过原因

耗时来自各flow目录run.json，以下终态均保留原raw/请求/产物，未手写修补。中文示例使用买菜/做饭或厨房烧水的普通一句需求；CFA示例使用零花钱/最简单复利。高级JSON由系统准备。

| flow短ID（目录含完整UUID） | 实际调用/耗时 | 结果及证据 |
|---|---|---|
| ee5290ab | 4 / 210.177秒 | gate失败：解释短答accepted含裸标签；末题定义识别未真实迁移。 |
| 39b68c06 | 2 / 296.130秒 | 起草外呼240000ms超时；不是教学PASS。 |
| 750ab0d0 | 4 / 194.767秒 | 4题gate过、教学FAIL：主体/维度歧义、精确答法误拒、类比过度。teaching-review-round1.md。 |
| 534f469b | 4 / 184.380秒 | 最终gate失败：中文KP标签不符ASCII；初稿另有食物属性/计数类比问题。 |
| 46c90ef1 | 4 / 223.377秒 | 3题gate过、教学FAIL：晒太阳缺净升温条件、起源无据、控制量/维度问题；表格已修。teaching-review-round2.md。 |
| b1fb9463 | 3 / 299.930秒 | 4题gate过、教学FAIL：数字等价短答误拒、分支控制量冲突、充分范围写成必要条件。teaching-review-cfa.md。 |
| 54bd0445 | 3 / 438.543秒 | 3单选gate过、教学FAIL：计算器正负号/初始状态、零负利率比较含混；控制量及completionRule已改善。teaching-review-round3.md。 |
| 78d29e6f | 1 / 53.807秒 | 从54真实editor输入续跑；gate过、教学FAIL：保留设备错误并新增排他利率断言。teaching-review-round4.md。非重新生成全部流程。 |
| a01f3858 | 2 / 80.615秒 | JSON解码失败：第2498位置期待双引号属性名，原raw保留。 |
| ff13af35 | 3 / 270.581秒 | 4题最终gate失败：中文KP标签；另有利率必要条件及控制量错误。teaching-review-mobile.md。机械诊断原型过gate不改变旧FAIL。 |
| 296e7ed7 | 3 / 474.337秒 | 4单选，gate通过、独立教学PASS；概念→终值→现值反算→冰箱新场景应用，已隔离发布。teaching-review-amount.md。 |

750首次预览按钮index漂移快照保留且不当q3证据；重置后preview-round1-format-confirmed.txt明确证明q3误拒。预览错答/正答/重置/返回已实页完成，round1及round3快照留存。旧正式课程持久入口/总览/版本返回真实记录已验证；它们证明功能，不能替代本轮新教材正式交付。

## 新正式样本与完整链路

普通需求为“我想从零学一年存钱的现值和终值，用手机普通计算器教我算。先固定利率，只改变存钱金额做小实验；练习用选择题。”从CFA Level I合法来源选择v2，系统准备上下文，没有手写AI教材或用户高级JSON。题组四题数值和反馈经独立逐题复算，手机普通计算器示例及固定利率改变本金的实验正确。非阻断改善仍包括第一题较书面、重复免责声明、可补充每次计算前清除提醒；原因解释与长期掌握未由这四道选择题单独证明。

实际输出hash `642fc48df9e48b767e906109d627c83da5532d4b57536eaba4bcb57ff9012634`。amount-normalization-verification.json验证raw与decoded深等、最终payload仅两条知识点标签机械转换，其余正文/答案/绑定原样；“概念”和“应用”均留存精确path/from/to。semantic字段仍not-run，教学PASS来自独立报告而非程序字段。

预览错答、四题答对、重置见preview-amount-before/wrong/correct.txt；不写正式进度。发布首次EPERM使凭据pending、目标尚未完整落地，UI保留原请求；之后仅一次“确认本次发布结果（同一请求）”成功。完整发布验证及原始unknown/恢复记录见publication-rename-investigation.md、amount-publication-unknown/recovery.txt。具体短暂EPERM原因未知，未修改代码/手动搬目录/替换凭据或创建新key。

正式课程：[工作台验收 · CFA TVM渐进检查点](http://127.0.0.1:4450/learn/courses/wcb98d2e1941a6ddf9)。[正式v2](http://127.0.0.1:4450/learn/courses/wcb98d2e1941a6ddf9/versions/v2)含5个活动，首个已生成、其它4个待后续学习生成；保留v2–v10九版本范围，v1明确排除。未复制源学习状态，未在正式页提交答案，进度0/5。

[对应工作台记录](http://127.0.0.1:4450/author/prompts?flowId=flow-296e7ed7-758f-464c-9767-30c0e45ed00c)主区和历史卡片刷新后均有“进入正式课程”，正式课程库显示同课程及真实记录入口。总览/正式v2的返回入口均指回该flow；amount-workbench-published/reloaded/returned.txt、amount-formal-overview/learning/course-list.txt及amount-origin.json保存实页与GET证据。最终只读审计原74文件changed=[]，仅新增该派生课程18个文件；源课和旧一题教材保持不变，配置仍active3088/实验draft7efa，未启用实验草稿。

## 管理边界

现有课程都可查看；其它创建入口未保存的旧节点历史不补造，全入口统一trace采集仍是扩展。一活动通过也不代表整个版本/课程或原HTML质量全部通过。实际C附属工作区无Git元数据，D留存before/after/red/green，不虚构提交。
