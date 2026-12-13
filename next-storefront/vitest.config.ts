import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      "server-only": fileURLToPath(
        new URL("./vitest.server-only.ts", import.meta.url),
      ),
    },
  },
  test: {
    server: { deps: { inline: [/@cmssy\/next/] } },
    include: [
      "app/**/*.test.ts",
      "components/**/*.test.tsx",
      "lib/**/*.test.ts",
      "services/**/*.test.ts",
    ],
  },
});
