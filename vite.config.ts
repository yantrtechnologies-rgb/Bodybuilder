import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: true, // reachable from a phone on the same Wi-Fi for mobile testing
    proxy: Object.fromEntries(['/api', '/guide'].map((p) => [p, `http://localhost:${process.env.API_PORT || 5000}`])), // /guide: the user guide, served by the API server
  },
});
