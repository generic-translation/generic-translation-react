import { defineConfig } from "tsup";

const shared = {
  format: ["esm", "cjs"] as const,
  dts: true,
  sourcemap: true,
  clean: false,
  splitting: false,
  target: "es2020",
  // Cross-entry imports stay as package self-references so that the client
  // context and the request-scoped store exist exactly once at runtime.
  external: ["react", "react-dom", "next", /^next\//, "@generic-translation/core", /^@generic-translation\/react(\/.*)?$/],
};

export default defineConfig([
  {
    ...shared,
    format: [...shared.format],
    entry: { index: "src/index.ts" },
    banner: { js: '"use client";' },
  },
  {
    ...shared,
    format: [...shared.format],
    entry: {
      server: "src/server.ts",
      next: "src/next.ts",
      "next-config": "src/next-config.ts",
      "next-middleware": "src/next-middleware.ts",
    },
  },
]);
