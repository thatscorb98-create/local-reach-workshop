// https://vite.dev/config/
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  // SUPABASE_URL / SUPABASE_ANON_KEY work as build env names too. The service
  // role key does not match either prefix and never reaches the browser.
  envPrefix: ['VITE_', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'],
  // The local desk server (`npm run serve`) holds the real leads file. In dev
  // the page asks it for /api/leads so the phone view shows real rows.
  server: { host: '0.0.0.0', port: 3001, proxy: { '/api': 'http://127.0.0.1:4180' } },
  preview: { host: '0.0.0.0', port: 3001 },
});
