import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { CourseCatalog, ResolvedLegacyAsset } from "../../shared/api-contracts.js";
import type { CreateCourseInput, CourseDraft, IdempotencyEvent } from "../../shared/authoring-contracts.js";
import { AuthoringError } from "./errors.js";
import { DraftStore } from "./draft-store.js";
import { EventLog } from "./event-log.js";
import { PublishedStore } from "./published-store.js";
import { CourseLock } from "./course-lock.js";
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
      courseDraftSchema.parse(draft);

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
   * Reconcile a single started event from durable state. Create branch lands in
   * this task; publish + rollback branches are added in Task 11.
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
      courseDraftSchema.parse(draft);
      return this.commitDraft(draft);
    });
  }

  async saveDraftStructure(courseId: string, expectedDraftRevision: number, modules: CourseDraft["modules"]): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      draft.modules = modules;
      courseDraftSchema.parse(draft);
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
      await this.deps.drafts.removeLessonFile(courseId, lessonId);
      return this.commitDraft(draft);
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
}
