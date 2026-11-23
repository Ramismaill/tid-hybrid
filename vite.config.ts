import { defineConfig } from "vite";

// Pages: the app (index.html), the evaluation harness (eval.html) and the end-to-end demo (demo.html).
export default defineConfig({
  build: {
    target: "es2023",
    chunkSizeWarningLimit: 700, // three.js (avatar) is ~500 kB; expected
    rollupOptions: {
      input: {
        main: "index.html",
        eval: "eval.html",
        demo: "demo.html",
      },
    },
  },
});
