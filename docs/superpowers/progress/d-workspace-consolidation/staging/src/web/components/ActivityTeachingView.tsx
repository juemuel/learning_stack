import type {LearningViewDTO} from '../api/learning-client.js';
import {TeachingSections} from './TeachingSections.js';
export interface ActivityTeachingViewProps {
 activity:LearningViewDTO['activities'][number]; questions:LearningViewDTO['questions']; answers:Record<string,unknown>; outcomes:Record<string,{result:string;feedback:string;judgedBy?:string}>; satisfiedBindings:ReadonlySet<string>; busyBindingId:string|null; error?:string|null; allowRecall?:boolean; practiceInstruction?:string; onAnswerChange:(bindingId:string,answer:unknown)=>void; onSubmit:(bindingId:string)=>void;
}
function anchorBlockIdOf(placement: unknown): string | null {
  if (placement !== null && typeof placement === "object" && "anchorBlockId" in placement) {
    const value = (placement as { anchorBlockId?: unknown }).anchorBlockId;
    return typeof value === "string" ? value : null;
  }
  return null;
}


/** Pure display shared by formal learning and isolated workbench previews. */
export function ActivityTeachingView({activity,questions,answers,outcomes,satisfiedBindings,busyBindingId,error=null,allowRecall=true,practiceInstruction='完成本活动要求的作答后继续。',onAnswerChange,onSubmit}:ActivityTeachingViewProps){
  const sortedBindings = activity.questionBindings.slice().sort((a, b) => a.order - b.order);

  /** 单 binding 渲染单元（锚点题与收尾题共用；design §5「BindingQuestion」）。 */
  const renderBindingQuestion = (
    binding: (typeof sortedBindings)[number],
    question: NonNullable<LearningViewDTO["questions"][number]>
  ) => {
    {
      const satisfied = satisfiedBindings.has(binding.bindingId);
      const feedback = outcomes[binding.bindingId];
      return (
        <div key={binding.bindingId} className="teaching-checkpoint">
              <p>
                <strong>{question.prompt}</strong>
                {binding.required ? "" : <span className="muted">（可选）</span>}
              </p>
              {question.type === "single-choice" && (
                <div>
                  {question.choices!.map((choice) => (
                    <label key={choice.id}>
                      <input
                        type="radio"
                        name={binding.bindingId}
                        checked={answers[binding.bindingId] === choice.id}
                        disabled={satisfied}
                        onChange={() => onAnswerChange(binding.bindingId,choice.id)}
                      />
                      {choice.text}
                    </label>
                  ))}
                </div>
              )}
              {question.type === "multiple-choice" && (
                <div>
                  {question.choices!.map((choice) => (
                    <label key={choice.id}>
                      <input
                        type="checkbox"
                        checked={((answers[binding.bindingId] as string[]) ?? []).includes(choice.id)}
                        disabled={satisfied}
                        onChange={(event) =>
                          onAnswerChange(binding.bindingId,event.target.checked ? [...((answers[binding.bindingId] as string[]) ?? []),choice.id] : ((answers[binding.bindingId] as string[]) ?? []).filter(id=>id!==choice.id))
                        }
                      />
                      {choice.text}
                    </label>
                  ))}
                </div>
              )}
              {question.type === "short-answer" && (
                <input
                  type="text"
                  value={(answers[binding.bindingId] as string) ?? ""}
                  disabled={satisfied}
                  onChange={(event) => onAnswerChange(binding.bindingId,event.target.value)}
                />
              )}
              {question.type === "self-check" && (
                <ul>
                  {question.rubric!.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              )}
              {allowRecall && question.type === "recall-prompt" && <textarea aria-label="回忆内容" maxLength={4000} value={(answers[binding.bindingId] as string) ?? ""} onChange={event => onAnswerChange(binding.bindingId,event.target.value)} />}
              {question.type === "recall-prompt" && (
                <ul>
                  {question.hints!.map((hint, index) => (
                    <li key={index}>{hint}</li>
                  ))}
                </ul>
              )}

              {!satisfied && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busyBindingId !== null}
                  onClick={() => onSubmit(binding.bindingId)}
                >
                  {question.type === "self-check" ? "自评完成" : question.type === "recall-prompt" ? "已回忆" : "提交答案"}
                </button>
              )}
              {feedback !== undefined && (
                <p role="status" className={feedback.result === "correct" ? "muted" : "error-panel"}>
                  {feedback.result === "correct" ? "✓ " : feedback.result === "incorrect" ? "✗ " : ""}
                  {feedback.feedback}
                  {feedback.judgedBy === "ai" && (
                    <>
                      {" · "}
                      <span className="muted">AI 判定</span>
                    </>
                  )}
                </p>
              )}
              {satisfied && <p className="muted">✓ 已答对</p>}
            </div>
      );
    }
  };

  const endBindings = sortedBindings.filter(binding => anchorBlockIdOf(binding.placement) === null && questions.some(question => question.id === binding.questionId));
  return (
    <div className={endBindings.length ? "activity-teaching-layout" : "activity-teaching-layout content-only"}>
      <div className="activity-teaching-main">
        {error && <p role="alert" className="error-panel">{error}</p>}
        <TeachingSections blocks={activity.contentBlocks} afterBlock={block => sortedBindings
          .filter(binding => anchorBlockIdOf(binding.placement) === block.blockId)
          .map(binding => {
            const question = questions.find(entry => entry.id === binding.questionId);
            return question === undefined ? null : renderBindingQuestion(binding, question);
          })} />
      </div>
      {endBindings.length > 0 && <aside className="activity-teaching-practice" aria-label="活动检查点">
        <h3>检查点</h3>
        <p className="muted">{practiceInstruction}</p>
        {endBindings.map(binding => renderBindingQuestion(binding, questions.find(entry => entry.id === binding.questionId)!))}
      </aside>}
    </div>
  );
}
