/**
 * 一次性迁移脚本：为旧流程(shim/激活)创建的课程补建已批准 Contract。
 * 用法：npx tsx scripts/migrate-legacy-contract.ts <courseId>
 *
 * 背景：spec 2026-09-21 §13.5 起，正式 Version 生成要求大纲修订绑定**当前生效**的
 * 已批准 Contract。切片前经旧 userBrief 流程创建并激活的课程没有 Contract，版本
 * 生成会被 CONTRACT_NOT_APPROVED 拒绝。本脚本用该课程激活修订的 userBrief 作为
 * seed 生成 Contract Draft（含自纠重试），过确定性质量门后写为不可变 revision 并
 * 推进 current 指针。之后用正式 API 重新生成大纲并激活即可恢复版本生成能力。
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { ContractStore } from "../src/modules/syllabus/contract-store.js";
import { AiContractGenerator } from "../src/modules/syllabus/ai-contract-generator.js";
import { runContractQualityGate } from "../src/modules/syllabus/contract-quality-gate.js";
import { newContractRevisionId } from "../src/modules/syllabus/ids.js";
import { SyllabusStore } from "../src/modules/syllabus/syllabus-store.js";
import { aiGatewayConfigFromEnv, HttpAIGateway } from "../src/modules/ai/ai-gateway.js";
import type { ContractDraftRecord } from "../src/shared/syllabus-contracts.js";

const courseId = process.argv[2];
if (courseId === undefined || !/^[a-z0-9][a-z0-9-]*$/.test(courseId)) {
  console.error("用法：npx tsx scripts/migrate-legacy-contract.ts <courseId>");
  process.exit(1);
}

const runtimeRoot = process.env.LEARNING_STUDIO_RUNTIME_DIR
  ? resolve(process.env.LEARNING_STUDIO_RUNTIME_DIR)
  : join(process.cwd(), "..", "..", ".learning-studio");

function resolve(p: string): string {
  return p;
}

const syllabusStore = new SyllabusStore(join(runtimeRoot, "syllabus"), join(runtimeRoot, "versions"));
const contractStore = new ContractStore(join(runtimeRoot, "syllabus"));

// ① 读取课程当前激活修订，取 userBrief 作为 seed
const pointer = await syllabusStore.readCurrentPointer(courseId);
if (pointer.revisionNumber === null) throw new Error("该课程没有已激活的大纲修订");
const revision = await syllabusStore.readRevision(courseId, `rev-${pointer.revisionNumber}`);
if (revision === null) throw new Error("激活修订不可读");
const existing = await contractStore.readCurrentRevision(courseId);
if (existing !== null) {
  console.log(`已有已批准 Contract（${existing.manifest.contractRevisionId}），无需迁移。`);
  process.exit(0);
}
const seedText = revision.content.userBrief.trim();
console.log(`seed（取自激活修订 userBrief）：${seedText.slice(0, 60)}…`);

// ② 生成 Contract Draft（有界自纠重试，与服务层同语义）
const gatewayConfig = aiGatewayConfigFromEnv(process.env);
if (gatewayConfig === null) throw new Error("未配置 AI provider（LEARNING_STUDIO_AI_*）");
const generator = new AiContractGenerator(new HttpAIGateway(gatewayConfig));
const seed = { seed: seedText, references: revision.content.references ?? [], source: "user" } as const;

let draft: ContractDraftRecord | null = null;
let lastFailure = "";
for (let attempt = 1; attempt <= 2 && draft === null; attempt += 1) {
  const input = {
    courseId,
    draftRevision: 0,
    seed,
    ...(attempt === 1 ? {} : { feedback: `上一次输出被确定性校验拒绝，请修正后重新输出完整 JSON：${lastFailure}` })
  };
  try {
    const candidate = await generator.generate(input);
    const gate = runContractQualityGate({ draft: candidate });
    if (gate.ok) {
      draft = candidate;
      break;
    }
    lastFailure = gate.issues.join("；");
    console.error(`第 ${attempt} 次尝试未过质量门：${lastFailure}`);
  } catch (error) {
    console.error(`第 ${attempt} 次尝试失败：${error instanceof Error ? error.message : String(error)}`);
    if (attempt === 2) throw error;
  }
}
if (draft === null) throw new Error(`两次尝试均失败：${lastFailure}`);

// ③ 落盘：draft → 凭据 → 不可变 revision → current 指针 → 删草稿
const contractRevisionId = newContractRevisionId();
const requestHash = createHash("sha256").update(JSON.stringify({ courseId, body: { expectedDraftRevision: 0 } })).digest("hex");
await contractStore.writeDraft(courseId, { ...draft, courseId, draftRevision: 0 });
await contractStore.writeApproveStamp(courseId, { key: `migrate-${courseId}`, requestHash, contractRevisionId, revisionNumber: 1 });
const manifest = await contractStore.writeRevisionPackage(
  courseId,
  "rev-1",
  {
    seed: draft.seed,
    draftRevision: 0,
    contract: draft.contract,
    assumptions: draft.assumptions,
    evidence: draft.evidence,
    unresolved: draft.unresolved
  },
  contractRevisionId
);
await contractStore.writeCurrentPointer(courseId, manifest);
await contractStore.deleteDraft(courseId);

console.log(`迁移完成：courseId=${courseId}`);
console.log(`contractRevisionId=${manifest.contractRevisionId}`);
console.log("下一步：POST /api/authoring/courses/:id/syllabus/generate { contractRevisionId } → activate → 生成版本");
