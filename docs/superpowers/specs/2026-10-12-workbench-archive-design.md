# 工作台创作记录归档

用户要求AI提示词页管理历史记录。归档仅改变记录库可见性，不删除或改写flow、snapshot、raw、教材、发布凭据、课程origin或学习进度。无AI、无发布恢复。沿用用户已授权的独立子代理审阅及持续实现流程。

默认列表未归档；记录范围active/archived/all参与服务端过滤和cursor filterHash。归档筛选发生在全记录扫描后、分页前。每卡归档/恢复按钮，运行queued/running禁用并由服务端再次拒绝。归档当前查看记录不改变主区selected flow、working prompt、next input、inflight或unknown请求。相关课程记录查询可切all，确保归档来源仍能找到。origin与正式入口不依赖archive过滤。

新PUT /api/prompt-workbench/flows/:flowId/archive，strict body {archived:boolean}，返回{flowId,archived,archivedAt:string|null}。严格flowId，服务端读取真实compact确认身份及终态，写独立prompt-workbench/library-archive/:flowId.json侧文件，atomic写、同请求幂等、不同store实例同path协调。archived:true对应实际ISO时间，false对应null。损坏metadata显式可见issue且mutation拒绝，不静默吞掉或伪造状态。缺metadata默认未归档。GET无写入。没有删除或搬运原目录。

summary提供archived/archivedAt（共享DTO可选兼容旧fixture，服务端完整返回）；client解析旧响应默认未归档并提供archive方法。旧注入client可选archive兼容，UI缺能力禁用且解释。新归档能力在真实client默认启用。一次写入pending，按钮busy；网络失败保持可恢复同目标操作而非换身份。GET与mutation过期响应不污染当前筛选/所选记录；卸载不setState。

UI复用已统一的button和卡片样式，加“记录范围”下拉与说明；不新增页面或挤主画布。优先正确性，暂不增加批量归档。

验收：RED→GREEN，终态归档重启持久/恢复/幂等、运行拒绝、无原文件变更、分页范围cursor绑定、损坏metadata可见，UI默认范围/归档消失/恢复/失败/运行disabled/当前记录保持；独立审阅后空闲部署，真实UI归档一个已有失败记录再恢复，不调用AI或新发布。对全部runtime原文件做前后hash检查，只有archive侧文件允许新增。
