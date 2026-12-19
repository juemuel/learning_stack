[CmdletBinding()]
param([switch]$SaveDraft)

$ErrorActionPreference = 'Stop'
$api = 'http://localhost:4450/api/prompt-workbench'
$workspace = Invoke-RestMethod $api
$original = if ($workspace.draft) { $workspace.draft } else { $workspace.active }
$bundle = $original.bundle | ConvertTo-Json -Depth 100 | ConvertFrom-Json
$changes = [ordered]@{}

$changes['course-contract.system.guidance'] = @'
[teaching-route-contract-v2]
明确三层含义：progression 是整门课程的宏观能力递进阶段；learningUnit 定义一个 Version 的学习粒度；Activity 是 Version 内一次互动可完成的小任务。一个 progression 阶段可以包含多个 Version，不要求阶段数与版本数相等。
learningUnit.expectedScope 应定义一个连贯、可独立完成并检查的能力单元及其边界，不能将整门学科、整个宏观阶段或多个独立学科默认当作一个学习单元。较大的专题可包含多个 Version；不能为了目录简短合并没有共同局部能力目标的内容。
面对初学者，Version 的范围须允许内部按先修、概念、专项应用和必要复习逐步组织。progression 保留完整课程目标，不把缩小 Version 粒度误解为删掉课程目标，也不固定版本数量或复制特定学科目录。用户明确规定的范围与数量优先；存在负荷冲突则如实记录，不假称已解决。
[/teaching-route-contract-v2]
'@

$changes['course-outline.system.guidance'] = @'
[teaching-route-outline-v2]
先确定能力单元边界，再生成 versionBlueprints：progression 是宏观阶段，不是 Version 清单，禁止仅按阶段名称一对一生成版本。按批准契约 learningUnit.expectedScope，把每个阶段落实为一个或多个具有连贯局部目标的 Version；一阶段一版本只有在该阶段实际符合学习单元粒度时才成立。
逐个核对：Version 是否合并了多个可独立教学、练习和评估的学科专题？若是，应拆成多个 Version，除非批准契约或用户明确要求这种综合范围。Version 有明确主要能力目标与内容边界；后续应用可承接前序，不为完整覆盖而提前塞入后续内容。
scope 列出完成当前目标需要的具体概念、判断或操作，包含先修、适用边界和必要应用，不能只用科目名或章节组代替。完整覆盖放在整个路线实现，不能让某个 Version 承担整个宏观阶段的全部目标。不得擅自修改批准契约，也不写活动正文、题目或新增 JSON 字段。
从具体学习任务命名：标题让学习者知道将理解什么或解决什么问题，保持术语准确；不直接复制“基础/核心/高级阶段”及其目的，不用“其他内容/全部知识”掩盖范围，不强求统一句式或固定数量。
内部核对 estimatedStudyTime 与范围及小步教学是否相容。明显需要数十小时且横跨多个独立专题的版本，应先检查是否把阶段误当单元；不要只降低时间估计或删目标来制造相容。显式契约要求优先，冲突如实保留。
参考资料仅在实际输入提供时使用；历史学习记录不等于完整考纲，不能把记录中未出现的内容判为不需要。对照参考的任务拆分原则与能力覆盖，不照抄固定版数、名称或案例，不把某门课程写成默认模板。
[/teaching-route-outline-v2]
'@

$changes['activity-plan.system.guidance'] = @'
[teaching-route-plan-v2]
先把当前 blueprint.scope 逐项分解成可以观察和检查的局部能力，再安排 slots，不先决定活动数量再把专题填入。一个 Activity 通常包含一个需要独立示范和练习的核心概念、判断或操作；“掌握一个章节/一个学科/多组规则”不是单一小任务。
对需要不同判断条件、不同公式类型或连续前置任务的内容分别安排活动；即使属于同一章节，也不合并为一槽。每个主要局部能力有实际教学和检查位置，不能只出现在综合槽 requiredCoverage 中。不要用“其他规则”“全部准则”“综合基础”等兜底槽收纳尚未教学的内容。
顺序根据理解所需的先修知识设计：先直觉与具体观察，再术语与规则，再专项应用、易混边界，最后综合迁移。复杂度较低时可合并服务同一目标的环节，不机械为每个栏目新建活动；不同目标即使标题相近仍需分别教学。重复或复习有明确用途，不为凑数增加活动。
每个 slot.goal 使用可观察动作，例如识别某种条件、比较两个方案、完成某类计算、判断某个边界，不只写“理解并应用某章”。标题自然呈现该任务；完整专业术语可保留，不将教材章名直接当活动目标。
先覆盖局部能力，再安排综合检查。最后一个槽可保留必须逐字复制的总体 coverage，但该字符串只是总体义务的连接键，不代表一个槽可以补教所有尚未教学的知识。综合题只组合前面已分别教过并检查过的能力。单元测试准备不能替代具体测试或专项练习。
题目使用的前置规则、分类、符号或公式，必须已经在该活动或明确前序活动中教授。仅在原文出现专业名称不构成已教；不得为了满足 3–5 道题而提前考后续活动的知识。规划允许当前正文示范一个完整的小任务，不能通过增加检查题扩张槽目标。
通常 10～20 分钟只是包含讲解、练习与检查的小步粒度参考。用目标映射核对整条路线是否缺少铺垫、专项应用或复习，不把 10～16 当期望数量、上限或停止拆分条件；活动数量服从实际知识范围、契约和负荷预算。显式数量或冻结蓝图范围不能擅改；无法兼顾时在现有描述字段如实标明冲突，不用合并任务掩盖。
[/teaching-route-plan-v2]
'@

$changes['activity-draft.system.guidance'] = @'
[teaching-route-draft-v2]
本活动只兑现冻结 slot.goal 及局部 coverage。综合 coverage 若来自整体阶段或版本目标，仅总结和应用已铺垫能力，不借此引入未教过的整章内容。若冻结计划本身过粗，不擅改计划、目标、ID 或输出结构，也不声称已完成全部义务；在现有 teachingSummary 如实指出具体缺口。
逐题核对解题必需的知识：全部规则、分类条件、符号或计算方法须已在当前正文中明确教过，或由实际提供的前序记录证明已教。独立迁移改变场景或参数，仍使用已教规则，不增加新准则或新方法；专业名称的提及不能代替讲解和示范。
3–5 道检查题围绕同一个当前主要目标，分别检查理解、辨析、应用及新情境迁移，不要求学习者识别后续活动才会教的完整分类表或条文体系。没有前序记录时按未知处理，不凭活动顺序虚构学习或掌握。
单条件实验只能改变一项独立条件，并明确其余条件保持不变；同时改变问题性质和要求采取的行动是两个变化，需要重新设计，不能称为单条件实验。
[/teaching-route-draft-v2]
'@

$changes['activity-editor.system.guidance'] = @'
[teaching-route-editor-v2]
在冻结目标与既有输出结构内逐题核对知识先修：解题必需的规则、分类条件或公式应在当前正文明确教授，或由实际提供的前序记录支持。只提及一个名称不等于已教。若题目提前要求后续知识，在当前冻结目标内修正题干和选项，使其只应用本次已教规则；不要为了保留题目扩写后续整章。
检查理解、辨析、应用与迁移是否都围绕当前主要目标；迁移只更换情境或参数，不隐含增加新准则、新分类或新方法。宽泛 coverage 不能当作扩大当前教学范围的许可。冻结计划过粗无法兑现时，在现有 teachingSummary 如实写明具体缺口，不假称全部覆盖或已掌握，不改变计划与结构。
核对小实验是否实际只改变一项独立条件，逐项对照变化前后；同时改变情境性质与行为要求不属于单条件变化。保持其他已规定的编辑权限、题量、ID 和绑定约束。
[/teaching-route-editor-v2]
'@

$changes['activity-assessment.system.01.guidance'] = @'
[teaching-route-assessment-v2]
核对既有题的解题必需知识是否来自当前已编辑正文或实际提供的前序记录。术语的单次提及不等于已教授该规则；未知前序不假称已经学习。题目不能提前要求后续活动的分类表、准则或公式；在既有题和允许字段内使题目只应用已教规则，不能改正文、数量、ID、顺序或绑定。
新情境迁移允许更换场景或参数，不允许暗中加入新知识。3–5 道题不能以更广知识面代替对当前主要目标的理解、辨析与应用。需要改正文或计划才能修复的问题，在现有 teachingSummary 如实指出并交回相应环节，不宣称已经解决。
[/teaching-route-assessment-v2]
'@

# Remove earlier wording that can steer the model toward a target count or forbid useful review.
$outlineKey = 'course-outline.system.guidance'
$bundle.texts.$outlineKey = $bundle.texts.$outlineKey.Replace('多知识点的广范围版本可用10～16个活动作粒度参考，窄范围版本可以更少；不硬编码统一活动数量，不要求输出规划理由。', '活动数量由局部能力、先修与检查需求确定，不预设通用区间，不要求输出规划理由。')
$planKey = 'activity-plan.system.guidance'
$bundle.texts.$planKey = $bundle.texts.$planKey.Replace('Integrate the global goal into that existing final teaching slot; do not add a separate integration, summary or review slot that enlarges the allowed route.', 'Integrate the global goal into the final in-scope slot. Respect explicit route limits. Within the approved scope, distinct application, review or integration slots may be planned when they consolidate taught abilities and serve a concrete learning goal.')
$bundle.texts.$planKey = $bundle.texts.$planKey.Replace('总 learningGoal 放在最后已有教学槽，不额外新建只有综合总结而没有局部教学目标的槽。', '总 learningGoal 放在最后一个范围内教学槽；专项应用、复习与综合迁移可以分别安排，但各自须有具体且不同的局部目标，服从显式数量约束。')
$bundle.texts.$planKey = $bundle.texts.$planKey.Replace('对于覆盖多个知识点且范围较广的版本，可先用10～16个Activity检查是否拆分充分；这是参考区间，不是最低配额或最大上限。最终少于8个时在内部复核是否吞并独立目标、跳过前置任务或缺少应用与综合练习，必要时拆分；范围确实较小时保留合理少量活动，不凑数量，不要求输出规划理由。', '逐项核对独立目标、前置任务、专项应用与综合练习是否得到实际安排，必要时拆分；不预设数量区间，不以数量判断完整性，不凑数量，不要求输出规划理由。')

foreach ($key in $changes.Keys) {
    if (-not $bundle.texts.PSObject.Properties[$key]) { throw "Unknown editable prompt: $key" }
    if ($bundle.texts.$key.Contains('[teaching-route-')) { throw 'This optimization has already been applied; review the current draft first.' }
    $bundle.texts.$key += "`n`n" + $changes[$key]
}

# Compile all affected nodes through the production validator without calling an AI provider.
$previewResults = foreach ($node in @('course-contract','course-outline','activity-plan','activity-draft','activity-editor','activity-assessment')) {
    $body = @{nodeId=$node;bundle=$bundle} | ConvertTo-Json -Depth 100
    $preview = Invoke-RestMethod "$api/preview" -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
    if (-not $preview.request.system.Contains('[teaching-route-')) { throw "New guidance absent from compiled request: $node" }
    @{nodeId=$node;compiled=$true;previewKeys=@($preview.PSObject.Properties.Name)}
}

if ($SaveDraft) {
    $body = @{expectedDraftRevisionId=$workspace.draft.revisionId;bundle=$bundle} | ConvertTo-Json -Depth 100
    $saved = Invoke-RestMethod "$api/draft" -Method Put -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
    if ($saved.active.revisionId -ne $workspace.active.revisionId) { throw 'Active prompt changed during optimization; inspect current state.' }
    @{draftRevisionId=$saved.draft.revisionId;activeRevisionId=$saved.active.revisionId;changedNodes=6;previews=$previewResults} | ConvertTo-Json -Depth 5
} else {
    @{saved=$false;changedNodes=6;previews=$previewResults} | ConvertTo-Json -Depth 5
}
