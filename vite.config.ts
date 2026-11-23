import { defineConfig } from "vite";
import { resolve } from "node:path";

// Two pages: the app (index.html) and the evaluation harness (eval.html).
export default defineConfig({
  build: {
    target: "es2023",
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        eval: resolve(__dirname, "eval.html"),
        demo: resolve(__dirname, "demo.html"),
      },
    },
  },
});
