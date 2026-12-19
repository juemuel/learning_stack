import { expect, it } from "vitest";
import { createLearningClient, type LearningViewDTO } from "../../src/web/api/learning-client.js";
import { observeCheckpointRefresh } from "./checkpoint-refresh-observer.js";
function deferred<T>() { let resolve!: (value: T) => void, reject!: (reason: unknown) => void; const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
const outcome = { result: "correct", feedback: "Correct", activityCompleted: true };
const view = {} as LearningViewDTO; // The observer forwards an opaque DTO; rendering is covered by real HTTP tests.
it("keeps original promises and parameters while waiting for target POST then a matching new GET body", async () => {
 const client = createLearningClient(), post = deferred<typeof outcome>(), previous = deferred<LearningViewDTO>(), other = deferred<LearningViewDTO>(), get = deferred<LearningViewDTO>();
 const forwarded: unknown[][] = [];
 client.submitAttempt = (...args) => { forwarded.push(args); return post.promise; };
 let firstGet = true;
 client.getLearningView = sessionId => { if (firstGet) { firstGet = false; return previous.promise; } return sessionId === "session-one" ? get.promise : other.promise; };
 const observed = observeCheckpointRefresh(client, "final-binding");
 let completed = false; void observed.completed.then(() => { completed = true; });
 expect(observed.client.getLearningView("session-one")).toBe(previous.promise);
 const options = { key: "attempt-key", activitySnapshotId: "snapshot-one" };
 expect(observed.client.submitAttempt("session-one", "final-binding", "right", options)).toBe(post.promise);
 expect(forwarded).toEqual([["session-one", "final-binding", "right", options]]);
 previous.resolve(view); await Promise.resolve(); expect(completed).toBe(false);
 post.resolve(outcome); await Promise.resolve();
 expect(observed.client.getLearningView("another-session")).toBe(other.promise); other.resolve(view);
 await Promise.resolve(); expect(completed).toBe(false);
 expect(observed.client.getLearningView("session-one")).toBe(get.promise);
 await Promise.resolve(); expect(completed).toBe(false);
 get.resolve(view); await observed.completed; expect(completed).toBe(true);
});
it("preserves a target POST rejection even before the observer is awaited", async () => {
 const client = createLearningClient(), post = deferred<typeof outcome>(); client.submitAttempt = () => post.promise;
 const observed = observeCheckpointRefresh(client, "final-binding");
 void observed.client.submitAttempt("session-one", "final-binding", "right").catch(() => {});
 post.reject(new Error("POST failed")); await Promise.resolve();
 await expect(observed.completed).rejects.toThrow("POST failed");
});
it("rejects a target POST that did not complete its activity", async () => {
 const client = createLearningClient(); client.submitAttempt = async () => ({ ...outcome, activityCompleted: false });
 const observed = observeCheckpointRefresh(client, "final-binding");
 await observed.client.submitAttempt("session-one", "final-binding", "right");
 await expect(observed.completed).rejects.toThrow("did not complete");
});
it("preserves the matching GET rejection without changing the request promise", async () => {
 const client = createLearningClient(), get = deferred<LearningViewDTO>(); client.submitAttempt = async () => outcome; client.getLearningView = () => get.promise;
 const observed = observeCheckpointRefresh(client, "final-binding");
 await observed.client.submitAttempt("session-one", "final-binding", "right");
 expect(observed.client.getLearningView("session-one")).toBe(get.promise);
 void get.promise.catch(() => {}); get.reject(new Error("GET failed")); await Promise.resolve();
 await expect(observed.completed).rejects.toThrow("GET failed");
});
