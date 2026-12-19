# 周易主题与输入入口

用户原文：我想从零学习周易，请循序渐进地教我；

范围：先突出用户需求输入区域，再经原生网页从课程设计开始真实试跑。保持一句需求，无高级JSON、旧教材、旧作答或额外用户要求。试跑只生成课程设计/大纲、目标版本路线及首个活动，不自动发布。

有界界面设计：accent卡片、①填写/②运行/③查看结果说明及新主题准备入口。设计已独立PASS。owner停写：仅C工作树Panel/styles/新测试，118项相关回归、typecheck、隔离构建通过；根代理重新核对3份源码和3份产物哈希全部匹配。独立源码审阅进行中，尚未发布或调用AI。

原课程54文件、原运行目录672文件已留存hash基线。工作台初始生产配置仍为accepted，实验草稿92d886未启用；本次界面修改不改变提示词。

完整首次操作引导后续另做，本次只实现可见三步说明。

独立源码 Spec/Quality PASS，发布web-entry，helper确认无活跃生成后仅停止已验证4450 PID15184，launcher54584，旧assets保留。GET确认JS/CSS为BGkw-vCA/B51mYinO，active a8e583与draft92d886不变。原生浏览器先准备旧editor输入，再点新主题，实际恢复course-contract/simple并清prepared来源，旧URL/run保留，textarea聚焦；填写用户原文（含中文分号），1280宽无横向溢出；highlighted-entry.png已实际检查。仅随后显式点运行启动AI，无高级JSON或额外用户约束。

入口改动已本地提交 a505fe08（3文件65新增3删除），未推送/合并。当前周易流程 flow-507a2553-4b2e-4c41-9c73-7bec06ccd5ef 已从原生网页启动，输入仅原句。独立教学审阅已派发。

第一次flow507a失败：3 calls/186.716s，requiredSections含后续专题。第二次flow366失败：1 call/27.68s，source与path枚举/路径错误，raw保留。已独立审阅后仅course-contract.system.guidance去冗余重排并在原生网页保存为未启用draft1fa174；workspace审核仅该key变化，active仍a8e583。第三次flow460同配置同原句运行中；尚不宣称教学质量通过。
