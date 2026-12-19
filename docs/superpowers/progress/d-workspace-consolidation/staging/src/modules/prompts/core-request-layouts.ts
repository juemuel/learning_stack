import type { ContractGenerateInput } from "../syllabus/contract-generator.js";
import type { LearningDesignGenerateInput } from "../syllabus/learning-design-generator.js";
import type { OutlineGenerateInput } from "../syllabus/outline-generator.js";
import type { VersionGenerationContext } from "../generation/version-generator.js";
import type { AnswerJudgeInput } from "../learning/answer-judge.js";
import type { LearningDesignContract } from "../../shared/syllabus-contracts.js";
import { formatGroundingForPrompt } from "../syllabus/grounding.js";
import { promptText, type PromptSnapshot } from "./prompt-bundle.js";
export function contractRequest(input: ContractGenerateInput, snapshot: PromptSnapshot) {
    const grounding = formatGroundingForPrompt(input.seed.references ?? [], snapshot);
    const sections = [
      promptText(snapshot, "course-contract.user.01.guidance", { value0: input.seed.seed }),
      grounding.promptText === "" ? "" : promptText(snapshot, "course-contract.user.02.guidance", { value0: grounding.promptText }),
      input.current === null || input.current === undefined
        ? ""
        : promptText(snapshot, "course-contract.user.03.guidance", { value0: JSON.stringify(input.current.contract, null, 2) }),
      input.feedback ? promptText(snapshot, "course-contract.user.04.guidance", { value0: input.feedback }) : "",
      input.current === null || input.current === undefined
        ? promptText(snapshot, "course-contract.user.05.guidance")
        : promptText(snapshot, "course-contract.user.06.guidance")
    ];
    const user = sections.filter((section) => section !== "").join("\n\n");

return { system: promptText(snapshot, "course-contract.system.guidance"), user };
}
export function designRequest(input: LearningDesignGenerateInput, snapshot: PromptSnapshot) {
    const grounding = formatGroundingForPrompt(input.references, snapshot);
    const sections = [
      promptText(snapshot, "learning-design.user.01.guidance", { value0: input.userBrief }),
      grounding.promptText === "" ? "" : promptText(snapshot, "learning-design.user.02.guidance", { value0: grounding.promptText }),
      input.current === null
        ? ""
        : promptText(snapshot, "learning-design.user.03.guidance", { value0: JSON.stringify(input.current, null, 2) }),
      input.feedback ? promptText(snapshot, "learning-design.user.04.guidance", { value0: input.feedback }) : "",
      input.current === null
        ? promptText(snapshot, "learning-design.user.05.guidance")
        : promptText(snapshot, "learning-design.user.06.guidance")
    ];
    const user = sections.filter((section) => section !== "").join("\n\n");

return { system: promptText(snapshot, "learning-design.system.guidance"), user };
}
export function outlineRequest(input: OutlineGenerateInput, snapshot: PromptSnapshot, contract: LearningDesignContract) {
    const grounding = formatGroundingForPrompt(input.references ?? [], snapshot);
    const sections = [
      promptText(snapshot, "course-outline.user.01.guidance", { value0: input.userBrief }),
      input.approvedContract === undefined
        ? promptText(snapshot, "course-outline.user.02.guidance", { value0: JSON.stringify(contract, null, 2) })
        : promptText(snapshot, "course-outline.user.03.guidance", { value0: JSON.stringify(contract, null, 2) }),
      grounding.promptText === "" ? "" : promptText(snapshot, "course-outline.user.04.guidance", { value0: grounding.promptText }),
      input.base === null ? "" : promptText(snapshot, "course-outline.user.05.guidance", { value0: JSON.stringify(input.base, null, 2) }),
      input.feedback ? promptText(snapshot, "course-outline.user.06.guidance", { value0: input.feedback }) : "",
      input.base === null
        ? promptText(snapshot, "course-outline.user.07.guidance")
        : promptText(snapshot, "course-outline.user.08.guidance")
    ];
    const user = sections.filter((section) => section !== "").join("\n\n");

return { system: promptText(snapshot, "course-outline.system.guidance"), user };
}
export function versionRequest(input: VersionGenerationContext, snapshot: PromptSnapshot) {
    const { blueprint, teachingNorms, learningDesign, previousSummaries } = input;
    const user = [
      promptText(snapshot, "version-content.user.01.guidance", { value0: JSON.stringify(blueprint, null, 2) }),
      promptText(snapshot, "version-content.user.02.guidance", { value0: JSON.stringify(learningDesign, null, 2) }),
      promptText(snapshot, "version-content.user.03.guidance", { value0: JSON.stringify(teachingNorms, null, 2) }),
      previousSummaries.length > 0 ? promptText(snapshot, "version-content.user.04.guidance", { value0: previousSummaries.join("；") }) : "",
      promptText(snapshot, "version-content.user.05.guidance")
    ]
      .filter((part) => part !== "")
      .join("\n\n");

return { system: promptText(snapshot, "version-content.system.guidance"), user };
}
export function judgeRequest(input: AnswerJudgeInput, snapshot: PromptSnapshot) {
    const user = [
      promptText(snapshot, "answer-judge.user.01.guidance", { value0: input.prompt }),
      promptText(snapshot, "answer-judge.user.02.guidance", { value0: input.acceptedValues.join("；") }),
      promptText(snapshot, "answer-judge.user.03.guidance", { value0: input.answer }),
      promptText(snapshot, "answer-judge.user.04.guidance", { value0: input.languageStyle ?? promptText(snapshot,"shared.default-language.guidance") })
    ].join("\n");

return { system: promptText(snapshot, "answer-judge.system.guidance"), user };
}
