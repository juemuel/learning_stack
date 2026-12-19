import { expect, it } from "vitest";
import { createLearningClient, type LearningViewDTO } from "../../src/web/api/learning-client.js";
import { observeContinueRefresh } from "./continue-refresh-observer.js";
function deferred<T>() { let resolve!: (value: T) => void, reject!: (reason: unknown) => void; const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
const view = {} as LearningViewDTO;
const outcome = { status: "completed" as const };
it("preserves request promises and parameters and ignores old or other-session GETs", async () => {
 const client = createLearningClient(), post = deferred<typeof outcome>(), old = deferred<LearningViewDTO>(), other = deferred<LearningViewDTO>(), fresh = deferred<LearningViewDTO>();
 const forwarded: unknown[][] = []; client.continueRun = (...args) => { forwarded.push(args); return post.promise; };
 let first = true; client.getLearningView = id => { if (first) { first = false; return old.promise; } return id === "target" ? fresh.promise : other.promise; };
 const observed = observeContinueRefresh(client, "target"); let done = false; void observed.completed.then(() => { done = true; });
 expect(observed.client.getLearningView("target")).toBe(old.promise);
 expect(observed.client.continueRun("target", "continue-key")).toBe(post.promise);
 expect(forwarded).toEqual([["target", "continue-key"]]);
 old.resolve(view); await Promise.resolve(); expect(done).toBe(false);
 post.resolve(outcome); await Promise.resolve();
 expect(observed.client.getLearningView("other")).toBe(other.promise); other.resolve(view); await Promise.resolve(); expect(done).toBe(false);
 expect(observed.client.getLearningView("target")).toBe(fresh.promise); await Promise.resolve(); expect(done).toBe(false);
 fresh.resolve(view); await observed.completed; expect(done).toBe(true);
});
it("does not arm target refresh for another session's continuation", async () => {
 const client = createLearningClient(); client.continueRun = async () => outcome; client.getLearningView = async () => view;
 const observed = observeContinueRefresh(client, "target"); let done = false; void observed.completed.then(() => { done = true; });
 await observed.client.continueRun("other", "other-key"); await observed.client.getLearningView("target"); await Promise.resolve(); expect(done).toBe(false);
 await observed.client.continueRun("target", "key"); await observed.client.getLearningView("target"); await observed.completed; expect(done).toBe(true);
});
it("retains a continuation rejection before the gate is awaited", async () => {
 const client = createLearningClient(), post = deferred<typeof outcome>(); client.continueRun = () => post.promise;
 const observed = observeContinueRefresh(client, "target"); expect(observed.client.continueRun("target", "key")).toBe(post.promise);
 void post.promise.catch(() => {}); post.reject(new Error("continue failed")); await Promise.resolve();
 await expect(observed.completed).rejects.toThrow("continue failed");
});
it("retains the matching refresh rejection and original promise", async () => {
 const client = createLearningClient(), get = deferred<LearningViewDTO>(); client.continueRun = async () => outcome; client.getLearningView = () => get.promise;
 const observed = observeContinueRefresh(client, "target"); await observed.client.continueRun("target", "key");
 expect(observed.client.getLearningView("target")).toBe(get.promise); void get.promise.catch(() => {}); get.reject(new Error("refresh failed")); await Promise.resolve();
 await expect(observed.completed).rejects.toThrow("refresh failed");
});
