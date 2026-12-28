import { defineConfig } from 'vite'
export default defineConfig({
  base: './',
  build: { assetsInlineLimit: 120000, modulePreload: false, target: 'es2022' },
})
