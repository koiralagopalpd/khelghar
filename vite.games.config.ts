import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

const PORTAL_HEADERS = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' https://router.project-osrm.org https://api.open-meteo.com https://overpass-api.de; frame-ancestors 'self' https://gopalkoirala.com.np https://*.gopalkoirala.com.np; object-src 'none'; base-uri 'self'
`;

export default defineConfig(() => {
  const rootDir = import.meta.dirname;
  const offlineStubPath = path.resolve(rootDir, 'src/games-portal/offlineServiceStub.ts');
  const distGamesDir = path.resolve(rootDir, 'dist-games');

  return {
    base: './',
    publicDir: false as const,
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'finalize-standalone-games-portal',
        apply: 'build' as const,
        closeBundle(error?: Error): void {
          if (error) return;
          const gamesHtml = path.join(distGamesDir, 'games.html');
          const indexHtml = path.join(distGamesDir, 'index.html');
          if (fs.existsSync(gamesHtml)) {
            fs.renameSync(gamesHtml, indexHtml);
          }
          const publicAssets = path.resolve(rootDir, 'public/assets');
          const distAssets = path.join(distGamesDir, 'assets');
          if (fs.existsSync(publicAssets)) {
            fs.cpSync(publicAssets, distAssets, {
              recursive: true,
              force: true,
              filter: (src) => !src.includes(`${path.sep}aistudio`),
            });
          }
          const gamesManifestSrc = path.resolve(rootDir, 'public/games/games.json');
          if (fs.existsSync(gamesManifestSrc)) {
            fs.copyFileSync(gamesManifestSrc, path.join(distGamesDir, 'games.json'));
          }
          fs.writeFileSync(path.join(distGamesDir, '_headers'), PORTAL_HEADERS, 'utf8');
        },
      },
    ],
    resolve: {
      alias: [
        {
          find: /^(?:\.\.\/)+lib\/cloudflareService(?:\.ts)?$/,
          replacement: offlineStubPath,
        },
        {
          find: '@',
          replacement: rootDir,
        },
      ],
    },
    build: {
      outDir: 'dist-games',
      emptyOutDir: true,
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        input: {
          games: path.resolve(rootDir, 'games.html'),
        },
      },
    },
  };
});
