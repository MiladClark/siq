import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));

const config = {
  plugins: {
    "@tailwindcss/postcss": {},
    [path.join(dir, "scripts", "legacy-layers.cjs")]: {},
  },
};

export default config;
