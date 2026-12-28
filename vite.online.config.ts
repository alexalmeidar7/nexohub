import path from "path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { privateStationData } from "./vite-plugins/privateStationData";
// House Mix Online (housemix.nexobrasil.net/online/): the station's screens in a browser. `npx vite build -c vite.online.config.ts`
// writes hostinger/online. Same privacy rules as the installer: no client e-mail or ID goes in the page.
const at = (...parts: string[]) => path.resolve(__dirname, ...parts);
export default defineConfig(({ mode }) => ({
  root: at("src/online-page"), base: "/online/", publicDir: at("src/online-page/public"), envDir: false as unknown as string,
  define: { "import.meta.env.VITE_SUPABASE_URL": JSON.stringify("https://offline.invalid"), "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify("housemix-local"), "import.meta.env.VITE_ONLINE_TEST": JSON.stringify(mode === "teste" ? "true" : "false") },
  plugins: [privateStationData(false, true), react()],
  resolve: { dedupe: ["react", "react-dom"], alias: [
    { find: "node:crypto", replacement: at("src/online-page/shims/crypto.ts") }, { find: /^ws$/, replacement: at("src/online-page/shims/network.ts") },
    { find: /^\.\/(?:local-program-tls|lan-discovery)\.cjs$/, replacement: at("src/online-page/shims/network.ts") }, { find: "@", replacement: at("src") }] },
  css: { postcss: __dirname },
  build: { target: "chrome86", outDir: at("hostinger/online"), emptyOutDir: true, chunkSizeWarningLimit: 3000, commonjsOptions: { include: [/node_modules/, /desktop[\\/].*\.cjs$/], transformMixedEsModules: true },
    rollupOptions: { output: { assetFileNames: asset => (asset.names ?? []).some(name => /pdf\.worker(?:\.min)?\.mjs$/i.test(name)) ? "assets/[name]-[hash].js" : "assets/[name]-[hash][extname]" } } },
}));
