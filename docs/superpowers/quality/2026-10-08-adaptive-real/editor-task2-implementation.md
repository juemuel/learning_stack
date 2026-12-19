# Task2 两阶段真实AI编辑实施记录

Task1基线：df21e8a554aa7fef50e52710b3f30edf5774842b，独立审阅Ready Yes后开始实施。此记录只涉及代码与离线回归，尚未进行真实采样或宣称教学达标。

## 实施

AIAdaptiveGenerator.generateActivity先使用原生产builder生成draft请求，保存draft原文后严格整体JSON解析，再请求同一gateway真实编辑一次。编辑请求context来自原始请求user的JSON快照，原请求及真实draft均传入；不从await之后可能变化的调用者对象重构。PLAN仍一次请求。draft/final通过显式私有metadata传入stage、完整JSON.stringify(request) SHA-256及adaptive-ai-editor-v1；只有final执行原限定缺省false编译。capture、解析或编辑失败终止，无草稿降级或第三请求。

编辑清单通用核对数值等号、比较前提、期次来源、唯一真选项、题干/判题一致、实际冻结覆盖、实验与迁移题隔离、真实错后对证据语义、ASCII稳定ID及公式显示。未加入固定CFA教学数值、全局semantic通过声明或额外开关。最终仍执行原门。

实验driver仅凭导出的prompt精确分类plan/draft/editor，两Activity阶段都在真实HTTP判定证据允许后才能请求后继，逐外呼单独记phase/model/hash/耗时/状态并存原文。诊断gate显著标raw-before-compile及phase，不能把draft诊断拒绝当final生产结果。等待预算bootstrap 3T+30000，后继2T+30000。

## 验证

先RED：provider+normalization+原driver共49 tests，12 failed、37 passed；返回草稿代替editor、缺少phase、未执行第二请求、draft提前normalize等断言失败。driver helpers另3 failed、6 passed，因phase/证据允许/等待预算能力不存在。

随后五个聚焦文件（provider、normalization、real-quality-driver、store、generation）98 tests通过，--maxWorkers=4。包括两阶段原文与metadata读回、并发sink隔离、caller改变slot/history/evidence后的请求冻结、各阶段network/JSON/capture故障最多1/2调用、坏JSON时capture失败优先、final原门、missing字段/true/null及审计失败边界。

pnpm typecheck通过。三个实验脚本以TypeScript 7 --ignoreConfig --noEmit --strict --module nodenext --moduleResolution nodenext --target es2022 --esModuleInterop --skipLibCheck --jsx react-jsx显式检查通过。首个脚本检查命令缺--ignoreConfig因TS5112失败，修正参数后通过，没有源码类型错误。git diff --check通过。

按父代理范围未重复完整suite/build，未外呼或读取/打印凭据；原D主目录data保持原状。父将执行独立review_final代码门，审阅通过才可真实采样。


## Review1 Important：诊断严格解析一致性修复

审阅复现driver遗留extractJson可从非法outer提取合法inner，使diagnostic gate假通过而production strict解析拒绝。通过无启动/外呼的purehelper暴露原诊断解析行为，plan/draft/editor非法outer回归均RED（3 failed/10 passed），失败为函数未抛错而实际返回inner。

最小修复是导出现有生产parseAdaptiveJson，实验purehelper仅re-export为parseQualityResponse，driver复用同一个解析器。共享legacy extractJson未修改；BOM完整JSON/完整JSON围栏仍合法，坏outer/narrative/尾随围栏文字均拒绝。raw写入依然先于诊断，诊断parse失败由内层catch写该phase的ok:false，实际网络已received仍按received记账，原文不丢失；draft诊断不替代final生产状态。

Ruling：PLAN仍按既有单请求、无新增phase metadata的兼容路径记录；已审Task1/Task2设计的两阶段元数据范围是Activity draft/final，本修复不扩展PLAN协议。独立review_final认定该兼容范围不是blocker。

修复后provider/normalization/driver三个聚焦文件58 tests通过（--maxWorkers=4，2.12秒）；项目typecheck、三个实验脚本strict TypeScript及diffcheck均通过，未进行真实外呼。
