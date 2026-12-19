import { afterEach, expect, it } from "vitest";
import { observeGenerationExecutions, recordGenerationExecution } from "./adaptive-generation-tracker.js";
const disposals: Array<() => void> = [];
afterEach(() => { for (const dispose of disposals.splice(0)) dispose(); });
function observe(root: string) { const tracker = observeGenerationExecutions(root); disposals.push(tracker.dispose); return tracker; }
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
it("waits for nested execution registered by a settling parent", async () => {
 const tracker = observe("nested-root"), parent = deferred(), child = deferred();
 recordGenerationExecution("nested-root", parent.promise.then(() => { recordGenerationExecution("nested-root", child.promise); }));
 let idle = false;
 const waiting = tracker.waitForIdle().then(() => { idle = true; });
 parent.resolve();
 await new Promise<void>(resolve => setImmediate(resolve));
 expect(idle).toBe(false);
 child.resolve(); await waiting; expect(idle).toBe(true);
});
it("reports rejection even when execution settled before idle is requested", async () => {
 const tracker = observe("failed-root");
 recordGenerationExecution("failed-root", Promise.reject(new Error("durable publication failed")));
 await new Promise<void>(resolve => setImmediate(resolve));
 await expect(tracker.waitForIdle()).rejects.toThrow("durable publication failed");
});
it("waiting on one runtime root neither waits for nor absorbs another root's failure", async () => {
 const first = observe("first-root"), second = observe("second-root"), blocked = deferred();
 recordGenerationExecution("second-root", blocked.promise);
 await first.waitForIdle();
 blocked.resolve(); await second.waitForIdle();
 recordGenerationExecution("first-root", Promise.reject(new Error("first-only")));
 await new Promise<void>(resolve => setImmediate(resolve));
 await second.waitForIdle();
 await expect(first.waitForIdle()).rejects.toThrow("first-only");
});
