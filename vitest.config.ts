import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (p: string) => fileURLToPath(new URL(`./src/${p}`, import.meta.url));

const dep = (p: string) => fileURLToPath(new URL(`./node_modules/${p}`, import.meta.url));

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: {
    // examples/ has its own node_modules; everything must share this package's React.
    alias: [
      { find: /^react$/, replacement: dep("react/index.js") },
      { find: /^react\/jsx-runtime$/, replacement: dep("react/jsx-runtime.js") },
      { find: /^react\/jsx-dev-runtime$/, replacement: dep("react/jsx-dev-runtime.js") },
      { find: /^@generic-translation\/react\/server$/, replacement: src("server.ts") },
      { find: /^@generic-translation\/react\/next\/config$/, replacement: src("next-config.ts") },
      { find: /^@generic-translation\/react\/next\/middleware$/, replacement: src("next-middleware.ts") },
      { find: /^@generic-translation\/react\/next$/, replacement: src("next.ts") },
      { find: /^@generic-translation\/react$/, replacement: src("index.ts") },
    ],
  },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    setupFiles: ["test/setup.ts"],
  },
});
