import { FlatCompat } from "@eslint/eslintrc";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const compat = new FlatCompat({
  baseDirectory: fileURLToPath(new URL(".", import.meta.url)),
  resolvePluginsRelativeTo: dirname(fileURLToPath(import.meta.resolve("eslint-config-next"))),
});

const config = [
  {
    ignores: [
      "**/.next/**",
      "**/out/**",
      "**/build/**",
      "**/src-tauri/**",
      "**/next-env.d.ts",
      "**/audio-worklets/*.js",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    settings: {
      next: { rootDir: ["apps/web", "apps/desktop-native"].map((app) => fileURLToPath(new URL(app, import.meta.url))) },
    },
  },
];

export default config;
