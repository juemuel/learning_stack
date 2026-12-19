[CmdletBinding()]
param([switch]$SaveDraft)

$ErrorActionPreference = 'Stop'
$api = 'http://localhost:4450/api/prompt-workbench'
$workspace = Invoke-RestMethod $api
$original = if ($workspace.draft) { $workspace.draft } else { $workspace.active }
$bundle = $original.bundle | ConvertTo-Json -Depth 100 | ConvertFrom-Json
$key = 'course-contract.system.guidance'
if ($bundle.texts.$key.Contains('[contract-uncertainty-boundary-v1]')) {
    throw 'This refinement is already present; review the current draft.'
}
$bundle.texts.$key += @'


[contract-uncertainty-boundary-v1]
在输出 unresolved 前区分“影响个性化安排”与“无法建立有效教学契约”。confidence 表示对假设的确信程度，不等于阻断程度；low 不能自动升级为 blocking。
用户仅要求创建课程或逐步学习、未给出每周时间、总时长、考试日期等日历条件时，内容路线和小步教学仍可规划。每周可用时间保持未知，不自行设定每周小时数、固定完成日期或承诺可在某期限内完成。按学习任务组织内容，实际日历安排留待调整。单次 Activity 的粒度参考不是用户的每周时间承诺。
如果需要记录这些未知项，保留真实原因并使用 needs-confirmation：说明其影响日历安排、节奏或个性化，而不是声称因此不能生成课程。已有或必要的低置信假设须保留并以同 key 声明 needs-confirmation 或确实有依据的 blocking；不得删掉未知项、提高 confidence、伪造用户输入或把低置信项改为仅 informational 来通过校验。
blocking 仅用于缺少的信息或明确约束使当前课程内容/目标/教学契约无法合理确定，或用户明确要求的硬性条件确实不能同时满足。填写 blocking 时说明具体依赖、冲突和为何无法采用可调整的内容路线继续。不能仅因未知时间、未核实日期或需要后续确认就阻断普通课程创建，也不能因为希望流程成功把真实阻断降级。
用户明确要求固定截止日期、严格时间预算或其他硬性日历安排时，保留该要求。缺失关键参数或预算与必要内容冲突若使该明确要求无法成立，应如实声明真正的阻断；不得绕开期限、篡改预算或假称条件已经满足。未知每周时间只影响可选日历个性化时仍是 needs-confirmation，不自动成为阻断。
[/contract-uncertainty-boundary-v1]
'@
$body = @{nodeId='course-contract';bundle=$bundle} | ConvertTo-Json -Depth 100
$preview = Invoke-RestMethod "$api/preview" -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
if (-not $preview.request.system.Contains('[contract-uncertainty-boundary-v1]')) {
    throw 'New uncertainty guidance absent from compiled request.'
}
if ($SaveDraft) {
    $body = @{expectedDraftRevisionId=$workspace.draft.revisionId;bundle=$bundle} | ConvertTo-Json -Depth 100
    $saved = Invoke-RestMethod "$api/draft" -Method Put -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
    if ($saved.active.revisionId -ne $workspace.active.revisionId) { throw 'Active prompt changed; inspect current state.' }
    @{draftRevisionId=$saved.draft.revisionId;activeRevisionId=$saved.active.revisionId;compiled=$true;changedNodes=1} | ConvertTo-Json
} else {
    @{saved=$false;compiled=$true;changedNodes=1} | ConvertTo-Json
}
