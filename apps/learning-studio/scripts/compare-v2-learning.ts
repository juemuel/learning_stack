/** Local architecture/quality probe. No provider calls or production state writes.
 * pnpm exec tsx scripts/compare-v2-learning.ts (from apps/learning-studio)
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { versionSnapshotContentSchema, questionSetSchema, validateSnapshotConsistency, type ContentBlock, type Activity, type Question } from "../src/shared/version-contracts.js";
import { judgeAnswer } from "../src/shared/question-judging.js";

// Narrow the locally used jsdom API; this repo does not bundle @types/jsdom.
const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (source: string) => { window: { document: Document; close(): void } };
};

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(appRoot, "../..");
const output = resolve(repoRoot, "docs/superpowers/quality/2026-10-08-v2");
await mkdir(output, { recursive: true });
const source = await readFile(resolve(repoRoot, "data/cfa/level-1/docs/v2_learn.html"), "utf8");
const dom = new JSDOM(source);
const doc = dom.window.document;
const panels = [...doc.querySelectorAll("main > section > article.panel")];
if (panels.length !== 5) throw new Error("Expected V2's five teaching panels; review source mapping before regenerating this probe.");
let sequence = 0;
function blocksFrom(element: Element): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  for (const child of [...element.children]) {
    const blockId = `v2-block-${++sequence}`, text = child.textContent?.trim() ?? "";
    if (!text || child.classList.contains("badge")) continue;
    if (/^H[1-3]$/.test(child.tagName)) blocks.push({ type: "heading", blockId, level: 2, text });
    else if (child.tagName === "TABLE") blocks.push({ type: "table", blockId, headers: [...child.querySelectorAll("thead th")].map(e => e.textContent!.trim()), rows: [...child.querySelectorAll("tbody tr")].map(row => [...row.querySelectorAll("td")].map(e => e.textContent!.trim())) });
    else if (child.classList.contains("formula")) blocks.push({ type: "formula", blockId, latex: text.replace(/\*/g, "\\times").replace(/\^N/g, "^{N}") });
    else if (child.classList.contains("callout")) blocks.push({ type: "callout", blockId, tone: child.classList.contains("warn") ? "warning" : "tip", text });
    else blocks.push({ type: "prose", blockId, paragraphs: [text] });
  }
  return blocks;
}
const experiment = [...doc.querySelectorAll("aside .panel")].find(e => e.querySelector("h2")?.textContent === "小实验");
if (!experiment) throw new Error("Original experiment panel is missing.");
const activities: Activity[] = [
  { id: "v2-act-1", title: "Step 1 · 时间价值：把钱换算到同一时点", kind: "concept", purpose: "理解现值、未来值、每期利率与期数的对应关系。", contentBlocks: panels.slice(0, 3).flatMap(blocksFrom), questionBindings: [], completionRule: { type: "content-read" } },
  { id: "v2-act-2", title: "Step 2 · 复利：利息也会生利息", kind: "concept", purpose: "计算两年复利，解释它与单利的差异。", contentBlocks: [...panels.slice(3).flatMap(blocksFrom), ...blocksFrom(experiment)], questionBindings: [
    { bindingId: "v2-check-amount", questionId: "v2-q-amount", placement: "activity-end", required: true, order: 0 },
    { bindingId: "v2-check-reason", questionId: "v2-q-reason", placement: "activity-end", required: true, order: 1 }
  ], completionRule: { type: "required-questions-correct" } }
];
// Original numeric checkpoint, plus a locally authored explanation choice question.
// These are assessment designs for review, not generated questions or migrated progress.
const questions: Question[] = [
  { id: "v2-q-amount", type: "short-answer", prompt: "PV=200，年利率 r=5%，N=2，两年后的 FV 是多少？请只填写数值，保留两位小数。", accepted: { normalize: "trim", values: ["220.50", "220.5"] }, aiEnhanceFeedback: false, feedback: { correct: "200 × 1.05² = 220.50。第二年计息本金是 210。", incorrect: "先算第一年：200 × 1.05 = 210；第二年应对 210 再乘 1.05。" }, knowledgePointIds: ["compound-interest"], reviewable: true },
  { id: "v2-q-reason", type: "single-choice", prompt: "同一案例中，为什么两年复利结果比单利计算 200 + 200 × 5% × 2 更大？", choices: [ { id: "interest-on-interest", text: "第一年利息 10 元，在第二年继续赚取 5% 的利息。" }, { id: "rate-change", text: "第二年的年利率比第一年提高。" }, { id: "extra-deposit", text: "账户第二年额外存入了本金。" } ], correctChoiceId: "interest-on-interest", feedback: { correct: "10 × 5% = 0.50。利率不变，变化的是第二年计息的本金。", incorrect: "本例利率一直是 5%，也没有额外存款；比较第二年计息的本金：单利只算 200，复利算 210。" }, knowledgePointIds: ["compound-interest"], reviewable: true }
];
const content = versionSnapshotContentSchema.parse({ activities });
const questionSet = questionSetSchema.parse({ questions });
const issues = validateSnapshotConsistency({ content, questions: questionSet });
if (issues.length) throw new Error(issues.join("\n"));
const validation = { schema: "passed", referencesAndCompletionRules: "passed", note: "只验证映射试验的结构与引用，不是 AI 生成质量门或真实学习会话验收", numericExamples: [ { answer: "220.50", result: judgeAnswer(questions[0], "220.50") }, { answer: "220", result: judgeAnswer(questions[0], "220") }, { answer: "复利", result: judgeAnswer(questions[0], "复利") } ] };
await writeFile(resolve(output, "mapped-content.json"), JSON.stringify({ provenance: "旧 V2 公开教学正文的确定性映射，非 AI 输出；数值题规范化与解释选择题为人工评审设计", scope: "仅现有 Step 1–2，不是旧 V2 的完整 VersionSnapshot", content, questions: questionSet }, null, 2));
await writeFile(resolve(output, "validation.json"), JSON.stringify(validation, null, 2));
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
function renderBlock(b: ContentBlock): string {
  switch (b.type) {
    case "heading": return `<h3>${esc(b.text)}</h3>`;
    case "prose": return b.paragraphs.map(p => `<p>${esc(p)}</p>`).join("");
    case "formula": return `<div class="formula">${esc(b.latex).replace(/\\times/g, "×").replace(/\^\{N\}/g, "<sup>N</sup>")}</div>`;
    case "table": return `<div class="table-scroll"><table><thead><tr>${b.headers.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${b.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    case "callout": return `<aside class="callout">${esc(b.text)}</aside>`;
    default: throw new Error(`Unexpected mapped block: ${b.type}`);
  }
}
function renderActivity(a: Activity, index: number): string {
  // Heading groups are a presentation convention, not a new schema entity.
  const groups: ContentBlock[][] = [];
  for (const b of a.contentBlocks) { if (b.type === "heading" || groups.length === 0) groups.push([]); groups.at(-1)!.push(b); }
  const experimentGroups = groups.filter(g => g[0].type === "heading" && g[0].text === "小实验");
  const teachingGroups = groups.filter(g => !experimentGroups.includes(g));
  const checkpoints = a.questionBindings.map(binding => {
    const q = questions.find(q => q.id === binding.questionId)!;
    return `<article class="question"><h3>${q.type === "short-answer" ? "检查点 1 · 数值计算" : "检查点 2 · 解释原因"}</h3><p>${esc(q.prompt)}</p>${q.type === "single-choice" ? `<ul>${q.choices.map(c => `<li>${esc(c.text)}</li>`).join("")}</ul>` : ""}<details><summary>展开参考答案与讲解</summary><p>${esc(q.feedback.correct)}</p><p class="muted">本页只展示评审样稿；没有提交答案或记录学习进度。</p></details></article>`;
  }).join("");
  return `<section id="activity-${index}" class="activity" ${index ? "hidden" : ""}><h2>${esc(a.title)}</h2><p class="muted">${esc(a.purpose)}</p><div class="lesson-layout"><div class="teaching">${teachingGroups.map(g => `<article class="card">${g.map(renderBlock).join("")}</article>`).join("")}</div><aside class="practice"><article class="card"><h3>这一小步的目标</h3><p>${esc(a.purpose)}</p><p>教学文件已存在；切换小步只改变展示。本试验没有调用 AI。</p></article>${experimentGroups.map(g => `<article class="card">${g.map(renderBlock).join("")}</article>`).join("")}${checkpoints || '<article class="card"><h3>内容型活动</h3><p>原记录将进入下一步视为确认理解。本映射采用 content-read；它只证明阅读推进，不证明计算能力已掌握。</p></article>'}</aside></div></section>`;
}
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>V2 学习对照 · Step 与 Activity</title><style>
*{box-sizing:border-box}body{margin:0;background:#f5f7fb;color:#1d3043;font:16px/1.7 "Segoe UI","Microsoft YaHei",sans-serif}header,main{max-width:1220px;padding:24px;margin:auto}header{padding-bottom:0}h1{font-size:28px}h2{font-size:23px}h3{font-size:20px;margin:0 0 12px}.muted{color:#647589;font-size:14px}.notice{padding:14px;background:#fff5de;border-left:4px solid #b98117}button{font:inherit;padding:10px 16px;margin:5px 6px 5px 0;border-radius:8px;border:1px solid #b6c7d6;background:white;cursor:pointer}button[aria-pressed=true],button[aria-selected=true]{background:#245675;color:white}.toolbar{margin:18px 0}.lesson-layout{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(290px,.65fr);gap:20px;align-items:start}.practice{position:sticky;top:16px}.card,.question,.analysis{background:white;border:1px solid #d9e3ec;border-radius:10px;padding:20px;margin-bottom:16px}.formula{font-size:24px;font-weight:700;color:#245675;margin:14px 0}.callout{background:#eef5fd;border-left:4px solid #3773aa;padding:14px;margin:14px 0}p{white-space:pre-line;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;font-size:14px}th,td{padding:10px;text-align:left;vertical-align:top;border-bottom:1px solid #dce4ec}th{background:#edf4fa}.table-scroll{overflow-x:auto}summary{cursor:pointer;color:#245675}a{color:#245675}.plain .lesson-layout{grid-template-columns:1fr;max-width:760px}.plain .practice{position:static}.plain .card,.plain .question{border:0;border-radius:0;background:transparent;padding:0}.plain .formula{font-size:16px;font-weight:400;color:inherit;font-family:monospace}.plain .callout{background:transparent;border:0;padding:0;color:#647589}.plain .teaching .card{margin-bottom:20px}[hidden]{display:none!important}@media(max-width:860px){header,main{padding:16px}.lesson-layout{grid-template-columns:1fr}.practice{position:static}.formula{font-size:21px}h1{font-size:24px}}
</style></head><body><header><p class="muted">LEARNING STUDIO / V2 QUALITY & ARCHITECTURE PROBE</p><h1>V2 时间价值 → 复利：生成整版，学习逐步</h1><p class="notice">本页是旧 V2 前两步的本地映射与展示试验，非 AI 输出、非正式课程。两步数据同时存在，按钮只切换学习窗口；不调用模型，不写学习进度。未把两步冒充为整版 V2。</p><p><a href="../../../../data/cfa/level-1/docs/v2_learn.html">打开原版 V2 HTML</a> · <a href="analysis.html">查看层级映射与生成方案</a> · <a href="mapped-content.json">查看结构化映射</a></p><div class="toolbar"><button id="styled" aria-pressed="true">卡片与练习分栏建议</button><button id="plain" aria-pressed="false">现有朴素渲染近似</button></div><nav aria-label="两步对照"><button data-step="0" aria-selected="true">Step 1 / Activity 1 · 时间价值</button><button data-step="1" aria-selected="false">Step 2 / Activity 2 · 复利</button></nav><p class="muted" id="current">当前对照窗口：Step 1。两个按钮均可点击以便评审，不模拟生产的顺序解锁。</p></header><main>${activities.map(renderActivity).join("")}<section class="analysis"><h2>这份对照验证什么？</h2><p>一个 Step 可以包含多张讲解卡。卡片由 heading 与后续块分组，仍属于同一 Activity。切换 Activity 时，数据不被覆盖；只把另一组内容放到当前窗口。</p><p>Step 2 的原始检查点有“计算结果”和“解释差异”两个目标。本样稿保留数值题，并把解释题改写为必做选择题，检查利息再计息的原因；选择题只能证明识别解释，不等于能自主复述。本试验只做部分结构校验，不声称学习闭环已验收。</p><p class="muted">公式显示只处理本例所需的乘号和指数，不是正式数学渲染器。朴素模式是近似对照，不是生产页面截图。未进行浏览器视觉验收。</p></section></main><script>for(const mode of ['plain','styled'])document.getElementById(mode).addEventListener('click',()=>{document.body.classList.toggle('plain',mode==='plain');for(const id of ['plain','styled'])document.getElementById(id).setAttribute('aria-pressed',String(id===mode))});for(const button of document.querySelectorAll('[data-step]'))button.addEventListener('click',()=>{const index=Number(button.dataset.step);for(const panel of document.querySelectorAll('.activity'))panel.hidden=panel.id!=='activity-'+index;for(const b of document.querySelectorAll('[data-step]'))b.setAttribute('aria-selected',String(b===button));document.getElementById('current').textContent='当前对照窗口：Step '+(index+1)+'。已切换展示，未重新生成内容。'})</script></body></html>`;
await writeFile(resolve(output, "comparison.html"), html);
dom.window.close();
console.log(JSON.stringify({ report: resolve(output, "comparison.html"), activities: activities.length, blocksPerActivity: activities.map(a => a.contentBlocks.length), questions: questions.length, validation }, null, 2));
