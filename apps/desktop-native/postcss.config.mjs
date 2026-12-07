import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));

const config = {
  plugins: {
    // Scope Tailwind's filesystem scanner to ./src so it never traverses src-tauri/target
    // (which contains thousands of prebuilt libwebrtc headers and Rust build artifacts).
    "@tailwindcss/postcss": {
      base: path.join(dir, "src"),
    },
  },
};

export default config;
