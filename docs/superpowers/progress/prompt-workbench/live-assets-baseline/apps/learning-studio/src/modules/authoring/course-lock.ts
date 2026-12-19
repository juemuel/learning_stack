/**
 * In-process per-course mutex. All writes that touch a course (create, draft
 * saves, publish, rollback, rebase) run inside withLock so the
 * "check occupancy then write" and publish sequences are serialized.
 */
export class CourseLock {
  private tails = new Map<string, Promise<void>>();

  async withLock<T>(courseId: string, action: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(courseId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const tail = prev.then(() => gate);
    this.tails.set(courseId, tail);
    await prev.catch(() => {});
    try {
      return await action();
    } finally {
      release();
      if (this.tails.get(courseId) === tail) {
        this.tails.delete(courseId);
      }
    }
  }
}
