import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    restoreMocks: true,
    clearMocks: true,
    // The default forks pool crashes its worker on shutdown under jsdom on
    // Windows (Node 24); threads are stable here for both node and jsdom files.
    pool: "threads",
    // High thread counts exhaust Windows I/O scheduling and cause otherwise
    // passing filesystem and jsdom tests to miss their existing time limits.
    maxWorkers: process.platform === "win32" ? 4 : undefined
  }
});
