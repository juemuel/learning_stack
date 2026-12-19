import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    restoreMocks: true,
    clearMocks: true,
    // The default forks pool crashes its worker on shutdown under jsdom on
    // Windows (Node 24); threads are stable here for both node and jsdom files.
    pool: "threads"
  }
});
