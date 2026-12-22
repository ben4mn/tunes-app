import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Spotify only allows loopback IPs (not "localhost") for http redirect URIs.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Same path as production's nginx pass-through to the Spotify Web API.
    proxy: { '/sp': { target: 'https://api.spotify.com', changeOrigin: true, rewrite: (p) => p.replace(/^\/sp/, '/v1') } },
  },
})
