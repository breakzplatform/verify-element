import { svelte } from "@sveltejs/vite-plugin-svelte";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), svelte()],
  resolve: {
    conditions: ["browser"]
  },
  test: {
    environment: "happy-dom",
    globals: true,
    include: ["packages/**/*.test.ts", "packages/**/*.test.tsx"],
    setupFiles: ["./vitest.setup.ts"]
  }
});
