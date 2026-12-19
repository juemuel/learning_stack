import {it,expect} from "vitest";
import { DEFAULT_FLOW_TRANSFERS, validateFlowTransferBundle, processFlowTransfer } from "../../src/modules/prompts/prompt-flow-transfers.js";
it("executes the same typed mapping in preview and execution and rejects protected fields",()=>{
 const bundle=structuredClone(DEFAULT_FLOW_TRANSFERS);const input={seed:{userBrief:"seed",references:[]},contract:{competencyGoal:"goal"},seedHistory:{previousSummaries:[],history:[]}};
 expect(processFlowTransfer("outline-input-transfer",bundle,input).output).toEqual({userBrief:"seed",references:[]});
 (bundle.steps["outline-input-transfer"].safeOps[0] as any).source="flow.contract";(bundle.steps["outline-input-transfer"].safeOps[0] as any).pointer="/competencyGoal";
 expect(processFlowTransfer("outline-input-transfer",bundle,input).output).toEqual({userBrief:"goal",references:[]});
 (bundle.steps["outline-input-transfer"].safeOps[0] as any).target="originalRequest";expect(()=>validateFlowTransferBundle(bundle)).toThrow();
});
