import { FlatCompat } from "@eslint/eslintrc";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const webRequire = createRequire(new URL("./apps/web/package.json", import.meta.url));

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
      "apps/web/public/live-preview/**",
      "apps/web/public/activities/*/dist/**",
    ],
  },
  { files: ["**/*.jsx"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    settings: {
      react: { version: webRequire("react/package.json").version },
      next: { rootDir: ["apps/web", "apps/desktop-native"].map((app) => fileURLToPath(new URL(app, import.meta.url))) },
    },
  },
];

export default config;
