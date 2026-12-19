# Task 2 管理 source、配置存储与隔离试跑：独立源码审阅

合规结论：**BLOCKED**。代码质量结论：**需修复单节点试跑解析边界后复审**。仅一个已定位协议问题阻断；其余已审范围未发现必要修复项。

审阅范围：task-2-brief.md、task2-evidence.md、task2-review-package.diff及实际prompt-store/workbench-service/routes、server/app装配、新增真实文件系统/HTTP测试、原extract-json解析器。只读审阅，未修改产品源码或正式运行数据、未启动服务/外呼AI、未重复已通过测试。

## 必须修复：[P2] 非 activity 试跑会从非法外层恢复子JSON并标形状通过

位置：apps/learning-studio/src/modules/prompts/prompt-workbench-service.ts 第22行 validateShape；调用的 src/modules/ai/extract-json.ts 会扫描raw中的配平对象或任意围栏。

activity节点使用完整外层JSON/完整围栏解析，但其它节点用宽松extractJson。比如answer-judge返回 `前言 {"verdict":"correct","feedback":"ok"} 后记`，或者损坏的外层对象中嵌入同样合法子对象，extractJson会恢复子JSON，judge schema通过，trial显示shape-passed。这违反本设计“只解析完整JSON”的试跑协议，也让页面无法判断实际返回的完整协议是否合格。raw仍原样留存且没有教学质量PASS，这是好的边界，但不能抵消错误格式标签。

最小修复：仅trial validateShape对全部九节点统一使用BOM/首尾空白处理及完整JSON（可保留现有完整围栏支持），不能扫描叙述或坏外层的子对象。正常生产generator的既有extractJson与重试行为保持不变。新增非activity的前后叙述、坏外对象包含合法子JSON、完整JSON/完整围栏/BOM正例测试，确认一外呼及raw/hash原样保留，解析失败为shape-failed/parsedOutput:null。无需新AI调用、接口或评分变化。

## 已满足的其余检查

- buildServer每个ambient contract/outline/legacy design/version/adaptive/judge工厂均收到同一manager对象；未指针为accepted3653，development不自动启用。原显式fake/null接缝与legacy注入防隐藏adaptive/contract装配保持。trial网关仅显式按钮/API调用，不在初始化或factory构造时外呼。
- empty GET/preview不写默认文件。manager同步immutable active捕获、parts/examples跟draft??active选中profile；保存只能当前只读profile，restore已知profile/history仅草稿。save/activate在串行锁中复检expected，revision完成后才写pointer，active仅pointer成功后更新。
- revision临时完整写入后用同目录exclusive hard-link发布，已有revision验证后保留first createdAt；history只读最终.json，不读部分temp。实际半写及并发history测试有意义，没有用mock原子标签替代实际FS行为。pointer temp→rename、失败不换cache。
- recordUse在gateway前归档完整immutable bundle和独立node/config/request/operation关联；不改变inputHash或历史manifest。持久化失败不外呼。judge生产记录仅hash/身份/时间，没有request/raw/学员答案/反馈正文。
- strict HTTP body、固定node与server-owned路径、非法配置/context400、冲突typed code/message，未知trial/revision受控拒绝。preview使用生产同compiler，不自行生成前置依赖。
- trial直接一次gateway，不复用隐式重试generator。server-hashed clientRequestId预约先持久后调度；并发samekey同payload同trial，不同payload409，重复已预约结果即使provider关闭也可回读。reserve之前校验失败零外呼；恢复queued/running标failed，不自动调度或再次收费。
- 原raw先保存再解析/shape、responseHash来自实际字节字符串，provider错误没有虚构响应。只做形状校验而非semantic/教学验收，隔离目录不发布或写正式课程/答案/进度。

## 验证范围

已读取task2-focused.log：23文件277/277通过，包括root五个真实HTTP跨层用例。task2-full-suite.log为本轮新完整122文件通过、1文件跳过，1096测试通过、5测试跳过；不复用此前失败的Task1全量结果。typecheck日志为应用与server双命令无诊断，实施者报告exit0。没有重跑这些相同代码测试。

当前测试有单纯not-json失败和合法BOM正例，但没有上述合法子对象被非法外层包裹的情况，因此全量通过不证明trial完整协议边界。修复该项并必要定向回归后可独立复审放行，root继续dist/异cwd/browser/live与whole-change验收。工作台软件PASS仍不改变旧教学FAIL证据。
