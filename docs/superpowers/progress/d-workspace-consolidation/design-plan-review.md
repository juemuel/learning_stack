# 固定D盘工作区设计与计划独立审阅

结论：**PASS**，可进行完整inventory和可复核staging，无必须重做方案项。

用户已明确固定D，方案把源码、构建、运行和未来代理约束统一到D，覆盖此前只同步局部文件的根因。以C成熟树为基础、D-only保留、D最新UI逐增量合并合理；不把落后的D同名整文件覆盖C后续功能，不改C产品/.git，不声称Git合并。完整before/hash和逐文件CAS能保护并发用户修改，遇变化停下重算，不能强写继续。

排除deps/dist/env/.git/data/runtime，明确保留原教材/作答/配置/raw/receipt与D未提交数据；构建后只允许新的dist改变，源码合入前后数据hash不变。AGENTS保留旧内容窄增路径约束，启动脚本从自身repo解析D app且默认build，Node运行时选择不改变源码路径，provider/env不复制或输出。精准旧PID核对和所有flow/job终态后hidden启D符合授权。

实施复审必须核实以下边界：

- inventory覆盖隐藏产品配置文件，列明D-only/new文件和同名分类；source CAS既查内容hash也查存在性，新并发文件不能忽略。合并后的CourseMap/CourseDetail/styles/tests保留工作台/自适应/origin等C成熟行为。
- C package/lock/config若采用，D依赖与其一致；不能因为node_modules被排除而绕回C源码。所有测试/build的cwd、入口及实际解析源固定D，依赖诊断不泄露env。
- 根start脚本从任何cwd也定位同一D app；已有4450服务时不能盲杀或默默启动第二实例。部署脚本核对PID命令/服务身份、idle和启动成功后的HTTP/asset SHA，避免把壳页/旧缓存误认为D已运行。
- build/start失败保留可回退证据和原数据，不恢复覆盖用户并发修改；C仅历史回退材料，不再次作为日常工作区。原D.git与env未经写入，即使后续大量代码差异也不虚构commit。
- 全D tests/双tsc/build与冲突独立review、实页overview默认/全部/零完成/continue及archive/正式回链、全data/runtime旧hash不变后才能收口。

计划顺序支持先只读审计、review，再staging/备份/CAS写入，完整验证后idle迁运行，最后独立实页与数据保护。当前不需额外用户确认；通过不等于源码合入或服务迁移已完成。

本审阅只读两文档并写本报告，无产品/运行数据/服务操作。
