import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    vuetify({autoImport:true})
  ],
  resolve:{
    alias:{
      '@':path.resolve(__dirname, './src')
    }
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.spec.js'],
    // Vuetify importa sus .css desde los componentes: que lo procese Vite.
    server: { deps: { inline: ['vuetify'] } },
  },
})
