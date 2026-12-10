import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  // SUPABASE_URL / SUPABASE_ANON_KEY work as build env names too. The service
  // role key does not match either prefix and never reaches the browser.
  envPrefix: ['VITE_', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'],
  server: { host: '0.0.0.0', port: 3001 },
  preview: { host: '0.0.0.0', port: 3001 },
});
