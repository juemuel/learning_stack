# 周易编辑修复指导独立审阅

**Prompt revision PASS。可以仅保存未启用的实验 editor guidance，并经现有 editor 恢复入口显式进行一次真实后半段重试。** 不新增节点、不改 gate、不手写教材结果；这不是预先认定修复成功。

逐段对照本目录 editor-guidance-revised.txt 与此前 prompt-workbench-user-course/editor-compact-guidance.txt。候选 SHA256：`2abb66801f87d3a39d006fc307153ca90e23a378f211194ad7f30cb22687dc2e`。activity-editor.system.schema.1、shared.symbolic-checklist.guidance、shared.payload.schema 三个原片段占位均保留，未要求修改只读片段。

新增前置规则与实际最终缺陷对应：单个符号/对象与组合对象的层级不能混用，完整图示/线序须与总数/方向一致；incorrect 只给继续检查的操作，不直接或同义复述正确关系；correct 不添当前未教专名或延伸结论；人物案例明确虚构且推理自足。没有把卦名、某题选项或本题答案写进指导，适用于一般符号/结构教学，不是伪造某次正确产物。

冻结 context/originalRequest、slot 身份/目标/coverage/章节/范围/负荷/题型、用户学习证据、历史与来源边界、ID/当地引用、完成规则、短答客观判定及所有原输出规则完整保留。数值任务仍独立复算，概念任务不强加金融格式；新题仍须覆盖原必测能力、区别已解示范且按真实题内条件唯一。没有降低必做题要求或把 semantic 自报通过加入输出。

重写题目时应保护已正确的能力覆盖。当前最终 q3 的题干、内外卦选项与正确选项本身可用，错误在额外卦名反馈；候选虽要求新题，不允许因此退化成仅查表记忆。对象层级规则也不能促使模型删掉原本必需的六爻组合教学来回避难点。以实际后续产物检查这些义务。

保存/运行边界：仅 activity-editor.system.guidance 改动，其他指导和三片段、active 不变。恢复读取来源 flow 的实际原 editor input，保留 originalRequest 与 draft，不把最终错误产物手写替换成新输入；新指导只作用于本次实际执行的后半段。新 run 单独留证，并与原全链路成功但内容 NOTPASS 的 flow 区分。准备动作不自动调用，需用户已授权的显式运行。

本审阅未改源码/提示词/教材、未调用 AI。最终仍需逐条检查图示层级、组合方向、示范/新题、全部反馈和虚构限定，结构 gate 通过不能代替教学质量结论。
