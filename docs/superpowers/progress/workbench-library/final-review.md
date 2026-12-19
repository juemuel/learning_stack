# 最终独立交付证据审阅

结论：**PASS，限定本轮三项功能及当前四题单期PV/FV活动**。可交用户验收。不是整个v2/全部课程或所有主题与原HTML整体等价的结论。

## 已兑现范围

1. 普通新Activity默认3–4渐进检查：契约/允许题型/累计剩余负载优先，无新增AI评分或硬题量门。新296实际4道单选，基础辨析→正向→反向→买冰箱新情境决策，绑定与completionRule一致。独立teaching-review-amount.md已阅读全文和逐题复算PASS，未以结构gate替代教学判断。
2. 记录/课程库及持久正式入口：GET分页/筛选/异常隔离、pending/missing/多发布和可信origin；历史/下次输入/inflight/unknown独立，终态自动摘要刷新与创建时间真实显示。新amount-workbench-published/reloaded/returned.txt主区与历史卡均有正式入口，刷新不需再次发布；正式总览及v2页返回同一296记录，amount-origin.json对应真实发布来源。
3. 中央画布主体：原生1280×720为505px=70.14%，输入/配置展开仍505px；真实app iframe1280×800为73.13%、1440×900为76.11%，小屏无横溢，测量方法明确。覆盖面板、侧栏、折叠JSON/原节点功能及保护状态测试通过。

## 真实活动与机械转换

flow-296e7ed7-758f-464c-9767-30c0e45ed00c：真实3调用474.337秒，合法CFA Level I v2来源，candidate.outputHash=642fc48df9e48b767e906109d627c83da5532d4b57536eaba4bcb57ff9012634。本次brief将示范范围缩为普通手机计算器、固定利率改变金额；不能宣称之前利率比较/专用设备失败样本已修复。

amount-normalization-verification.json及独立教学报告一致：raw/decoded保持，最终仅“概念”“应用”两个KP标签可逆转换，正文、答案等非tag不变。deterministic passed、semantic:not-run保持原记录；人工教学PASS不回写该自动状态。机械206作者回归/38独立专项与tsc、窄union/raw-first/wx/500合计上限及collision边界审阅通过。只是opaque标签编码，未来registry/mastery需要namespace，不凭prefix解码任意历史合法ID。

preview-amount-wrong/correct快照分别显示错答提示、四题正确反馈；根代理预览重置/返回操作已留存。正式v2页面四题未作答、进度0/5。正式总览9版本从v2起，当前仅首Activity实际生成，后续活动/版本未生成或锁定，不宣称整版教材完成。

## 发布恢复与独立核验

正式派生课程：wcb98d2e1941a6ddf9。首次目录rename出现EPERM，被正确记为unknown/pending，原错误保留。一次明确UI同请求恢复成功，没有换key/重复课程或手动改receipt。publication-rename-investigation.md因果表述准确：原因未知，未修产品，不将暂时恢复说成已查明权限原因。

本审阅独立再次执行实际C readPublished只读完整核验，exit0：receipt completed/hash有效，候选完整payload hash正确，正式syllabus/contract/plan/input/job/ref/四部分snapshot/provenance映照全部接受，result匹配，staging已消失；读取前后receipt字节不变。独立证据为final-review-publication-verification.mts/.json/.log。未调用publish/resume或写运行数据。

本审阅还独立复算基线74个正式文件当前SHA：**74/74不变**。final-amount-readonly-runtime-diff.json仅18个新增文件且全部属于该派生课程，含合法run/session/plan/job/input/内容/契约/大纲/provenance。发布后查看未污染原课程或新增正式作答。

## 配置、保留失败与后续边界

最新active3088f7137f169ad904a3480ee75f681b52b7e477b8a9189f6d671d68a2cd9828；实验draft7efa0dc9ad4afabdf17c422d0c51e1546b2ed74d24364d6fa50f3c91443fd74a未启用。editor-feedback-verification.json重验仅editor guidance改、active不变、compact布局/schema/其他字段保留；旧flow完整snapshot不改。

所有ee/39/750/534/46/b1/54/78/a01/ff失败和原raw保留，报告区分执行、结构与教学结论。source course统一列表不等于其它入口旧AI节点trace已恢复，未来全入口采集仍是扩展。一次局部活动PASS不证明长期掌握/开放解释能力、后续生成质量或原HTML整体验证。

非阻断改善仍保留：q1较书面、虚构场景标签未显式、相邻边界提示重复；已发布工作台节点静态说明仍有“尚未发布”，但主区/历史真实发布状态正确。EPERM若重现需独立捕证分析，本次不声称根因修复。

主Design/Plan与机械plan最后证据收口项可依据此报告完成；acceptance-report及ledger按此限定范围收口。无需改产品。审阅者未浏览器/AI/服务/运行数据修改，仅只读核验及D审阅证据写入。

用户验收入口：http://127.0.0.1:4450/learn/courses/wcb98d2e1941a6ddf9 ，创作记录：http://127.0.0.1:4450/author/prompts?flowId=flow-296e7ed7-758f-464c-9767-30c0e45ed00c 。
