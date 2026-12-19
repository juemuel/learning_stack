# requiredSections 作用范围：独立诊断

**结论：本次是上游契约把全课程递进阶段写进“每个版本计划都必须分配的章节要求”，与 v1 蓝图范围冲突。最小修正位置是 `course-contract.system.guidance` 的字段语义说明；不应放宽 plan gate，也不应强迫 v1 首槽承载后续四阶段。**

## 真实证据与代码语义

失败 flow **flow-e5babc79-4a16-4a2a-99e9-c64b3a61f140**，3 次 AI 调用，226.090 秒；原始记录在 `round-2-attempt-2`。实际 plan-gate 错误仅列出未分配的“结构学习、内容组织、表达练习、综合应用”。

契约的 progression 已依次包含基础认知、结构学习、内容组织、表达练习、综合应用；contentPolicy.requiredSections 又列出课程介绍及这五个阶段。大纲把它们分别规划为 v1–v5，v1 的 scope 仅为“了解汇报定义、目的、常见问题及基本结构”。大纲 teachingNorms.requiredContentSections 复制了全部六项。v1 规划生成一个基础认知 slot，只分配课程介绍、基础认知，因而漏掉 gate 要求的后四项。

对应代码根目录为 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`：

- `src/modules/syllabus/teaching-norms.ts:23`、`:65`：requiredSections 是最多50项的字符串数组，允许空数组；schema 只约束形状，未表达“全课程目录”或“每版本栏目”的语义。
- `src/modules/adaptive/adaptive-quality-gate.ts:65`–`:85`：validatePlan 接收当前 blueprint 的 PlanContext；`:82`–`:83` 对 **contract.requiredSections 与 teachingNorms.requiredContentSections 的并集**要求当前计划至少一个 slot 分配每项。它没有按 progression 或 blueprint 自动过滤这些栏目。
- 同文件 `:139`–`:141`：后续活动覆盖必须匹配当前 slot，且其 requiredSections 必须出现在实际内容中。把未来课程阶段仅作为空标题塞进 slot 并非合理修复；真的展开未来教学也会越过当前蓝图范围。
- `src/modules/prompts/prompt-flow-executor.ts:57`、`:81`：工作台直接将实际 planContext/decoded 交给上述 gate，没有专门的示例替代路径。
- accepted 的 activity-plan guidance 同时要求分配全部 required sections，并明确不能分配 blueprint 之外的 contract stages。现有 course-contract guidance/schema fragment 没有解释 requiredSections 与 progression 的不同用途。因此这是可解释的上游字段歧义，不是靠反复随机生成就能证明已解决的问题。

从上述消费规则推断，在现有系统内 requiredSections 的操作语义是**每个版本计划都必须覆盖的教学组织栏目/组成要求**，而不是全课程所有主题目录。该推断来自实际 gate，而非仅凭字段名称。当前 v1 规划保持基础范围的方向合理，但产物仍不符合已冻结契约，gate 拒绝应保留。

## 最小建议文本

仅在现有 `course-contract.system.guidance` 后追加以下通用说明，保留此前类型、证据路径和其他试验修改，不覆盖原指导：

> 区分全课程递进阶段与每个版本都适用的教学栏目：全课程的主题顺序、阶段目标和后续能力写入 progression，由后续大纲划分版本。contentPolicy.requiredSections 会作为每一个版本活动计划都必须分配的栏目要求，因此只列该课程各版本均适用、且能围绕各自当前目标展开的教学组织栏目；不要把 progression 的阶段名称、全课程目录或仅属于后续版本的专题复制到这里。栏目名称不等于要求提前教授未来阶段内容。按本课程需要推导栏目，不预设学科模板；如果没有跨版本必需的栏目，可以保留空数组，不为填字段而造要求。课程主题和用户明确要求仍须完整保留在 progression 等对应范围字段，不能为了通过校验删减课程目标。所有推导继续如实记录 assumptions/evidence；不得伪称用户指定。

这段不规定本课栏目、题目、答案或固定模板，也不预先硬塞“结构学习”等内容到首槽。允许空数组是对现有 schema 的说明，不是建议把明确要求全部删除以绕过 gate。

**暂不需要改 activity-plan guidance。** 它已经限制当前 blueprint 范围；给它再加“忽略不相关 requiredSections”会与 gate 冲突，强令它照单全收则会破坏教学范围。也不应让大纲阶段静默改写已经冻结的契约；应重新从同一句用户需求生成一个字段语义一致的新契约，再完整运行并保存新冻结 hash。

## 下次验证边界

新契约中全课程主题应仍完整存在于 progression，大纲继续据此形成递进版本；requiredSections 则应是各版本都适用的教学栏目。检查 v1 plan 是否将这些栏目分配到当前范围内的 slot，最终内容是否真正展开这些栏目，而非只出现匹配字符串。若用户明确指定全课程目录，应保留目录的课程范围，不能改称每个版本的必需栏目。

本次失败原文、错误和三个调用必须保留；本诊断不改已有产物、gate、active accepted 或代码，不新增自动 AI。审阅者仅只读源码/记录并写本报告。新提示词可以消除已观察歧义，但不保证下一次生成通过，更不能提前宣称教学质量验收完成。
