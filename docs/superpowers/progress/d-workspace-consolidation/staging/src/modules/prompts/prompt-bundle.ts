import { createHash } from "node:crypto";
import type { AIGatewayRequest } from "../ai/ai-gateway.js";
import type { PromptBundle, PromptNodeId, PromptRevision } from "../../shared/prompt-contracts.js";
import accepted from "./defaults/accepted.json" with { type: "json" };
import development from "./defaults/development.json" with { type: "json" };
export interface PromptSnapshot extends PromptRevision {}
export interface PromptSource { capture(): PromptSnapshot; recordUse(snapshot: PromptSnapshot, nodeId: PromptNodeId, request: AIGatewayRequest, operationId?: string): Promise<void>; }
export const ACCEPTED_PROMPTS = Object.freeze({...accepted,texts:Object.freeze({...accepted.texts})}) as PromptBundle;
export const DEVELOPMENT_PROMPTS = Object.freeze({...development,texts:Object.freeze({...development.texts})}) as PromptBundle;
export const MAX_BUNDLE_BYTES = 400_000;
export function canonicalJson(value: unknown): string { if (Array.isArray(value)) return "["+value.map(canonicalJson).join(",")+"]"; if (value && typeof value === "object") return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonicalJson((value as Record<string, unknown>)[k])).join(",")+"}"; return JSON.stringify(value); }
export function contentHash(value: unknown): string { return createHash("sha256").update(canonicalJson(value)).digest("hex"); }
const token = /\{\{([^{}]+)\}\}/g;
function variables(text: string): string[] { return [...text.matchAll(token)].map(m=>m[1]!); }
export function validatePromptBundle(value: unknown): PromptBundle {
 if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid prompt bundle");
 const obj=value as Record<string, unknown>;
 const keys=Object.keys(obj).sort().join(",");
 if((keys!=="baseProfile,schemaVersion,texts" && keys!=="baseProfile,requestLayout,schemaVersion,texts") || (Object.hasOwn(obj,"requestLayout") && obj.requestLayout!=="compact-v1") || obj.schemaVersion!==1 || (obj.baseProfile!=="accepted"&&obj.baseProfile!=="development") || !obj.texts || typeof obj.texts!=="object" || Array.isArray(obj.texts)) throw new Error("Invalid prompt bundle fields");
 const baseline=obj.baseProfile==="accepted"?ACCEPTED_PROMPTS:DEVELOPMENT_PROMPTS;
 const texts=obj.texts as Record<string,string>;
 if(Object.keys(texts).sort().join("\n")!==Object.keys(baseline.texts).sort().join("\n")) throw new Error("Unknown or missing prompt part");
 if(Buffer.byteLength(JSON.stringify(obj))>MAX_BUNDLE_BYTES) throw new Error("Prompt bundle too large");
 for(const [key,text] of Object.entries(texts)) {
  if(typeof text!=="string" || !text.trim() || text.length>80_000) throw new Error("Empty or oversized prompt part: "+key);
  if(key.includes(".schema") && text!==baseline.texts[key]) throw new Error("Protected prompt part: "+key);
  const permitted=new Set(variables(baseline.texts[key]!));
  for(const v of variables(text)) if(!permitted.has(v)) throw new Error("Undeclared template variable: "+v);
  for(const v of permitted) if(!variables(text).includes(v)) throw new Error("Missing required template variable: "+v);
  if(text.replace(token, "").includes("{{")||text.replace(token, "").includes("}}")) throw new Error("Invalid template token");
 }
 const visit=(key:string,seen:Set<string>)=>{ if(seen.has(key)) throw new Error("Prompt fragment cycle"); const next=new Set(seen).add(key); for(const v of variables(texts[key]!)) if(v.startsWith("fragment:")){const target=v.slice(9);if(!Object.hasOwn(texts,target))throw new Error("Unknown prompt fragment");visit(target,next);} };
 for(const key of Object.keys(texts))visit(key,new Set());
 return JSON.parse(JSON.stringify(obj)) as PromptBundle;
}
export function createPromptSnapshot(bundle: PromptBundle): PromptSnapshot {
 const copy=validatePromptBundle(bundle);Object.freeze(copy.texts);Object.freeze(copy);
 const bundleHash=contentHash(copy); return Object.freeze({revisionId:bundleHash,bundleHash,bundle:copy});
}
export function promptText(snapshot: PromptSnapshot,key:string, values:Record<string,unknown>={}):string {
 const text=snapshot.bundle.texts[key];if(text===undefined)throw new Error("Unknown prompt part: "+key);
 return text.replace(token,(_,name:string)=>{ if(name.startsWith("fragment:"))return promptText(snapshot,name.slice(9));if(!Object.hasOwn(values,name))throw new Error("Missing template value: "+name);const value=values[name];if(typeof value!=="string"&&typeof value!=="number")throw new Error("Invalid template value: "+name);return String(value); });
}
export function staticPromptSource(snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS)):PromptSource { return { capture:()=>snapshot, recordUse:async()=>{} }; }
export function freezePromptSource(source:PromptSource,snapshot=source.capture(),operationId?:string):PromptSource { return {capture:()=>snapshot,recordUse:(s,n,r,o)=>source.recordUse(s,n,r,operationId ?? o)}; }
