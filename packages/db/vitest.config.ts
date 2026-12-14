import { defineConfig } from "vitest/config";
// Each test file boots its own embedded PostgreSQL (PGlite); allow time when files run in parallel.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 60_000 } });
