import { vi } from "vitest";
import { AdaptiveGenerationService } from "../../src/modules/adaptive/adaptive-generation-service.js";
/** Test-only observation: HTTP and the real generation service retain all scheduling and IO. */
const originalExecuteAttempt = AdaptiveGenerationService.prototype.executeAttempt;
const roots = new Map<string, { running: Set<Promise<void>>; failures: unknown[] }>();
let restore: (() => void) | undefined;
export function recordGenerationExecution(runtimeRoot: string, execution: Promise<void>): void {
 const tracker = roots.get(runtimeRoot);
 if (!tracker) return;
 tracker.running.add(execution);
 // Both handlers settle normally; no rejected finally-derived promise is left unhandled.
 void execution.then(() => { tracker.running.delete(execution); }, error => {
  tracker.failures.push(error); tracker.running.delete(execution);
 });
}
export function observeGenerationExecutions(runtimeRoot: string) {
 if (roots.has(runtimeRoot)) throw new Error("Generation root is already observed");
 if (roots.size === 0) {
  const spy = vi.spyOn(AdaptiveGenerationService.prototype, "executeAttempt").mockImplementation(function(this: AdaptiveGenerationService, jobId: string) {
   const execution = originalExecuteAttempt.call(this, jobId);
   recordGenerationExecution(this.deps.store.runtimeRoot, execution);
   return execution;
  });
  restore = () => spy.mockRestore();
 }
 const tracker = { running: new Set<Promise<void>>(), failures: [] as unknown[] };
 roots.set(runtimeRoot, tracker);
 return {
  async waitForIdle(): Promise<void> {
   while (tracker.running.size > 0) await Promise.allSettled([...tracker.running]);
   if (tracker.failures.length > 0) throw tracker.failures[0];
  },
  dispose() {
   roots.delete(runtimeRoot);
   if (roots.size === 0) { restore?.(); restore = undefined; }
  }
 };
}
