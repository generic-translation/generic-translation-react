import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: {
    // `@generic-translation/react` is linked from the parent folder in this repo; make sure it shares
    // this app's copy of React. Not needed when installing the package from npm.
    dedupe: ["react", "react-dom"],
  },
});
