/** Isolated quality experiment; never writes course state or production snapshots.
 * Run from apps/learning-studio: pnpm exec tsx scripts/compare-generation-quality.ts
 * Existing responses are reused. Delete only the chosen arm's JSON to regenerate it.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnvFile } from "../src/server/config.js";
import { aiGatewayConfigFromEnv, HttpAIGateway } from "../src/modules/ai/ai-gateway.js";
import { OneShotVersionGenerator, SYSTEM_PROMPT } from "../src/modules/generation/oneshot-version-generator.js";
import { runQualityGate } from "../src/modules/generation/quality-gate.js";
import type { VersionGenerationContext, GeneratedVersionPayload } from "../src/modules/generation/version-generator.js";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(appRoot, "../..");
const output = resolve(repoRoot, "docs/superpowers/quality/2026-10-08-ethics");
await mkdir(output, { recursive: true });
loadDotEnvFile(resolve(appRoot, ".env"));
const config = aiGatewayConfigFromEnv(process.env);
if (!config) throw new Error("AI provider is not configured; no synthetic replacement will be generated.");
config.timeoutMs = 180_000;
const gateway = new HttpAIGateway(config);

const legacyPath = "data/cfa/level-1/docs/v1_learn.md";
const legacy = await readFile(resolve(repoRoot, legacyPath), "utf8");
// Only public teaching text before the learner response, never personal answers or notes.
const reference = legacy.split("## Step 1：")[1].split("学员检查点回答：")[0].trim();
const design: VersionGenerationContext["learningDesign"] = {
  courseMode: "exam-prep", learnerLevel: "beginner",
  competencyGoal: "在一个新的研究报告案例中，独立区分已知事实与推测，匹配可能涉及的伦理准则，提出有边界的合规行动。",
  competencyVerbs: ["区分", "匹配", "解释", "应用"],
  progression: [{ stage: "事实—准则—行动", purpose: "学会拆解一个案例，而非背诵准则名单", expectedEvidence: ["对一个未见案例写出事实、可能准则与下一步行动，并解释原因"] }],
  learningUnit: { label: "案例判断小步", rationale: "保持与旧课 Step 1 相同的能力目标", expectedScope: "只教事实—准则—行动框架；信息公开性与重大性仅作为示例，不展开完整伦理课程" },
  assessment: { purpose: "检验迁移应用", formats: ["single-choice", "short-answer"], relationshipPattern: "activity-end", feedbackMode: "先尝试再显示反馈；解释依据与改进方法" },
  contentPolicy: { requiredSections: ["概念讲解", "案例练习", "课后测试"], optionalSections: ["易错提醒", "小结"], excludedSections: ["投资推荐"], loadRules: [] },
  grounding: { userSources: [legacyPath + "#Step-1（已剔除学员回答）"], authorityBoundary: "仅依据提供的旧教学片段设计教学；不宣称核对当前官方考纲，不引用官方原题", freshnessRequirement: "用于教学质量比较，不评估最新考试政策" },
  interactionPolicy: { pacing: "一个小节", attemptBeforeFeedback: true, progressionRule: "完成本小节必做题后推进" },
  masteryPolicy: { completionEvidence: ["完成必做题"], masteryEvidence: ["在新案例中解释三步判断"], reviewTrigger: "判断错误时复习", promotionRule: "本次实验不写学习进度" }
};
const context: VersionGenerationContext = {
  blueprint: { id: "v1", title: "事实—准则—行动", introduction: "把模糊伦理故事拆成可解释的判断", learningGoal: design.competencyGoal, scope: "一个 Activity，约 8 分钟；事实—准则—行动框架、一个示范案例和一个新案例；两道课后检查题", estimatedStudyTime: "8分钟", boundaries: { professional: ["仅教学示例，不给投资建议"], safety: [], copyright: ["原创案例，不复制官方题库"] } },
  teachingNorms: { languageStyle: "简体中文，清晰、具体、像耐心教练", learningDesign: design, interactionRules: ["只生成一个 Activity", "先尝试再反馈", "生成两道题，其中一道为可选 short-answer 迁移检查"], requiredContentSections: design.contentPolicy.requiredSections },
  learningDesign: design, previousSummaries: []
};
const enhancement = `
教学质量要求（仅改善表达，不修改 JSON 契约、内容范围或必备板块）：
1. 用具体人物、任务、信息来源与决策时刻引入问题；不要用抽象科目简介代替教学。
2. 在概念讲解内使用现有 table/list/prose 块讲清“事实→准则→行动”，同时解释每一步为什么需要。
3. 提供一个完整示范：逐项识别已知事实和未证实推测，指出可能触发的准则并说明理由，提出下一步行动及其边界。不要只抛出案例问题。
4. 用一个合理但错误的判断作对比，解释它错在哪里；避免把“可能涉及”写成“已确定违规”。
5. 案例练习与课后测试使用新的情境，检查同一能力；题目不能只考名词记忆，正文不要提前泄露新案例答案。
6. correct/incorrect 反馈须说明关键事实、推理依据和下一步改进；不要只写“正确/错误”或复述选项。
7. 用 summary 块给出可迁移的三步检查清单。口诀用普通文本/提示卡，不伪装成数学 LaTeX。
8. 内容要适合 8 分钟小节；用具体解释与完整示范提升深度，不靠重复句子或堆砌标题增加篇幅。
`;
await writeFile(resolve(output, "context.json"), JSON.stringify(context, null, 2));
await writeFile(resolve(output, "legacy-teaching-excerpt.txt"), reference);
await writeFile(resolve(output, "prompt-enhancement.txt"), enhancement.trim());
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
type Arm = { label: string; model: string; generatedAt: string; elapsedMs: number; systemHash: string; userHash: string; payload?: GeneratedVersionPayload; gate?: ReturnType<typeof runQualityGate>; failure?: string; failureDetail?: string };
const arms: Arm[] = [];
for (const [name, label, extra] of [["baseline", "A · 当前生产提示词", ""], ["teaching", "B · 增加教学展开要求", enhancement]] as const) {
  const resultPath = resolve(output, `${name}.json`);
  try {
    const stored: Arm = JSON.parse(await readFile(resultPath, "utf8"));
    if (stored.model !== config.model || stored.systemHash !== hash(SYSTEM_PROMPT + extra)) throw new Error("Stored experiment conditions differ; use a new output directory rather than mix conditions.");
    if (!(stored.failure && process.argv.includes("--retry-failed"))) { arms.push(stored); console.log(`${name}: reused stored result`); continue; }
    await writeFile(resolve(output, `${name}-failure-${stored.generatedAt.replace(/[:.]/g, "-")}.json`), JSON.stringify(stored, null, 2));
  } catch (error: any) { if (error.code !== "ENOENT") throw error; }
  let system = "", user = "";
  const generator = new OneShotVersionGenerator({ complete: async (request) => {
    system = request.system + extra;
    user = request.user + "\n\n共同参考资料（仅教学文字，非学员记录）：\n<reference>\n" + reference + "\n</reference>";
    await writeFile(resolve(output, `${name}-system.txt`), system);
    await writeFile(resolve(output, `${name}-user.txt`), user);
    const response = await gateway.complete({ system, user });
    // Preserve model content before JSON extraction, including malformed output.
    // Only message content is stored, never HTTP headers, credentials or .env.
    await writeFile(resolve(output, `${name}-response.txt`), response);
    return response;
  } });
  const started = Date.now();
  console.log(`${name}: requesting configured provider (${config.model})`);
  const arm: Arm = { label, model: config.model, generatedAt: new Date().toISOString(), elapsedMs: 0, systemHash: "", userHash: "" };
  try {
    arm.payload = await generator.generate(context);
    arm.gate = runQualityGate({ ...arm.payload, blueprint: context.blueprint, teachingNorms: context.teachingNorms, learningDesign: design });
  } catch (error: any) {
    // Do not persist upstream response bodies or credentials in failure reports.
    arm.failure = typeof error.reason === "string" ? error.reason : "EXPERIMENT_FAILED";
    arm.failureDetail = String(error.cause?.code ?? error.message?.match(/HTTP \d{3}/)?.[0] ?? (/^AI (Version 输出|服务返回)/.test(error.message ?? "") ? error.message : "no-safe-detail"));
    console.log(`${name}: safe failure detail ${arm.failureDetail}`);
  }
  arm.elapsedMs = Date.now() - started; arm.systemHash = hash(system); arm.userHash = hash(user);
  await writeFile(resultPath, JSON.stringify(arm, null, 2)); arms.push(arm);
  console.log(`${name}: ${arm.failure ?? (arm.gate?.ok ? "structural gate passed" : "structural gate failed")}, ${arm.elapsedMs}ms`);
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
function blockHtml(b: any): string {
  switch (b.type) {
    case "heading": return `<h3>${esc(b.text)}</h3>`;
    case "prose": case "reading-passage": return (b.paragraphs ?? []).map((p: string) => `<p>${esc(p)}</p>`).join("");
    case "list": case "summary": return `<${b.ordered ? "ol" : "ul"} class="${b.type === "summary" ? "summary" : ""}">${(b.items ?? b.points ?? []).map((p: string) => `<li>${esc(p)}</li>`).join("")}</${b.ordered ? "ol" : "ul"}>`;
    case "table": return `<div class="table-scroll"><table><thead><tr>${b.headers.map((h: string) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${b.rows.map((row: string[]) => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    case "callout": return `<aside class="callout ${esc(b.tone)}">${esc(b.text)}</aside>`;
    case "formula": return `<p><code>${esc(b.latex)}</code></p>`;
    case "code": return `<pre>${esc(b.code)}</pre>`;
    case "quote": return `<blockquote>${esc(b.text)}</blockquote>`;
    case "divider": return "<hr>";
    default: return `<pre>${esc(JSON.stringify(b, null, 2))}</pre>`;
  }
}
function inventory(arm: Arm) {
  const activities = arm.payload?.content.activities ?? [], questions = arm.payload?.questions.questions ?? [];
  const blocks = activities.flatMap(a => a.contentBlocks);
  return { activities: activities.length, blocks: blocks.length, tables: blocks.filter(b => b.type === "table").length, summaries: blocks.filter(b => b.type === "summary").length, questions: questions.length, serializedCharacters: JSON.stringify(arm.payload ?? {}).length };
}
function armHtml(arm: Arm) {
  if (!arm.payload) {
    if (arm.failureDetail === "EACCES") return `<aside class="callout warning"><strong>请求被本机网络权限拦截，尚未取得模型响应。</strong><p>错误明细：${esc(arm.failure)} / EACCES。这不是提示词质量或空内容结果。自动审批要求明确授权向项目配置的 AI 服务发送本次教学片段后，再重试两组生成。</p></aside>`;
    if (arm.failure === "INVALID_RESPONSE") return `<aside class="callout warning"><strong>输出格式未通过校验，本组没有可评审样本。</strong><p>本次外呼没有再遇到 EACCES；记录为 INVALID_RESPONSE。首次请求的原始响应未保存，不能定位具体格式问题。留存响应的能力已补齐，补采样后可据原文排查。</p></aside>`;
    return `<aside class="callout warning"><strong>请求未完成：${esc(arm.failure)}。</strong><p>安全错误明细：${esc(arm.failureDetail ?? "未记录")}。本组没有可评审的生成样本。</p></aside>`;
  }
  if (arm.gate && !arm.gate.ok) return `<p class="callout warning">质量门未通过；仅展示原始输出供诊断，不按有效课程呈现。</p><pre>${esc(JSON.stringify(arm.payload, null, 2))}</pre>`;
  return arm.payload.content.activities.map(a => `<section><h2>${esc(a.title)}</h2><p class="purpose">${esc(a.purpose)}</p>${a.contentBlocks.map(blockHtml).join("")}<div class="questions">${a.questionBindings.map(binding => {
    const q = arm.payload!.questions.questions.find(q => q.id === binding.questionId);
    if (!q) return "<p>题目引用缺失</p>";
    return `<article class="question"><h3>检查点 · ${binding.required ? "必做" : "可选"}</h3><p>${esc(q.prompt)}</p>${"choices" in q ? `<ul>${q.choices.map(c => `<li>${esc(c.text)}</li>`).join("")}</ul>` : `<p class="purpose">先用自己的话回答，再展开反馈。</p>`}<details><summary>查看答案与反馈（本页为对照预览）</summary>${"correctChoiceId" in q ? `<p>正确选项：${esc(q.choices.find(c => c.id === q.correctChoiceId)?.text)}</p>` : "accepted" in q ? `<p>可接受答案示例：${esc(q.accepted.values.join(" / "))}</p>` : ""}<p><strong>答对时：</strong>${esc(q.feedback.correct)}</p><p><strong>答错时：</strong>${esc(q.feedback.incorrect)}</p></details></article>`;
  }).join("")}</div></section>`).join("");
}
const legacyHtml = `<section><h2>事实—准则—行动框架</h2><p>研究员小林准备发布研究报告，同事转述“财务部朋友说下季度利润会超预期”。</p><table><thead><tr><th>步骤</th><th>问题</th><th>作用</th></tr></thead><tbody><tr><td>事实</td><td>发生了什么？信息来自哪里？谁受影响？</td><td>把故事拆成证据</td></tr><tr><td>准则</td><td>可能触发哪类职业行为准则？</td><td>找考试考点</td></tr><tr><td>行动</td><td>需要拒绝、披露、记录、隔离还是升级？</td><td>选最稳答案</td></tr></tbody></table><pre>伦理判断 = 事实识别 + 准则匹配 + 合规行动</pre><aside class="callout">旧记录有学员回答和教练反馈。此处仅展示公开教学片段，未把旧学员表现作为新模型能力。</aside></section>`;
const measurements = arms.map(a => ({ label: a.label, ...inventory(a), structuralGate: a.gate?.ok ?? false, failure: a.failure ?? null }));
await writeFile(resolve(output, "measurements.json"), JSON.stringify({ note: "内容清点，不是教学质量评分；单次采样不能证明稳定性", measurements }, null, 2));
const observedRoot = resolve(repoRoot, ".learning-studio/versions/c6d37ff92f5d0f5c8/syl-c7cedb8ca9354b05/v1/snap-9c5c8c45885941a4");
const observedContent = JSON.parse(await readFile(resolve(observedRoot, "content.json"), "utf8"));
const observedQuestions = JSON.parse(await readFile(resolve(observedRoot, "questions.json"), "utf8"));
const observedActivity = observedContent.activities[0];
const observedPayload: GeneratedVersionPayload = {
  content: { activities: [observedActivity] },
  questions: { questions: observedQuestions.questions.filter((q: any) => observedActivity.questionBindings.some((b: any) => b.questionId === q.id)) },
  summaryForNextVersion: "仅抽取历史样本供评审，不是本轮模型生成"
};
await writeFile(resolve(output, "observed-existing-sample.json"), JSON.stringify({ source: ".learning-studio/versions/c6d37ff92f5d0f5c8/syl-c7cedb8ca9354b05/v1/snap-9c5c8c45885941a4", note: "历史二级基础复习样本，与旧一级小节目标不同；仅做问题诊断，不能用于公平模型比较", payload: observedPayload }, null, 2));
const observedHtml = armHtml({ label: "历史样本", model: "not-established", generatedAt: "2026-09-21", elapsedMs: 0, systemHash: "", userHash: "", payload: observedPayload });
const target = JSON.parse(await readFile(resolve(output, "target-authored.json"), "utf8"));
const targetGate = runQualityGate({ ...target, blueprint: context.blueprint, teachingNorms: context.teachingNorms, learningDesign: design });
await writeFile(resolve(output, "target-validation.json"), JSON.stringify(targetGate, null, 2));
const targetHtml = `<section class="rubric"><h2>人工目标样稿：希望模型达到的教学展开</h2><p class="footnote">以下为本轮人工编写，非模型输出，不计入 A/B。结构质量门${targetGate.ok ? "通过" : "未通过"}，不代表经过领域准确性验收。先对这个具体目标提意见，再评审真实生成能否达到它。</p><div class="column">${armHtml({ label: target.label, model: "human-authored", generatedAt: "2026-10-08", elapsedMs: 0, systemHash: "", userHash: "", payload: target, gate: targetGate })}</div><p class="footnote">必做选择题只检查判断方向，不能证明能独立完成三步分析。自由文本题为可选；accepted 仅作示例，生产中精确匹配会有表达覆盖不足的问题，AI 判定与实际答题反馈须单独验收。</p></section>`;
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Learning Studio · 首轮教学质量对照</title><style>
:root{font-family:"Segoe UI","Microsoft YaHei",sans-serif;color:#183046;background:#f3f5f8;line-height:1.7}*{box-sizing:border-box}body{margin:0}header,main{max-width:1500px;margin:auto;padding:26px}header{padding-bottom:8px}h1{font-size:30px;margin:5px 0}h2{font-size:22px}h3{font-size:17px;margin-top:24px}p{margin:12px 0}.eyebrow{color:#426c85;font-size:13px;letter-spacing:2px}.intro{max-width:950px;color:#526779}.toolbar{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}button{font:inherit;border:1px solid #b8c8d5;border-radius:8px;padding:9px 16px;background:#fff;cursor:pointer}button[aria-pressed=true]{background:#183f59;color:white}.columns{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.column{min-width:0;background:#fff;border:1px solid #dce4eb;border-radius:12px;padding:22px}.label{font-weight:700;color:#24556c;border-bottom:1px solid #dce4eb;padding-bottom:15px;margin-bottom:20px}.badge{font-size:12px;color:#526779;display:block;font-weight:400;margin-top:7px}.purpose{color:#64778a;font-size:14px}table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:left;vertical-align:top;border-bottom:1px solid #dae4ec;padding:10px}th{background:#edf3f7}.table-scroll{overflow-x:auto}.callout{padding:14px;background:#edf6fa;border-left:4px solid #257898;margin:18px 0}.warning{background:#fff3de;border-color:#bb7b14}.question{border:1px solid #dce5ed;padding:16px;border-radius:8px;margin-top:18px}.question h3{margin-top:0}details{margin-top:12px}summary{cursor:pointer;color:#225c77}.summary{padding:20px 20px 20px 38px;background:#f0f7f3;border-radius:8px}pre{white-space:pre-wrap;background:#edf3f7;padding:14px;overflow-wrap:anywhere}code{overflow-wrap:anywhere}.rubric{margin-top:24px;padding:24px;background:white;border:1px solid #dce4eb;border-radius:12px}.rubric li{margin-bottom:8px}.plain .column{border-radius:0}.plain .column table{font-size:inherit}.plain .column th{background:transparent}.plain .column .callout,.plain .column .summary{background:transparent;border:0;padding:0}.plain .column .question{border:0;padding:0}.plain .column .callout{color:#64778a}.footnote{font-size:13px;color:#65798a}@media(max-width:1100px){.columns{grid-template-columns:1fr}.column{padding:20px}header,main{padding:18px}h1{font-size:25px}}
</style></head><body><header><div class="eyebrow">LEARNING STUDIO / QUALITY PROBE 01</div><h1>同一个小节，能否从“概述”变成“教会”？</h1><p class="intro">基准：CFA 旧课 Step 1「事实—准则—行动」。A/B 使用相同模型、固定小节目标与资料，只改变教学要求。该预览用于评审内容与展示，不写课程或学习进度。</p><div class="toolbar"><button id="styled" aria-pressed="true">阅读排版</button><button id="plain" aria-pressed="false">朴素排版近似</button></div><p class="footnote">“阅读排版”是实验展示方案，“朴素排版近似”也不是生产页面截图；两种模式显示同一份内容。模型配置：${esc(config.model)}。每组最多 1 次成功采样；失败不计作样本。</p></header><main><div class="columns"><article class="column"><div class="label">旧课 · 教学基准<span class="badge">来自旧 Markdown 的公开教学片段；HTML 原页是整版摘要</span></div>${legacyHtml}</article>${arms.map(a => `<article class="column"><div class="label">${esc(a.label)}<span class="badge">${a.failure ? "待真实生成 · 外呼受阻" : a.gate?.ok ? "结构质量门通过" : "结构质量门未通过"} · ${(a.elapsedMs / 1000).toFixed(1)} 秒 · ${inventory(a).blocks} 个块 / ${inventory(a).questions} 道题</span></div>${armHtml(a)}${a.gate && !a.gate.ok ? `<pre>${esc(a.gate.issues.join("\n"))}</pre>` : ""}</article>`).join("")}</div><section class="rubric"><h2>已核实的历史样本：案例与检查题脱节</h2><p class="footnote">以下为 9 月 21 日的 CFA 二级基础复习 Activity。它与旧 CFA 一级小节目标不同，仅用于诊断当前内容问题，不能据此给模型排名。不是本轮 A/B 生成。</p><div class="column">${observedHtml}</div></section><section class="rubric"><h2>评审时看这六件事</h2><ol><li><strong>目标：</strong>学完能否独立按三步拆案例，而非只记住三个词？</li><li><strong>具体性：</strong>能否指出人物、信息来源、已知事实与待确认事项？</li><li><strong>教学展开：</strong>是否把示范案例从事实到行动完整推导，并解释为什么？</li><li><strong>迁移：</strong>新案例是否真正检查同一能力，是否在正文泄露答案？</li><li><strong>反馈：</strong>是否告诉学习者依据、错误原因和下一步改进？</li><li><strong>阅读：</strong>框架、例题、练习是否能快速定位，表格在窄屏是否可读？</li></ol><p class="footnote">结构合规不等于教学正确；本轮没有核对最新官方考纲，不给考试准确性评分。旧课为教学风格基准，不是权威答案。未进行同条件 GPT 对照，也未检验多次生成稳定性。</p><p><a href="review.html">查看本轮证据与结论</a></p></section></main><script>for(const id of ['plain','styled'])document.getElementById(id).addEventListener('click',()=>{document.body.classList.toggle('plain',id==='plain');for(const other of ['plain','styled'])document.getElementById(other).setAttribute('aria-pressed',String(other===id))})</script></body></html>`;
let reportHtml = html.replace('<section class="rubric"><h2>评审时看这六件事</h2>', targetHtml + '<section class="rubric"><h2>评审时看这六件事</h2>');
if (arms[0]?.payload && arms[1]?.failure === "INVALID_RESPONSE") {
  reportHtml = reportHtml.replace('<div class="columns">', `<section class="rubric"><h2>本轮结论：A 可生成，B 尚不能比较</h2><p>A 通过结构质量门，但示范与短答接受答案把“标注为未经证实的信息”列为可选行动，遗漏对信息重大性与公开性的使用边界。结构通过不能据此视为合格教材。</p><p>B 返回 INVALID_RESPONSE，原始响应未保留，本轮不能比较 A/B 教学质量。已补响应留存；另一次补采样尚未执行。</p><p><a href="review.html">查看完整评审及 CFA 官方依据</a></p></section><div class="columns">`);
}
for (const arm of arms.filter(a => a.failure)) {
  const previousBadge = `${esc(arm.label)}<span class="badge">待真实生成 · 外呼受阻 · ${(arm.elapsedMs / 1000).toFixed(1)} 秒 · ${inventory(arm).blocks} 个块 / ${inventory(arm).questions} 道题`;
  const status = arm.failureDetail === "EACCES" ? "等待外发授权 · 尚未取得模型响应" : arm.failure === "INVALID_RESPONSE" ? `输出格式未通过校验 · ${(arm.elapsedMs / 1000).toFixed(1)} 秒` : "请求未完成 · 暂无可评审样本";
  reportHtml = reportHtml.replace(previousBadge, `${esc(arm.label)}<span class="badge">${status}`);
}
try {
  const review = JSON.parse(await readFile(resolve(output, "manual-review.json"), "utf8"));
  if (Date.parse(review.aGeneratedAt) === Date.parse(arms[0].generatedAt) && Date.parse(review.bGeneratedAt) === Date.parse(arms[1].generatedAt)) {
    const reviewHtml = `<section class="rubric"><h2>本轮人工评审：${esc(review.conclusion)}</h2><div class="table-scroll"><table><thead><tr><th>维度</th><th>A</th><th>B</th><th>结论</th></tr></thead><tbody>${review.rows.map((row: any) => `<tr><td>${esc(row.dimension)}</td><td>${esc(row.a)}</td><td>${esc(row.b)}</td><td>${esc(row.decision)}</td></tr>`).join("")}</tbody></table></div><p><a href="grading-evidence.json">实际判题证据</a> · <a href="teaching-response.txt">B 原始响应</a> · <a href="review.html">完整评审</a></p><p class="footnote">两组结构校验通过，但尚未达到教学质量验收标准；以下展示真实模型输出，问题内容保持原样供复核。</p></section>`;
    reportHtml = reportHtml.replace('<div class="columns">', reviewHtml + '<div class="columns">');
  }
} catch (error: any) { if (error.code !== "ENOENT") throw error; }
await writeFile(resolve(output, "comparison.html"), reportHtml);
console.log(`Report: ${resolve(output, "comparison.html")}`);
process.exitCode = arms.every(a => a.payload && a.gate?.ok) ? 0 : 2;
