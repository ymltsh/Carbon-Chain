import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
const path = p => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  root: path('./'), base: '/mail/app/', plugins: [vue()],
  build: {outDir:path('../../dist/mail-workspace'), emptyOutDir:true, assetsInlineLimit:0}
});
