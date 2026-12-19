import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { AuthoringCourseSummary, CourseCatalog, IntegrityResult, ResolvedLegacyAsset } from "../../shared/api-contracts.js";
import type { CreateCourseInput, CourseDraft, IdempotencyEvent, PublishResult } from "../../shared/authoring-contracts.js";
import { AuthoringError } from "./errors.js";
import { DraftStore } from "./draft-store.js";
import { EventLog } from "./event-log.js";
import { PublishedStore, revisionNumber } from "./published-store.js";
import { CourseLock } from "./course-lock.js";
import { writePublishedRevision } from "./publish-writer.js";
import { checkPublishedIntegrity } from "./integrity.js";
import { courseDraftSchema, createCourseInputSchema, parseCourseId, validateDraft } from "./draft-schema.js";

export interface AuthoringServiceDeps {
  catalog: CourseCatalog;
  drafts: DraftStore;
  published: PublishedStore;
  events: EventLog;
  lock: CourseLock;
  runtimeRoot: string;
}

export function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export class AuthoringService {
  constructor(protected readonly deps: AuthoringServiceDeps) {}

  // ---- create ----

  async createCourse(input: CreateCourseInput, idempotencyKey: string): Promise<CourseDraft> {
    // Validate the WHOLE create DTO first: an invalid or missing id must fail
    // as 400 INVALID_DRAFT, never as a raw parseCourseId throw (that would
    // bypass AuthoringError and surface as 500 at the HTTP layer).
    const parsedInput = createCourseInputSchema.safeParse(input);
    if (!parsedInput.success) {
      throw new AuthoringError(400, "INVALID_DRAFT", "create payload failed validation");
    }
    // The schema enforces COURSE_ID_RE (spec §3.3), so parseCourseId is total.
    const courseId = parseCourseId(parsedInput.data.id);
    const requestHash = hashRequest({ courseId, action: "create", body: parsedInput.data });

    return this.deps.lock.withLock(courseId, async () => {
      const outcome = await this.replayGate(idempotencyKey, requestHash);
      if (outcome) {
        // Completed create: the durable draft is authoritative for the replay.
        const draft = await this.deps.drafts.get(courseId);
        if (draft) return draft;
        throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "completed create lost its durable draft");
      }

      if (await this.isOccupied(courseId)) {
        throw new AuthoringError(409, "COURSE_ID_TAKEN");
      }

      // Spec §3: a created course is an unmounted skeleton — every lesson is
      // materialized with content: null. Content is attached later by the map
      // editor via mount/unmount, never in the create payload.
      const draft: CourseDraft = {
        id: courseId,
        title: parsedInput.data.title,
        description: parsedInput.data.description,
        language: parsedInput.data.language,
        layoutPreset: parsedInput.data.layoutPreset,
        modules: parsedInput.data.modules.map((module) => ({
          id: module.id,
          title: module.title,
          lessons: module.lessons.map((lesson) => ({
            id: lesson.id,
            title: lesson.title,
            goal: lesson.goal,
            content: null
          }))
        })),
        draftRevision: 1,
        createdByIdempotency: { key: idempotencyKey, requestHash },
        baseContentRevisionId: null,
        expectedPublishedRevisionId: null,
        updatedAt: new Date().toISOString()
      };
      const parsedDraft = courseDraftSchema.safeParse(draft);
      if (!parsedDraft.success) {
        throw new AuthoringError(400, "INVALID_DRAFT", parsedDraft.error.issues.map((issue) => issue.message).join("; "));
      }

      const started = await this.deps.events.appendStarted({ key: idempotencyKey, courseId, action: "create", requestHash });
      try {
        const created = await this.deps.drafts.create(courseId, draft);
        if (created === null) {
          // Atomic dir lost the race: nothing of ours is committed.
          await this.deps.events.appendTerminal(started, "aborted").catch(() => {});
          throw new AuthoringError(409, "COURSE_ID_TAKEN");
        }
        await this.deps.events.appendTerminal(started, "completed", { draftRevision: created.draftRevision });
        return created;
      } catch (error) {
        if (error instanceof AuthoringError && error.code === "COURSE_ID_TAKEN") throw error;
        // §6.2 runtime closure: the draft write or the completed-log write
        // failed. Decide the outcome from durable state NOW — draft.json
        // present with our createdByIdempotency means committed (reconcileOne
        // appends completed), otherwise aborted. reconcileOne is best-effort
        // here: if IT fails, the started event stays open and a later recovery
        // pass retries it.
        await this.reconcileOne(started).catch(() => {});
        // Report the DURABLE truth, not the transient write error: a committed
        // create must return its draft, never a 5xx the caller would read as
        // failure. Only an aborted or still-open outcome rethrows.
        const terminal = await this.deps.events.latestTerminal(idempotencyKey);
        if (terminal !== null && terminal.phase === "completed") {
          const committed = await this.deps.drafts.get(courseId);
          if (committed !== null) return committed;
        }
        throw error;
      }
    });
  }

  private async isOccupied(courseId: string): Promise<boolean> {
    if ((await this.deps.catalog.getCourse(courseId)) !== null) return true;
    if ((await this.deps.drafts.get(courseId)) !== null) return true;
    const pointer = await this.deps.published.readPointer(courseId);
    return pointer.revisionId !== null;
  }

  /**
   * Spec §6.2/§6.3 step 1 shared gate: reconcile any started attempt, then
   * decide replay / retry / conflict. Returns a safely replayable completed
   * terminal event, or null when the operation may start fresh. Throws 409
   * IDEMPOTENCY_KEY_REUSED when the key was used with a different request.
   */
  protected async replayGate(idempotencyKey: string, requestHash: string): Promise<IdempotencyEvent | null> {
    const started = (await this.deps.events.startedEvents()).find((event) => event.key === idempotencyKey);
    if (started) {
      await this.reconcileOne(started); // never execute past a started event without reconciling
    }
    const terminal = await this.deps.events.latestTerminal(idempotencyKey);
    if (terminal === null) return null;
    if (terminal.requestHash !== requestHash) throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
    return terminal.phase === "completed" ? terminal : null; // aborted → same key may retry
  }

  // ---- draft reads (shared by later tasks) ----

  async getDraft(courseId: string): Promise<CourseDraft> {
    const draft = await this.deps.drafts.get(courseId);
    if (draft === null) throw new AuthoringError(404, "DRAFT_NOT_FOUND");
    return draft;
  }

  /**
   * Reconcile a started event from durable state (spec §6.5 step 2). Terminal
   * events are appended under the started event's id. This runs from three
   * places: a runtime catch (best-effort, §6.2), a same-key retry's replayGate,
   * and startupRecovery.
   */
  protected async reconcileOne(event: IdempotencyEvent): Promise<void> {
    if (event.phase !== "started") return;
    const { key, courseId, action, requestHash } = event;

    if (action === "create") {
      const draft = await this.deps.drafts.get(courseId);
      const committed =
        draft !== null &&
        draft.createdByIdempotency.key === key &&
        draft.createdByIdempotency.requestHash === requestHash;
      await this.deps.events.appendTerminal(
        event,
        committed ? "completed" : "aborted",
        committed ? { draftRevision: draft.draftRevision } : undefined
      );
      return;
    }

    if (action === "publish") {
      const pointer = await this.deps.published.readPointer(courseId);
      // Optional chaining: current.json may predate idempotency or be corrupted
      // (revisionId present, idempotency absent → undefined). A missing
      // idempotency must read as "not committed by this key", never crash.
      const committed =
        pointer.revisionId !== null &&
        pointer.idempotency?.key === key &&
        pointer.idempotency?.requestHash === requestHash;
      if (committed) {
        // Crash point ⑤ (§6.3 step 8): the pointer is committed but the draft
        // baseline metadata may never have been saved. Repair it BEFORE closing
        // the started event, so a repair failure leaves the event open and a
        // later pass (startupRecovery or a same-key retry) retries the repair.
        const draft = await this.deps.drafts.get(courseId);
        if (draft && draft.baseContentRevisionId !== pointer.revisionId) {
          draft.baseContentRevisionId = pointer.revisionId;
          draft.updatedAt = new Date().toISOString();
          await this.deps.drafts.save(courseId, draft);
        }
        const manifest = await this.deps.published.readManifest(courseId, pointer.revisionId!);
        await this.deps.events.appendTerminal(event, "completed", {
          revisionId: pointer.revisionId,
          publishedAt: manifest?.publishedAt ?? ""
        });
      } else {
        // Crash point ① (§9.2): not committed — the pointer never carried our
        // idempotency. Quarantine any orphan revision package we wrote BEFORE
        // closing the started event, so an orphan can never survive with its
        // event already closed. Quarantine/listing errors therefore PROPAGATE,
        // leaving the event OPEN for a later pass (startupRecovery or a same-key
        // retry) to retry the move; only after every matching orphan is safely
        // quarantined is aborted appended. Quarantine moves are idempotent across
        // passes: the pointer is always skipped, and any revision already moved
        // by an earlier pass (a prior runtime-catch or a startupRecovery run) no
        // longer matches — each pass visits the snapshot once and closes the
        // event only after every still-present matching orphan is moved.
        const revisions = await this.deps.published.listRevisions(courseId);
        for (const rev of revisions) {
          if (rev === pointer.revisionId) continue;
          const manifest = await this.deps.published.readManifest(courseId, rev);
          if (manifest === null) continue;
          // Optional chaining, same rationale as the pointer check above: a
          // well-formed manifest may predate idempotency or be corrupted
          // (valid JSON, no idempotency key). It must read as "not written by
          // this key", never crash the quarantine loop with a raw TypeError.
          if (manifest.idempotency?.key === key && manifest.idempotency?.requestHash === requestHash) {
            await this.quarantineRevision(courseId, rev);
          }
        }
        await this.deps.events.appendTerminal(event, "aborted");
      }
      return;
    }

    if (action === "rollback") {
      const pointer = await this.deps.published.readPointer(courseId);
      // Optional chaining, same rationale as the publish branch above.
      const committed =
        pointer.idempotency?.key === key &&
        pointer.idempotency?.requestHash === requestHash;
      await this.deps.events.appendTerminal(
        event,
        committed ? "completed" : "aborted",
        committed ? { revisionId: pointer.revisionId } : undefined
      );
    }
  }

  // ---- draft writes ----

  private async commitDraft(draft: CourseDraft): Promise<CourseDraft> {
    const pointer = await this.deps.published.readPointer(draft.id);
    const next: CourseDraft = {
      ...draft,
      expectedPublishedRevisionId: pointer.revisionId, // informational mirror only
      draftRevision: draft.draftRevision + 1,
      updatedAt: new Date().toISOString()
    };
    await this.deps.drafts.save(draft.id, next);
    return next;
  }

  async saveDraft(courseId: string, expectedDraftRevision: number, body: { title: string; description: string }): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      draft.title = body.title;
      draft.description = body.description;
      const saved = courseDraftSchema.safeParse(draft);
      if (!saved.success) {
        throw new AuthoringError(400, "INVALID_DRAFT", saved.error.issues.map((issue) => issue.message).join("; "));
      }
      return this.commitDraft(draft);
    });
  }

  async saveDraftStructure(courseId: string, expectedDraftRevision: number, modules: CourseDraft["modules"]): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      draft.modules = modules;
      const saved = courseDraftSchema.safeParse(draft);
      if (!saved.success) {
        throw new AuthoringError(400, "INVALID_DRAFT", saved.error.issues.map((issue) => issue.message).join("; "));
      }
      return this.commitDraft(draft);
    });
  }

  /** Resolve a catalog asset by id across ALL legacy courses (cross-course mount). */
  private async resolveAsset(assetId: string): Promise<ResolvedLegacyAsset | null> {
    const snapshot = await this.deps.catalog.scan();
    for (const course of snapshot.courses) {
      const owned =
        course.legacyAssets.some((asset) => asset.id === assetId) ||
        course.versions.some((version) => version.legacyAssets.some((asset) => asset.id === assetId));
      if (owned) {
        return this.deps.catalog.getLegacyAsset(course.id, assetId);
      }
    }
    return null;
  }

  async mountContent(courseId: string, lessonId: string, assetId: string, expectedDraftRevision: number): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      const lesson = this.findLesson(draft, lessonId);
      if (!lesson) throw new AuthoringError(404, "LESSON_NOT_FOUND");
      const asset = await this.resolveAsset(assetId);
      if (!asset) throw new AuthoringError(404, "ASSET_NOT_FOUND");
      const html = await readFile(asset.absolutePath, "utf8");
      await this.deps.drafts.writeLessonFile(courseId, lessonId, html);
      lesson.content = { type: "legacy-html", assetId, file: `lessons/${lessonId}.html` };
      return this.commitDraft(draft);
    });
  }

  async unmountContent(courseId: string, lessonId: string, expectedDraftRevision: number): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      const lesson = this.findLesson(draft, lessonId);
      if (!lesson) throw new AuthoringError(404, "LESSON_NOT_FOUND");
      lesson.content = null;
      // Durable metadata (content: null) commits FIRST: a crash here leaves only
      // a harmless orphan file, never a draft that references a removed snapshot.
      const committed = await this.commitDraft(draft);
      // Best-effort cleanup: a failed removal must NOT fail the unmount, and the
      // residual file stays unreachable because the draft now binds to nothing.
      await this.deps.drafts.removeLessonFile(courseId, lessonId).catch(() => {});
      return committed;
    });
  }

  async rebase(courseId: string, expectedDraftRevision: number): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      const pointer = await this.deps.published.readPointer(courseId);
      if (pointer.revisionId !== null) {
        draft.baseContentRevisionId = pointer.revisionId; // no-op when never published
      }
      return this.commitDraft(draft);
    });
  }

  async readDraftLessonFile(courseId: string, lessonId: string): Promise<string | null> {
    const draft = await this.getDraft(courseId);
    const lesson = this.findLesson(draft, lessonId);
    if (!lesson) throw new AuthoringError(404, "LESSON_NOT_FOUND");
    const content = lesson.content;
    if (content === null) return null; // unmounted: never surface a residual/stale snapshot
    if (content.type !== "legacy-html") throw new AuthoringError(404, "LESSON_NOT_FOUND");
    if (content.file !== `lessons/${lessonId}.html`) throw new AuthoringError(404, "LESSON_NOT_FOUND");
    return this.deps.drafts.readLessonFile(courseId, lessonId);
  }

  /** Test helper: write the current pointer directly (also used by Task 12 crash-point tests). */
  async writePointerForTest(courseId: string, revisionId: string, idempotency?: { key: string; requestHash: string }): Promise<void> {
    await this.deps.published.writePointer(courseId, { revisionId, idempotency: idempotency ?? null });
  }

  private findLesson(draft: CourseDraft, lessonId: string): CourseDraft["modules"][number]["lessons"][number] | null {
    for (const module of draft.modules) {
      const lesson = module.lessons.find((entry) => entry.id === lessonId);
      if (lesson) return lesson;
    }
    return null;
  }

  // ---- validation ----

  async validateDraft(courseId: string): Promise<{ valid: boolean; errors: Array<{ code: string; message: string }> }> {
    const draft = await this.getDraft(courseId);
    const errors = validateDraft(draft, (lessonId) => {
      const file = this.deps.drafts.readLessonFileSync(courseId, lessonId);
      return file !== null && file.trim() !== "";
    });
    return { valid: errors.length === 0, errors };
  }

  async previewLessonMeta(courseId: string, lessonId: string) {
    const draft = await this.getDraft(courseId);
    const lesson = this.findLesson(draft, lessonId);
    if (!lesson) return null;
    if (!lesson.content) return { id: lesson.id, title: lesson.title, goal: lesson.goal, renderer: "legacy-html", contentRef: { assetId: "" } };
    return {
      id: lesson.id,
      title: lesson.title,
      goal: lesson.goal,
      renderer: lesson.content.type,
      contentRef: { assetId: lesson.content.type === "legacy-html" ? lesson.content.assetId : lessonId }
    };
  }

  // ---- publish ----

  async publish(courseId: string, input: { draftRevision: number; expectedPublishedRevisionId: string | null }, idempotencyKey: string): Promise<PublishResult> {
    const requestHash = hashRequest({ courseId, action: "publish", body: input });
    return this.deps.lock.withLock(courseId, async () => {
      const outcome = await this.replayGate(idempotencyKey, requestHash);
      if (outcome) {
        return outcome.result as PublishResult; // completed publish: replay its revision
      }

      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== input.draftRevision) throw new AuthoringError(409, "DRAFT_STALE");

      const pointer = await this.deps.published.readPointer(courseId);
      const currentManifest = pointer.revisionId !== null
        ? await this.deps.published.readManifest(courseId, pointer.revisionId)
        : null;

      // Spec §6.3 step 3: dual baseline check runs BEFORE the §9.1 no-op short
      // circuit, so a stale concurrency token or a forked baseline can never be
      // silently accepted just because the draft happens to be unchanged.
      if (input.expectedPublishedRevisionId !== pointer.revisionId) {
        throw new AuthoringError(409, "PUBLISHED_CHANGED");
      }
      if (draft.baseContentRevisionId !== pointer.revisionId) {
        throw new AuthoringError(409, "BASELINE_CHANGED");
      }

      // Spec §9.1: only now — token and baseline verified — may an unchanged
      // draft short-circuit to the current revision. It MUST still emit a
      // shared-id started→completed record under the request key, so the key
      // survives a restart (durable replay) and a later reuse with a different
      // body returns 409 instead of being silently accepted.
      if (currentManifest !== null && currentManifest.draftRevision === draft.draftRevision) {
        const result: PublishResult = {
          revisionId: pointer.revisionId!,
          publishedAt: currentManifest.publishedAt
        };
        const started = await this.deps.events.appendStarted({ key: idempotencyKey, courseId, action: "publish", requestHash });
        try {
          await this.deps.events.appendTerminal(started, "completed", result);
          return result;
        } catch (error) {
          // No durable mutation happened; if the terminal write itself failed,
          // close the started event (reconcileOne marks it aborted because the
          // pointer's idempotency cannot match a fresh key) and surface.
          await this.reconcileOne(started).catch(() => {});
          throw error;
        }
      }

      const validation = await this.validateDraft(courseId);
      if (!validation.valid) {
        throw new AuthoringError(400, "INVALID_DRAFT", validation.errors.map((error) => error.message).join("; "));
      }
      // Read + validate the lesson snapshots BEFORE the started event so a bad
      // package can never leave a dangling started event.
      const files = await this.collectLessonFiles(draft);

      const revisions = await this.deps.published.listRevisions(courseId);
      const maxNumber = revisions.reduce((max, rev) => Math.max(max, Number(rev.replace("rev-", ""))), 0);
      const revisionId = `rev-${maxNumber + 1}`;
      const publishedAt = new Date().toISOString();
      const idempotency = { key: idempotencyKey, requestHash };

      const started = await this.deps.events.appendStarted({ key: idempotencyKey, courseId, action: "publish", requestHash });
      try {
        await writePublishedRevision({
          publishedRoot: join(this.deps.runtimeRoot, "published"),
          courseId,
          revisionId,
          draft,
          files,
          idempotency,
          publishedAt
        });
        await this.deps.published.writePointer(courseId, { revisionId, idempotency });
        const updated: CourseDraft = {
          ...draft,
          baseContentRevisionId: revisionId,
          expectedPublishedRevisionId: revisionId,
          updatedAt: new Date().toISOString()
        };
        await this.deps.drafts.save(courseId, updated);
        const result: PublishResult = { revisionId, publishedAt };
        await this.deps.events.appendTerminal(started, "completed", result);
        return result;
      } catch (error) {
        // Spec §6.2 runtime-I/O closure: a mid-flight write error leaves the
        // outcome uncertain, so decide it from durable state NOW — committed if
        // current.json carries our idempotency (reconcileOne completes AND
        // repairs the draft baseline), otherwise aborted (reconcileOne also
        // quarantines any revision package we already wrote). reconcileOne is
        // best-effort here. Then report the DURABLE truth: a committed publish
        // returns its persistent result instead of surfacing the transient
        // write error as a false 5xx; only an aborted or still-open terminal
        // rethrows the original error.
        await this.reconcileOne(started).catch(() => {});
        const terminal = await this.deps.events.latestTerminal(idempotencyKey);
        if (terminal !== null && terminal.phase === "completed") {
          return terminal.result as PublishResult; // durable success
        }
        throw error;
      }
    });
  }

  private async collectLessonFiles(draft: CourseDraft): Promise<Map<string, Buffer>> {
    const files = new Map<string, Buffer>();
    for (const module of draft.modules) {
      for (const lesson of module.lessons) {
        if (lesson.content?.type === "legacy-html") {
          const html = await this.deps.drafts.readLessonFile(draft.id, lesson.id);
          if (html === null || html.trim() === "") {
            throw new AuthoringError(400, "INVALID_DRAFT", `lesson "${lesson.id}" content file missing or empty`);
          }
          files.set(`lessons/${lesson.id}.html`, Buffer.from(html, "utf8"));
        }
      }
    }
    return files;
  }

  /**
   * Move an orphan revision package out of the live published tree. Called by
   * reconcileOne the moment an aborted publish is detected — so the orphan is
   * quarantined immediately, not only at the next startup — and reused by
   * startupRecovery's step-3 sweep for orphans without an open started event.
   */
  private async quarantineRevision(courseId: string, revisionId: string): Promise<void> {
    const publishedRoot = join(this.deps.runtimeRoot, "published");
    const quarantineRoot = join(this.deps.runtimeRoot, "quarantine");
    await mkdir(quarantineRoot, { recursive: true });
    const source = join(publishedRoot, courseId, revisionId);
    const dest = join(quarantineRoot, `${courseId}-${revisionId}`);
    await rm(dest, { recursive: true, force: true });
    await rename(source, dest);
  }

  // ---- rollback ----

  async rollback(courseId: string, input: { fromRevisionId: string }, idempotencyKey: string): Promise<{ revisionId: string }> {
    const requestHash = hashRequest({ courseId, action: "rollback", body: input });
    return this.deps.lock.withLock(courseId, async () => {
      const outcome = await this.replayGate(idempotencyKey, requestHash);
      if (outcome) {
        return outcome.result as { revisionId: string };
      }

      const pointer = await this.deps.published.readPointer(courseId);
      if (!pointer.revisionId) throw new AuthoringError(404, "REVISION_NOT_FOUND");
      if (input.fromRevisionId !== pointer.revisionId) throw new AuthoringError(409, "PUBLISHED_CHANGED");

      const revisions = await this.deps.published.listRevisions(courseId);
      const fromNumber = revisionNumber(input.fromRevisionId);
      const lower = revisions.filter((rev) => revisionNumber(rev) < fromNumber);
      const previous = lower[lower.length - 1]; // nearest older revision (list is ascending)
      if (!previous) throw new AuthoringError(404, "REVISION_NOT_FOUND");

      const started = await this.deps.events.appendStarted({ key: idempotencyKey, courseId, action: "rollback", requestHash });
      try {
        await this.deps.published.writePointer(courseId, { revisionId: previous, idempotency: { key: idempotencyKey, requestHash } });
        const result = { revisionId: previous };
        await this.deps.events.appendTerminal(started, "completed", result);
        return result;
      } catch (error) {
        await this.reconcileOne(started).catch(() => {}); // same §6.2 closure as publish
        // A committed rollback (pointer already under our idempotency) returns
        // its durable result; only an aborted or still-open terminal rethrows.
        const terminal = await this.deps.events.latestTerminal(idempotencyKey);
        if (terminal !== null && terminal.phase === "completed") {
          return terminal.result as { revisionId: string }; // durable success
        }
        throw error;
      }
    });
  }

  async publishedRootForTest(): Promise<string> {
    return join(this.deps.runtimeRoot, "published");
  }

  // ---- startup recovery ----

  /**
   * Spec §6.5. `reconcileOne` (create/publish/rollback, Tasks 8/11) already
   * decides each started event's outcome from durable state; this orchestrates
   * the four steps and the non-blocking integrity pass.
   */
  async startupRecovery(): Promise<{ reconciled: number; quarantined: string[] }> {
    const { runtimeRoot } = this.deps;
    const publishedRoot = join(runtimeRoot, "published");

    // 1. Clean .publishing-* temp dirs left by a crashed publish.
    const courseDirs = await readdir(publishedRoot, { withFileTypes: true }).catch(() => []);
    for (const entry of courseDirs) {
      if (!entry.isDirectory()) continue;
      const courseDir = join(publishedRoot, entry.name);
      const children = await readdir(courseDir).catch(() => []);
      for (const child of children) {
        if (child.startsWith(".publishing-")) {
          await rm(join(courseDir, child), { recursive: true, force: true });
        }
      }
    }

    // 2. Reconcile started events (§6.5 step 2).
    const started = await this.deps.events.startedEvents();
    for (const event of started) {
      try {
        await this.reconcileOne(event);
      } catch {
        // A reconcile that fails (quarantine/repair I/O) leaves the started event
        // OPEN — the durable signal a later pass retries. Continue so one wedged
        // event cannot starve the orphan sweep or the integrity pass for the rest
        // of the library.
      }
    }

    // 3. Quarantine orphan revisions: not the current pointer AND no completed
    //    event for their manifest idempotency (§6.5 step 3). Reuses the same
    //    quarantineRevision helper reconcileOne calls on an aborted publish, so
    //    runtime closure and startup recovery move orphans the same way.
    const quarantined: string[] = [];
    for (const entry of courseDirs) {
      if (!entry.isDirectory()) continue;
      const courseId = entry.name;
      const pointer = await this.deps.published.readPointer(courseId);
      const revisions = await this.deps.published.listRevisions(courseId);
      for (const rev of revisions) {
        if (rev === pointer.revisionId) continue; // current revision is handled by reconcile
        const manifest = await this.deps.published.readManifest(courseId, rev);
        if (manifest === null) continue;
        const idem = manifest.idempotency;
        if (idem === undefined) continue; // cannot attribute; leave for the integrity endpoint
        const completed = await this.deps.events.completedEvent(idem.key);
        const committed = completed !== null && completed.requestHash === idem.requestHash;
        if (!committed) {
          try {
            await this.quarantineRevision(courseId, rev);
            quarantined.push(`${courseId}-${rev}`);
          } catch {
            // Quarantine I/O failed: leave the orphan for the next recovery pass and do
            // NOT report a quarantine that never happened.
          }
        }
      }
    }

    // 4. Rebuild nothing in memory (readAll is stateless) and run a
    //    warning-level integrity pass that does not block startup (§6.5 step 5).
    //    checkPublishedIntegrity can still throw on an exotic corrupt state (a
    //    declared file path that is actually a directory → EISDIR at the
    //    integrity readFile), and that must never abort recovery AFTER reconcile
    //    and quarantine already did their work — the standalone runIntegrity()
    //    endpoint surfaces such trees to the operator instead.
    try {
      await this.runIntegrity();
    } catch {
      // Startup continues; the integrity endpoint reports the corrupt tree.
    }

    return { reconciled: started.length, quarantined };
  }

  // ---- summary ----

  private async listDraftIds(): Promise<string[]> {
    return (await readdir(join(this.deps.runtimeRoot, "drafts"), { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  }

  private async listPublishedIds(): Promise<string[]> {
    return (await readdir(join(this.deps.runtimeRoot, "published"), { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  }

  async summarize(): Promise<AuthoringCourseSummary[]> {
    const scan = await this.deps.catalog.scan();
    const legacyById = new Map(scan.courses.map((course) => [course.id, course]));
    const draftIds = new Set(await this.listDraftIds());
    const publishedIds = new Set(await this.listPublishedIds());
    const allIds = new Set([...legacyById.keys(), ...draftIds, ...publishedIds]);

    const rows: AuthoringCourseSummary[] = [];
    for (const id of allIds) {
      const legacy = legacyById.get(id);
      const draft = draftIds.has(id) ? await this.deps.drafts.get(id) : null;
      const pointer = publishedIds.has(id) ? await this.deps.published.readPointer(id) : null;
      const manifest = pointer?.revisionId ? await this.deps.published.readManifest(id, pointer.revisionId) : null;
      rows.push({
        id,
        title: draft?.title ?? manifest?.course.title ?? legacy?.title ?? id,
        kind: legacy ? "legacy" : "authored",
        legacy: legacy ? { importWarningCount: legacy.warningCount } : undefined,
        draft: draft ? { draftRevision: draft.draftRevision, updatedAt: draft.updatedAt } : undefined,
        published: pointer?.revisionId && manifest ? { revisionId: pointer.revisionId, publishedAt: manifest.publishedAt } : undefined,
        // Spec §6.7: derived, never persisted. Never-published with a draft → true.
        hasUnpublishedChanges: draft ? draft.draftRevision !== (manifest?.draftRevision ?? -1) : false
      });
    }
    rows.sort((a, b) => a.id.localeCompare(b.id));
    return rows;
  }

  // ---- integrity + export + reads ----

  async runIntegrity(): Promise<IntegrityResult> {
    return checkPublishedIntegrity(join(this.deps.runtimeRoot, "published"));
  }

  async exportCourse(courseId: string, revisionId: string): Promise<{ exportPath: string }> {
    const source = join(this.deps.runtimeRoot, "published", courseId, revisionId);
    const dest = join(this.deps.runtimeRoot, "exports", courseId, revisionId);
    await mkdir(dest, { recursive: true });
    await cp(source, dest, { recursive: true });
    return { exportPath: dest };
  }

  async readPointer(courseId: string) {
    return this.deps.published.readPointer(courseId);
  }

  async listPublishedRevisions(courseId: string): Promise<Array<{ revisionId: string; publishedAt: string }>> {
    const revisions = await this.deps.published.listRevisions(courseId);
    const rows: Array<{ revisionId: string; publishedAt: string }> = [];
    for (const rev of revisions) {
      const manifest = await this.deps.published.readManifest(courseId, rev);
      rows.push({ revisionId: rev, publishedAt: manifest?.publishedAt ?? "" });
    }
    return rows;
  }
}
