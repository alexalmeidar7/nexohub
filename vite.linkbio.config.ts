// Public Link Bio page, on its own: `npx vite build -c vite.linkbio.config.ts` writes hostinger/nexo-master/pagina.
import path from "path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
  root: path.resolve(__dirname, "src/linkbio-page"), base: "/nexo-master/pagina/", publicDir: false, plugins: [react()],
  resolve: { alias: [{ find: "@/integrations/supabase/client", replacement: path.resolve(__dirname, "src/linkbio-page/client.ts") }, { find: "@", replacement: path.resolve(__dirname, "src") }] },
  css: { postcss: __dirname },
  build: { target: "chrome86", outDir: path.resolve(__dirname, "hostinger/nexo-master/pagina"), emptyOutDir: true },
});
