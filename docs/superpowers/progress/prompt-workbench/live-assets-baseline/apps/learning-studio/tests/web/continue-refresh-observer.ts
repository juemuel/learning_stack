import type { LearningClient } from "../../src/web/api/learning-client.js";
/** Observes this fresh recovery mount's continuation and next refresh; never sends requests. */
export function observeContinueRefresh(client: LearningClient, sessionId: string) {
 let resolve!: () => void, reject!: (reason: unknown) => void;
 const completed = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
 // Preserve failures occurring before the test awaits the gate without an unhandled rejection.
 void completed.catch(() => {});
 let awaitingRefresh = false;
 const observedClient: LearningClient = {
  ...client,
  continueRun: (...args: Parameters<LearningClient["continueRun"]>) => {
   const request = client.continueRun.apply(client, args);
   if (args[0] === sessionId) void request.then(() => { awaitingRefresh = true; }, reject);
   return request;
  },
  getLearningView: requestedSessionId => {
   const request = client.getLearningView.call(client, requestedSessionId);
   if (awaitingRefresh && requestedSessionId === sessionId) {
    awaitingRefresh = false;
    void request.then(() => resolve(), reject);
   }
   return request;
  }
 };
 return { client: observedClient, completed };
}
