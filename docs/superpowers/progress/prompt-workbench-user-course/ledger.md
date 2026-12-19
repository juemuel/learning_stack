# 真实用户试跑记录

## 范围与决定

- 用户授权一句自然语言课程需求、浏览器真实操作、记录问题、必要优化及第二轮。
- Ruling: 用“我想从零学会做清晰的工作汇报，请循序渐进地教我。”作验收主题。无需专业背景或复杂参数；若主题与用户日后关注不同，真实过程仍可在工作台复用。
- Ruling: 工作台既有流程只生成完整课程设计/大纲、目标版本活动路线及首个活动。本次保留此范围，不伪装为全部版本内容或自动发布；成本是需要之后逐活动推进正式学习。
- Ruling: 入口阻断无法跑完，先修入口再执行两次完整真实AI流程；保留阻断基线，不计为成功生成。

## 基线

- 首尝试：4450 /author/prompts，无“你想学什么”输入，仅示例或完整自定义JSON。未运行AI，截图 first-attempt.png。
- catalog 54 文件、runtime 154 文件，hash清单 catalog-before.json/runtime-before.json。
- accepted prompt: a8e58378066564619be3217d7c165c6d22d357e249db4d159b7dff1323bbf0a8。
- 设计/计划独立审阅 PASS，报告 design-plan-review.md。

## UX问题清单

| 编号 | 实际观察 | 影响 | 处理 |
|---|---|---|---|
| U1 | 首屏只有示例/完整JSON，没有课程需求文本入口 | 普通用户无法开始 | 默认自然语言入口，映射既有course-contract输入 |

## 真实第一轮

待入口通过源码审阅、发布后，通过浏览器执行。

## 真实第二轮

待第一轮体验问题记录及必要修复完成后，通过浏览器执行。

2026-10-11 第一轮开始：flow-63b3e1fd-bb06-4d23-8669-0f6c0f49c8ba。
入口改动 source Spec/Code Quality PASS，76项相关测试PASS/typecheck/build exit0，web-u1已发布并重启4450，accepted prompt hash未变。
浏览器填写原句并点击唯一运行按钮，没有展开高级输入或填写JSON。运行中显示真实耗时/调用计数、活动节点动效、冻结原句输入。

首轮实际课程设计完成（AI65.045秒），通过课程设计检查，下游大纲开始。
U2：点击课程设计节点，输出显示 inferredGoals/progression/assumptions 等仅“列表 · N项”，主摘要没有展开能力，需钻高级JSON才能了解课程安排。截图 round-1-design-summary.png。建议业务可读输出展开真实条目，保留高级原文/身份；只改善展示，不改提示词/AI或原始结果。
U3：运行中侧栏显示“耗时未记录”，已结束后使用65045ms；顶部为阶段耗时，会随下游切换重置。建议明确“本步骤耗时/流程总耗时”，保持真实秒数，无假进度。

首轮尝试1失败：114.873秒 / 2次真实AI，course-outline唯一契约差异loadRules[0].target从string1000漂移为number1000。完整记录保留round-1-attempt-1；无合格定稿、无后续执行，失败截图round-1-failure.png。不放宽schema，不手工修教材。工作台course-outline指导末尾增加类型原样承接要求，拟保存实验草稿但不启用正式active；独立review进行中。
U4：流程失败主状态只写“流程失败”，错误原因被折叠在本次记录或失败节点里；需要显性简明错误及跳转失败节点，避免用户以为AI服务不可用。

首轮尝试2开始flow-624c3d78-5fe3-4018-bb43-e5f150a688ac，用户原句不变。仅course-outline指导段追加类型保留，独立review PASS；工作台保存未启用draft a685c75c08440d9f3329f4bacf693c3f8cd37704cb61bef1b574a93d47a82287。正式active accepted a8e583...仍不变。
U5：保存未启用draft后，配置折叠标题仍为“配置 · accepted · 无未保存修改”，这是baseProfile而非实际working来源，用户不易确定下一次试跑使用哪份。建议区别生效配置/试跑草稿，短标签即可，不重复长hash。

首轮尝试2成功：flow-624c3d78-5fe3-4018-bb43-e5f150a688ac / 207.095秒 / 5次真实AI，课程5版本，目标v1首槽slot0且本版1活动，最终8内容块2题；条件复核真实跳过，结构和确定性passed，semantic not-run。原文及所有25内部步骤capture round-1，human acceptance.html生成。
U2定稿截图确认仍只显示contentBlocks/question计数，无法直接读教材；进入U2–U5展示实现（独立设计/计划PASS）。
浏览器工具禁止导航file协议，因此不为验收HTML开启HTTP文件代理或绕过协议；该文件保留作用户自行打开的本地验收材料。后续视觉和操作验收继续在原授权4450工作台HTTP页面完成。

U6：整条流程成功后，活动起草节点仍写“草稿已生成，待编辑”，与绿色的已完成编辑/定稿矛盾。建议“初稿已生成”或按真实下游状态说明。最终节点默认选择normalization，已检查状态需避免错误称为检查通过；完整定稿展示必须标清实际来源。

15项实际承接检查全部通过，round-1/lineage-audit.json。独立内容审阅round-1-content-review.md确认真实到首活动，不是全课完成，指出记忆题/无依据案例归因/结构划分含糊等局限。
Ruling: 第二轮在现有起草/编辑提示词追加通用带练和新情境要求，不增加调用或要求用户补信息；仅保存未启用试验草稿，accepted active不变。两轮同一句用户需求，但工作台prompt有实际修订，不能冒称单一UI变量的质量AB。

第二轮工作台教学提示调整通过独立review(activity-prompt-review.md)，浏览器仅追加起草/编辑guidance并保存草稿，不启用。新draft b76f8ff3c2f3a1abfe1105a7a0b9575304ff99231e827f5c3e7f53bd69253368；active仍a8e583...。与正式active仅course-outline.system.guidance、activity-draft.system.guidance、activity-editor.system.guidance三个可编辑指导段不同，其余保护段和结构不变。无新增AI步骤/自动修复外呼。
`nSecond full browser run started flow-52f9dfac-a654-44c8-a4d8-bd9fc1ef6ba9; same simple phrase, frozen b76f8ff3c2; native UI only. UX source review PASS and published web-ux; failure jump and final gate selection confirmed.

Second attempt1 failed faithfully at contract-materialize-and-gate: actual evidence.rulePath loadRules lacks contentPolicy parent; 1 real call/81.915sec. Preserved round-2-attempt-1 plus screenshot. Proposing generic same-node guidance clarification only, no gate bypass, no source change or complex user input.

Contract-path guidance reviewed PASS and saved via UI, active unchanged a8e583; draft/frozen166587aa59, now exactly four appended guidance keys (contract/outline/draft/editor). Full retry flow-e5babc79-4a16-4a2a-99e9-c64b3a61f140 started same ordinary phrase. Desktop1280 no horizontal overflow; native separator changed420→444 and restoredHome; browser errors empty.

Second attempt2 failed faithfully at plan-gate: requiredSections incorrectly lists curriculum stages; v1 allocates only first2, remaining4 unallocated. Preserved raw/history/screenshot round-2-attempt-2 (3calls226.09sec). Contract path clarification succeeded in this raw. Independent diagnosis requested before next prompt change; no gate bypass.

Independent sections diagnosis confirmed producer semantic ambiguity (not gate defect). Appended reviewer exact generic contract field meaning through actual UI; active accepted unchanged, draft cfab5443345cd4cde4e2b9e5b450f11534f5d2ec37b6aebec834e3ad3141b9ec. Full retry flow-d30eeb36-476d-4d89-b0ca-4243353a2483 same simple phrase; no advanced custom input/gate/source edits.

Second attempt3 re-hit plan gate (3calls199.551sec). Prior abstract stage/column paragraph did not sufficiently alter producer behavior: requiredSections still includes advanced topics. Actual v1 three-slot plan correctly remains basic. Preserved round-2-attempt-3; propose explicit per-column first-stage test and nonmandatory organization examples, independent review pending; no bypass.

Column self-check reviewed PASS and appended via UI. Frozen draft f771da01228a4f86532ef775d19a0d512984ea3d28416fe4b47f231e62aae89a, active still accepted a8e583. Full same-user-brief retry flow-d2680954-d148-43ae-b5c0-bd4c62504ab5. No extra gate bypass/code changes. Reviewer cautions case/practice can be in v1 scope; actual allocation must still honor all columns.

Second attempt4 failed before contract gate: evidence.source project-default invalid schema (1call82.1sec). Preserved round-2-attempt-4; real requiredSections now organization columns (引入/讲解/示范/实践/反馈), confirms prior semantic guidance effect but no end-to-end success yet. Propose explicit distinction assumptions/evidence source enumerations; independent review pending.

Source-enum distinction reviewed PASS and saved via actualUI, full retry flow-f363e8a0-3b8f-43b0-8254-004e60339439 frozen e674e4169a8579a44f32cf26226187dd288e45ea3030e1d9f92d0ba6a0906004. Same phrase, active unchanged. All failed output artifacts preserved; no human-level complexity added.

Second attempt5 failed plan-gate: model split5 required columns into5 slots, first4requiredCoverage empty;3calls158.717sec. Preserved round-2-attempt-5. Contract raw now correct organization sections and complete6stage progression. Propose clarify activity-vs-column and per-slot actual nonempty goals in existing plan guidance; no rigid slot count/answers, review pending.

Plan activity/column clarification reviewed PASS, appended via browserUI; active a8e583 unchanged, draft1cce3bb3e4b5ac16c678fd3731af8c0aa3723f2bc89a87d52ea4d067793706bc. Full same-phrase retry flow-6d5c4be1-0739-4fff-ba69-40ce3de1c064 started. No complex user input, source/gate alterations or output rewriting.

Second full round success flow6d5c...5calls289.056sec, 15actuallineagePASS,3versions/3v1slots; actualfirst activity5blocks1shortanswer. Independent contentreview NOTPASS: optionalattachment exactanswer false negatives; no workedexample/newscenario/fictionmarker. Preserved round2 untouched, editor same-step guidance correction reviewed PASS. Third full ordinary-phrase run started draft9d8ba06d7df4fdb64cafafef716800ab65b99c447ec8f6527937384331f9a1c7, no active activation/extra pipeline nodes.

Local product commit e258047c on codex/adaptive-activity-learning; all12reviewedsourcehashes unchanged, diffcheck0 and cleanworkingtree. No merge/push/worktreecleanup or provider/source mutation. Third content-repair fullrun flow-94d94e1b-ed0c-4813-8db9-cab0c4c96863 in progress.

Thirdattempt1 failed final binding (5calls348.328s), preserved actual originalinput+editedcandidate round-3-attempt-1. Independent diagnosis also found overlappingclassification/wrongfeedbackanswers/fictionmarker. Saved reviewed binding paragraph plus exact reviewer proposed finalselfcheck; all existing protected/schema unchanged. Bounded retryentry designreviewPASS and soleowner implementing separately (newpost e258047c source baseline), no activeAI until publish.

Editor recovery independent source review Spec/Quality PASS; 109 tests and typecheck/build pass,2source+3asset hashes root reverified. Published web-retry safely after terminal generations (verified4450 pid60160 stopped, launcher33472); activeaccepted unchangeda8e583, draft0f425. Nativebrowser clicked prepare on thirdfailedflow, nohandJSON;source provenance visible, advancedfoldclosed. Explicit UIrun flow-a6ee9dd8-2414-4d5b-9594-4ea530dfec08 startseditor freezes0f425/upstream17seeded/max1AI, currentlyrunning; desktop1280/body1280/errorlogempty, screenshots retained. Oldparentfailedrecord preserved.

Editor recovery succeeded1call75.857s;11actualinputlineagechecksPASS, finalgatePASS but rootactualcontentNOTPASS (q1overlap/wrongfeedbackleak remain, q2addsunsupportedsweepingmeetingclaim). Independentcontentreview requested. ProductretryUI committed e9245a18 only2reviewedfiles, clean; no push/merge. Further same-editor promptrepair required; do not present thiscandidate as teaching-quality accepted.

Priorityrepair5genericclauses independentlyreviewedPASS, prepended sameeditor guidance through nativeUI (preservedentireoldguidance), savedunactivateddraft4e047744959a7cc03586ed4df349ab6d143dfd1ff6de5e36c7155047adf900f1. Copiedcandidate a6ee9... to round-3-attempt-2, contentNOTPASSreportarchivedthere. Browserpreparefroma6ee9actualinput+explicitrun newflow-c147f65e-faca-4809-b750-a4067a5bc51b; nohandJSON/outputpatch/gatecodechange.

Secondeditorrecoveryc147...succeeded1call60.475s and11lineagePASS;actualsystemconfirmedpriorityprefixatindex0/system9108chars/user43783chars. Candidate9blocks1singlechoice addsdemo/deletesunsupportedq2 but q1stilloverlapping andfictionmarkerregresses, contentNOTPASS; archivedround-3-attempt-3. Consider bounded same-node work-mode change allowing reconstructionfromfrozencontext, nohandanswers/gate/sourcechanges; independentreview requested.

Third recoveryf50...1call72.354s structuralPASS/contentNOTPASS, archive round-3-attempt-4. Compacteditor exactguidance independentboundedexperimentPASS, replaced onlyeditableeditor guidancethroughUI, threeoriginalfragmentanchors retained, originalRequest/input/protectedpartsunchanged. Savedunactivateddraft92d886a18498b73f0f6ea652f2a6c71ca2e4517ccc472aeb20ffc2b8112a8c75;comparedpriorbundleonlyeditorguidancechanges/exactfilematch. Verifiedactualgateway directlyposts system+user, no evidence localcache/promptdrop. NewactualUIretryinprogress; no codechange/additional pipelinecall.

Compact boundedexperimentfinishedflow2ff18...1call76.310s structural/deterministicPASS;11lineagePASS, originalRequest/draftdeepunchanged. Latest9blocks3questions (2requiredsinglechoice/1optionalselfcheck); actualsemanticNOTPASSoverlap/leak/fictionmarkerabsent. Finalindependentreviewrequested; taskhandoffwill state workflowcompleted/teachingnotaccepted, nooriginalHTMLqualityclaim/noone-shotstabilityclaim. Total13uniqueactualflows/32AIcalls (9full,4editoronly,7failed), everyresponse preserved in datedevidence; norecordedlocalcache/promptdrop. Finalnativebrowsernestedproseexpanded, desktop1280/body1280/errorlogempty,screenshotfinal-workbench.png inspected. Allproductionaccepted unchanged;experimental92d886unactivated. No moreunboundedprovider retries.
