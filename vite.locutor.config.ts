import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
export default defineConfig({plugins:[react()],resolve:{alias:{'@':path.resolve(__dirname,'src')},dedupe:['react','react-dom','react/jsx-runtime','@tanstack/react-query']},build:{outDir:'dist-locutor',emptyOutDir:true,target:'chrome86',rollupOptions:{input:path.resolve(__dirname,'locutor.html')}}});
