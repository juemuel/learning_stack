# Knowledge-point 标签机械转换设计独立审阅

结论：**PASS**，可创建简短计划再审阅，之后按TDD实现。当前仅诊断原型，尚未产品实现或真实新流程验收。

核对实际 consumer 全链：knowledgePointIds 在题目/复习schema受stable ID字符集约束；review明确仅标签、不驱动调度，消费者复制或脱敏传递，判分基于题型与答案。源题解析使用question/snapshot identity，无knowledge registry或标签外键。当前字段局部可逆编码具有实际源码依据，不能泛化到question/binding/choice ID或coveredGoals。

原ff13四个非法标签路径与proof输出一致；原型只改四个数组元素、重复标签同编码，剔除tag字段后payload深度一致。实际不改gate的schema及deterministic通过、semantic:not-run证明这里只解决机械格式，不能修复利率范围等教学FAIL。

两阶段全payload合法ID预扫描避免输入顺序造成碰撞漏检；UTF8 round-trip拒绝孤立surrogate，长度/数组上限/空白/wrong type都拒绝，不trim、去重、语义归一、截断或hash。保持legal ID字节、重复与顺序，编码输出再处理幂等。合法标签与编码域不全局互斥，设计已正确限定payload内collision fail-closed；未来注册表/跨活动标签调度需保留namespace或独立全局冲突设计。只凭prefix不可解码任意历史legal ID，须有明确审计来源。

实现必须兑现设计边界：纯函数任一步失败不返回部分产物；原raw first不可变保留；normalization union保留旧missing→false形状，新增仅精确questions[n].knowledgePointIds[m]及from/to严格复算，事件上限500超出明确停止；版本标识、wx审计失败阻止编译。assessment conservation在编码之前，不能利用编码掩盖模型更改受保护题目字段。workbench与生产共用final normalize并分别保留原responseHash和normalized输出hash，不修改旧flow/候选。

proof.mts/json审阅包括已执行8种拒绝边界、字段不变、相同标签与幂等；原型不是完整产品测试，计划还需碰撞正反顺序、错误容器/缺字段、大小边界、审计伪造/旧版本兼容/写失败、生产及workbench真实共享路径覆盖。无额外AI、硬门放宽或教材内容改写。

本审阅只读产品/诊断证据并写报告，无AI、浏览器、服务或运行数据操作。
