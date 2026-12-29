import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import {privateStationData} from './vite-plugins/privateStationData';
// The separate vMix Control and Player: one page, the program chooses which one it opens (desktop/module-main.cjs).
export default defineConfig({plugins:[privateStationData(false,true),react()],define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify('https://offline.invalid'),'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify('housemix-local')},resolve:{alias:{'@':path.resolve(__dirname,'src')},dedupe:['react','react-dom','react/jsx-runtime','@tanstack/react-query']},build:{outDir:'dist-modulo',emptyOutDir:true,target:'chrome86',chunkSizeWarningLimit:3000,rollupOptions:{input:path.resolve(__dirname,'modulo.html')}}});
