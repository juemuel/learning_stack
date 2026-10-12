import { useState } from "react";

const labels: Record<string, string> = {
  activity: "活动", title: "标题", purpose: "用途", progression: "进阶", inferredGoals: "推定目标",
  assumptions: "假设", versions: "版本", activities: "活动列表", contentBlocks: "教材内容",
  paragraphs: "段落", text: "文字", questions: "题目", prompt: "题干", choices: "选项",
  feedback: "反馈", correct: "答对反馈", incorrect: "答错反馈", teachingSummary: "教学摘要",
  coveredGoals: "覆盖目标", headers: "表头", rows: "表格行", entries: "条目",
  completionRule: "完成规则", questionBindings: "题目关联", type: "类型", kind: "种类",
  correctChoiceId: "正确选项", correctChoiceIds: "正确选项", competencyGoal: "能力目标",
};
const labelFor = (key: string) => labels[key] ? `${labels[key]}（${key}）` : key;
function previewTitle(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const record = value as Record<string, unknown>;
  const title = record.title ?? record.text ?? record.prompt;
  return typeof title === "string" ? ` · ${title.slice(0, 60)}${title.length > 60 ? "…" : ""}` : "";
}
function ReadableField({ label, value }: { label: string; value: unknown }) {
  const [open, setOpen] = useState(label === "活动（activity）");
  const container = value !== null && typeof value === "object";
  const longText = typeof value === "string" && value.length > 300;
  if (!container && !longText) return <div><span className="prompt-readable-label">{label}</span><p className="prompt-readable-text">{value === null ? "null" : String(value)}</p></div>;
  const count = container ? Array.isArray(value) ? value.length : Object.keys(value).length : 0;
  return <div><details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label} · {container ? `${Array.isArray(value) ? "列表" : "对象"} · ${count} 项` : `完整文字 · ${(value as string).length} 字符`}</summary>
    {!container && !open && <p className="prompt-readable-text muted">{(value as string).slice(0, 160)}…</p>}
    {open && (container ? <ReadableEntries value={value as object}/> : <p className="prompt-readable-text">{value as string}</p>)}
  </details></div>;
}
function ReadableEntries({ value }: { value: object }) {
  const [limit, setLimit] = useState(8);
  const array = Array.isArray(value);
  const entries = array ? value.map((item, index) => [String(index), item] as const) : Object.entries(value);
  return <div className="prompt-readable-fields">{entries.slice(0, limit).map(([key, item]) => <ReadableField key={key} label={array ? `第 ${Number(key) + 1} 项${previewTitle(item)}` : labelFor(key)} value={item}/>)}
    {entries.length > limit && <div><button type="button" className="button secondary" onClick={() => setLimit(previous => previous + 8)}>显示更多字段（还有 {entries.length - limit} 项）</button></div>}
    {entries.length === 0 && <p>{array ? "空列表" : "空对象"}</p>}
  </div>;
}
/** Lazy disclosure preserves every actual field; complete source JSON remains adjacent. */
export function PromptReadableValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <p>尚无内容。</p>;
  if (typeof value !== "object") return typeof value === "string" && value.length > 300 ? <div className="prompt-readable-fields"><ReadableField label="文字" value={value}/></div> : <p className="prompt-readable-text">{String(value)}</p>;
  return <ReadableEntries value={value}/>;
}
