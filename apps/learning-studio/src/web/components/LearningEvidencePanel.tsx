import type { LearningEvidenceSummary } from "../../shared/learning-evidence-contracts.js";

export function LearningEvidencePanel({ evidence }: { evidence: LearningEvidenceSummary | null | undefined }) {
  return <section className="learning-evidence-panel" aria-labelledby="learning-evidence-heading">
    <h2 id="learning-evidence-heading">本章学习证据</h2>
    {!evidence ? <p className="muted">这份历史记录未保存可核对的作答证据，可以继续回看已保存的学习内容。</p> : evidence.answeredCheckpoints === 0 ?
      <p className="muted">本章没有已保存的作答记录。章节完成记录与作答证据分别呈现。</p> : <>
        <p className="muted">根据本章原题的实际判定记录汇总，同一检查点多次作答只计一项。</p>
        <dl className="evidence-metrics">
          <div><dt>已作答检查点</dt><dd>{evidence.answeredCheckpoints}</dd></div>
          <div><dt>最终答对</dt><dd>{evidence.correctCheckpoints}</dd></div>
          <div><dt>订正后答对</dt><dd>{evidence.correctedCheckpoints}</dd></div>
          <div><dt>仍需巩固</dt><dd>{evidence.needsPracticeCheckpoints}</dd></div>
        </dl>
        <p className="evidence-explanation">订正后答对已包含在最终答对中；本章题目表现与长期掌握程度分别记录。</p>
        {evidence.selfAssessedCheckpoints > 0 && <p className="evidence-explanation">另有 {evidence.selfAssessedCheckpoints} 个自评或回忆检查点，按自评记录单独呈现。</p>}
        <details className="evidence-history" open={evidence.items.length <= 6}>
          <summary>作答与订正记录（{evidence.items.length} 项）</summary>
          <ul>{evidence.items.map((item, index) => <li key={`${item.activityId}:${index}`}>
            <div className="evidence-item-heading"><a href={`#completed-activity-${encodeURIComponent(item.activityId)}`}>{item.activityTitle}</a>
              <span className={`evidence-item-result is-${item.result}`}>{item.result === "correct" ? item.corrected ? "订正后答对" : "答对" : item.result === "incorrect" ? "仍需巩固" : item.result === "self-checked" ? "已自评" : "已回忆"}</span></div>
            <p>{item.prompt}</p><span className="muted">实际作答 {item.attemptCount} 次</span>
          </li>)}</ul>
        </details>
      </>}
  </section>;
}
