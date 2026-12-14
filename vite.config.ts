import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';
import { readFileSync, readdirSync } from 'node:fs';

// App version shown in the UI when no desktop/extension bridge reports one (iOS, Android, web).
const APP_VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version as string;

// The production build (desktop app and browser extension) forbids inline scripts, so an
// injected <script> or on*= handler cannot run. The dev server keeps 'unsafe-inline' (React
// refresh preamble), and so does `--mode mobile`: Capacitor on Android injects its bridge as an
// inline script into index.html.
function strictScriptCsp(): Plugin {
  let mode = 'production';
  return {
    name: 'kaona-strict-script-csp',
    apply: 'build',
    configResolved(config) {
      mode = config.mode;
    },
    transformIndexHtml(html) {
      if (mode === 'mobile') return html;
      const loose = "script-src 'self' 'unsafe-inline'";
      if (!html.includes(loose)) {
        throw new Error('kaona-strict-script-csp: expected script-src directive not found in index.html');
      }
      return html.replace(loose, "script-src 'self'");
    },
  };
}

// The browser extension and the iOS and Android apps ship `dist/` only. The licence texts and
// copyright notices of what `public/` brings (fonts, Tesseract, pdf.js CMaps) travel with it:
// `THIRD-PARTY-NOTICES.md` and `licenses/` at the root of every build, as in the desktop package.
const NOTICE_DIRS = ['fonts', 'tesseract', 'pdfjs-cmaps'];

function thirdPartyNotices(): Plugin {
  return {
    name: 'kaona-third-party-notices',
    apply: 'build',
    generateBundle() {
      const add = (fileName: string) =>
        this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(`./${fileName}`, import.meta.url)) });
      add('THIRD-PARTY-NOTICES.md');
      for (const dir of NOTICE_DIRS) {
        for (const name of readdirSync(new URL(`./licenses/${dir}/`, import.meta.url))) add(`licenses/${dir}/${name}`);
      }
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __KAONA_APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [react(), tailwindcss(), strictScriptCsp(), thirdPartyNotices()],
  server: {
    port: 5173,
    strictPort: true,
  },
  optimizeDeps: {
    include: ['pdf-lib', '@pdf-lib/fontkit', 'jszip', 'lucide-react'],
  },
  build: {
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('pdfjs-dist')) return 'vendor-pdfjs';
          if (id.includes('pdf-lib') || id.includes('@pdf-lib')) return 'vendor-pdflib';
          if (id.includes('tesseract')) return 'vendor-ocr';
          if (
            id.includes('mammoth') ||
            id.includes('xlsx') ||
            id.includes('pptxgenjs')
          ) {
            return 'vendor-office';
          }
          if (id.includes('node-forge') || id.includes('jszip')) {
            return 'vendor-crypto';
          }
          return undefined;
        },
      },
    },
  },
});
