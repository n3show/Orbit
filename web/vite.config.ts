import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = 'http://127.0.0.1:8080';

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser only talks to Vite, so the session cookie is first-party and
    // the API sees same-origin requests.
    proxy: { '/auth': api, '/nodes': api, '/node-types': api, '/edges': api },
  },
});
