import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const groups: Record<string, string[]> = {
  vendor: ['react', 'react-dom', 'react-router', '@supabase'],
  map: ['d3-geo', 'd3-array', 'topojson-client', 'world-atlas'],
  charts: ['recharts', 'd3-'],
  pdf: ['jspdf', 'html2canvas'],
  sheets: ['xlsx', 'papaparse'],
};

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          for (const [name, pkgs] of Object.entries(groups)) if (pkgs.some((p) => id.includes(`node_modules/${p}`))) return name;
          return undefined;
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as never);
