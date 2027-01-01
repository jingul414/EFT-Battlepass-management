import tailwindcss from '@tailwindcss/postcss';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/EFT-Battlepass-management/' : '/',
  css: { postcss: { plugins: [tailwindcss()] } },
  plugins: [react()],
  build: {
    // The OCR worker requests <language>.traineddata.gz by name.
    rolldownOptions: {
      output: {
        assetFileNames: (asset) => asset.names.includes('eng.traineddata.gz')
          ? 'assets/ocr/eng.traineddata.gz'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
});
