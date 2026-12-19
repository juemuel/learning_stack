import { describe, expect, it } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";

describe("CourseLock", () => {
  it("serializes work on the same course and allows parallel courses", async () => {
    const lock = new CourseLock();
    const order: string[] = [];
    const slow = async (name: string) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push(name);
    };
    const first = lock.withLock("c1", () => slow("a"));
    const second = lock.withLock("c1", () => slow("b"));
    const other = lock.withLock("c2", () => slow("c"));
    await Promise.all([first, second, other]);
    expect(order.indexOf("a")).toBeLessThan(order.indexOf("b")); // same course serialized
    expect(order).toContain("c"); // different course not blocked
  });

  it("releases the lock after an action throws", async () => {
    const lock = new CourseLock();
    await expect(lock.withLock("c1", () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await lock.withLock("c1", () => Promise.resolve(42)); // must not deadlock
  });
});
