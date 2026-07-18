import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  define: {
    'import.meta.env.VITE_LEXISYNC_API_URL': JSON.stringify(
      process.env.VITE_LEXISYNC_API_URL || process.env.LEXISYNC_API_URL || 'https://lexisync-six.vercel.app'
    ),
  },
});