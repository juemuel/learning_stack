# 源合入与固定D启动候选独立审阅

结论：**源码合入 PASS；operations候选 PASS**。允许根代理统一写D并进行D完整tests/双tsc/build；服务切换与最终数据/实页验收尚未完成。

## 源码候选

独立核对inventory、分类报告、consolidate.mjs、381条source-manifest及完整staging。逐条重算：381 staged afterHash匹配、191已有D before/实际当前hash匹配，C来源hash全匹配；245变更含190新增、136保留，没有hash冲突。package.json、锁/workspace文件保留D且与C文本一致；tsconfig.server resolveJsonModule等C实际需要变更一起迁移。node_modules安装内容不在此保证范围，后续D验证确认解析工具可用。

合入scope仅src/scripts/tests和明确11根产品配置/文档，排除deps/dist/env/git/data/runtime；两个D-only脚本及CRLF等价文件保留，CourseMap用户改动等价保留。C成熟adaptive/workbench/archive/preview/publisher/codecs完整依赖树随C同名修改一并加入，不是局部挑文件。

consolidate路径resolve+root边界检查，D完整scope文件集与inventory比较，C/D内容和存在性先CAS，before完整备份；所有CAS通过后才写变更D，不写C、不删除文件。执行时继续坚持原inventory/source-manifest基线，不能强行忽略并发差异；应用后的完整source验证和新增operations要另列最终manifest。

三UI融合独立diff审阅通过：以C成熟CourseDetailPage为基础，只加入D默认已完成/零完成回退全部/继续卡及筛选；保留WorkbenchCourseReturn、adaptive/compat解释、导入课程旧HTML、错误处理及completed /details只读入口。continue仅选完整顺序首未完成，不跳过未ready追逐后版；全列表依完整前置链锁定。测试保留D新需求和C导入/legacy/错误场景，新增v2 notready/v3 ready不绕锁断言。CSS完整C文本原样前缀保留，仅尾加D新筛选/继续样式，不回退工作台画布/归档样式。当前stage语法验证不是完整类型/行为测试，应用后D运行不得省略。

## Operations候选

PowerShell从自身PSScriptRoot派生repo并严格等于D:/proj/learning_stack，C/复制/stage明确拒绝；源/tsx/Vite/start/data/runtime/env绝对D。CheckOnly在env内容加载、cwd/AI进程变量修改、build/start之前返回；Node binary fallback不切源码。默认D Vite build失败即停、检查D index存在，再绝对D tsx执行既有CLI；finally恢复cwd/AI超时。无kill-by-port或数据删除，busyport由原服务启动报错，不隐式替换。

独立PowerShell解析0错误，实际stage -CheckOnly exit1正确拒绝非canonical root，证据operations-staging/reviewer-wrong-root.log。候选5 Windows Vitest行为测试及parser/invalid-port前置检查合理；递归fixture清理前resolve父目录必须OS temp、basename固定前缀，未跨shell拼删除。正向installed CheckOnly五测试必须在D安装后实际执行，当前不冒称已通过。

AGENTS及README仅candidate：根AGENTS不存在才新增，存在必须CAS窄合并，README追加不覆盖成熟文档；安装前目标状态再核对。操作脚本/env原位，与C历史副本隔离规则一致。

## 之后必须完成

完整D tests/双tsc/build、五launcher测试与source/operations最终SHA；精准旧PID及全部flow/job idle后hidden启绝对D，验证命令/cwd/D HTTP资源；overview筛选/continue/零完成与成熟workbench/archive/origin实页；全部data/runtime原hash不变。未完成前不称服务已迁D或用户新修改已生效。

本审阅仅写D证据报告/非启动parser校验日志，未应用产品、服务、runtime或AI操作。
