# 工作台归档设计与计划独立审阅

结论：**PASS**，可进入TDD实现，无必须重做方案项。

独立metadata侧文件适合当前目标：不改原flow/snapshot/raw、教材、发布receipt、origin或进度，GET无写入/AI。缺侧文件未归档与现有记录兼容；真实compact验证身份和终态后PUT，queued/running前后端双拒绝。当前查看/inflight/unknown和下一次working/input保持独立，归档不删除主区记录。

active/archived/all在全量过滤后分页、scope参与cursor filterHash，避免跨范围游标复用。默认active，旧client不传scope仍有效；旧fixture可选字段默认未归档，旧注入client无archive时UI禁用说明，不破坏既有tests。正式origin及发布链接绕开archive过滤；相关课程记录可以切all，不伪称未找到归档历史。

实施审阅重点（由现设计要求具体落实）：

- 损坏metadata不能被任一范围静默过滤，须有可见issue及无法确认归档状态的诚实说明；缺字段与corrupt不能都默认false。mutation拒绝，UI不提供可覆写损坏文件的正常恢复按钮。测试至少默认active与all范围可发现异常。
- 幂等true保留既有archivedAt，恢复false→null；同path跨store读写协调及原子写，不能因Windowsrename短暂缺失将既有归档误当缺metadata。
- mutation迟到只影响该flow归档操作与库刷新，不修改selected/inflight/working，不把上一scope GET写入当前scope；网络unknown可同目标明确重试且保持pending错误身份。
- archive list与正式origin/多发布/损坏receipt各自职责独立，不使归档隐藏已发布正式课程入口或改变原发布结果。

计划具备RED→GREEN、后端/前端typecheck/build、独立code review、C实际文件快照核对及idle精准部署。真实归档失败终态/刷新/恢复不调用AI，前后全部runtime旧文件hash不变，只允许archive侧文件新增，能验证不污染正式数据。注意scope变更后的现有列表cursor是有意失效，不要求跨scope继承旧分页。

本审阅只读设计/计划并写此报告，未产品/AI/服务/运行数据操作。
