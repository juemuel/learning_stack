import type { LearningClient } from "../../src/web/api/learning-client.js";
/** Observes only this test workflow's final POST and its immediate UI refresh; never sends requests. */
export function observeCheckpointRefresh(client: LearningClient, bindingId: string) {
 let resolve!: () => void, reject!: (reason: unknown) => void;
 const completed = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
 // The operation can fail before the test starts awaiting; retain that rejection without noise.
 void completed.catch(() => {});
 let refreshSession: string | undefined;
 const observedClient: LearningClient = {
  ...client,
  submitAttempt: (...args: Parameters<LearningClient["submitAttempt"]>) => {
   const request = client.submitAttempt.apply(client, args);
   if (args[1] === bindingId) {
    void request.then(outcome => {
     if (outcome.activityCompleted) refreshSession = args[0];
     else reject(new Error("Final checkpoint did not complete its activity"));
    }, reject);
   }
   return request;
  },
  getLearningView: (sessionId: string) => {
   const request = client.getLearningView.call(client, sessionId);
   if (refreshSession === sessionId) {
    refreshSession = undefined;
    void request.then(() => resolve(), reject);
   }
   return request;
  }
 };
 return { client: observedClient, completed };
}
