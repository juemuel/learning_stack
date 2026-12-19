# 归档推进记录

2026-10-12：Design/Plan与前后端实现独立审阅PASS，TDD后端56/56、前端81/81；两端类型及构建通过，已idle精准部署4450。实际运行源码C附属副本，D存证据；不创建Git元数据或虚构提交。

Ruling：损坏归档metadata返回archived:null，不冒称未归档；所有scope均保留可见问题行，mutation拒绝，UI禁用归档按钮并说明。缺metadata才false。旧客户端/fixture缺字段默认false/null，但不能nullish-coalesce真实null。

基线保存全部runtime1871文件SHA。只允许新增prompt-workbench/library-archive侧文件；归档/恢复不写任何原flow、raw、snapshot、receipt、prompt配置、课程或学习进度。真实操作只选已有终态失败记录，归档后刷新检查，再恢复，不外呼AI。

真实a01归档、刷新已归档仍可见、恢复回默认列表通过，主区同flow/2calls保持。原1871文件全部不变，仅一归档sidecar新增，测试记录最终恢复false/null。正式origin及296入口保持。最终独立证据审阅PASS，独立再次全SHA、GETscope/source核验，无额外写入，可交验收。见acceptance.md、final-review.md及runtime-*、ui-*证据。
