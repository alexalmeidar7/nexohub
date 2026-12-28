import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import {privateStationData} from './vite-plugins/privateStationData';
export default defineConfig({plugins:[privateStationData(false,true),react()],resolve:{alias:{'@':path.resolve(__dirname,'src')},dedupe:['react','react-dom','react/jsx-runtime','@tanstack/react-query']},build:{outDir:'dist-locutor',emptyOutDir:true,target:'chrome86',rollupOptions:{input:path.resolve(__dirname,'locutor.html')}}});
