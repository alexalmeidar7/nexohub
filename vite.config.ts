import { nexoChatLanOriginPlugin } from "./vite-plugins/nexoChatLanOriginPlugin";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { dynamicXmlPlugin } from "./vite-plugins/dynamicXmlPlugin";
import { logoTransformPlugin } from "./vite-plugins/logoTransformPlugin";
import { roteiroImagePlugin } from "./vite-plugins/roteiroImagePlugin";
import { privateStationData } from "./vite-plugins/privateStationData";

const isolatedMode=(mode:string)=>mode==="offline-r3"||mode==="offline-r4"||mode==="offline-r5";
export default defineConfig(({ mode }) => ({
  ...(isolatedMode(mode)?{
    envPrefix:["VITE_HOUSEMIX_LISTENER_STATIONS","VITE_HOUSEMIX_LOCAL_HMO_ENABLED","VITE_HOUSEMIX_AUTHORITY_ADMIN_ENABLED"],
    define:{
      "import.meta.env.VITE_SUPABASE_URL":JSON.stringify("https://offline.invalid"),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY":JSON.stringify("housemix-local")
    },
  }:{}),
  server: {
    host: "::",
    port: 8080,
    strictPort: true,
    hmr: {
      overlay: false,
    },
  },
  publicDir: isolatedMode(mode) ? false : "public",
  plugins: [privateStationData(isolatedMode(mode),mode==="hmd-r5"), nexoChatLanOriginPlugin(), react(), dynamicXmlPlugin(), logoTransformPlugin(), roteiroImagePlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "@tanstack/react-query"],
  },
  optimizeDeps: {
    include: ["@tanstack/react-query", "react", "react-dom", "react-router-dom", "emoji-picker-react"],
  },
  build: {
    target: "chrome86",
    cssCodeSplit: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // PDF.js loads this asset as a module Worker. Hostinger has served .mjs
        // as text/plain; use the same .js extension as Vite's other ESM chunks.
        assetFileNames: (asset) => {
          const names = asset.names || [];
          return names.some(name => /(?:^|\/)pdf\.worker(?:\.min)?\.mjs$/i.test(name))
            ? "assets/[name]-[hash].js"
            : "assets/[name]-[hash][extname]";
        },
        manualChunks: {
          supabase: ["@supabase/supabase-js"],
          "react-vendor": ["react", "react-dom", "react-router-dom"],
          query: ["@tanstack/react-query"],
          charts: ["recharts"],
          pdf: ["jspdf", "html2canvas-pro"],
          xlsx: ["xlsx"],
          hls: ["hls.js"],
          ffmpeg: ["@ffmpeg/ffmpeg", "@ffmpeg/util"],
          emoji: ["emoji-picker-react"],
          radix: [
            "@radix-ui/react-dialog",
            "@radix-ui/react-dropdown-menu",
            "@radix-ui/react-popover",
            "@radix-ui/react-select",
            "@radix-ui/react-tabs",
            "@radix-ui/react-tooltip",
            "@radix-ui/react-toast",
          ],
        },
      },
    },
  },
}));
