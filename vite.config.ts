import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { npmLicenses } from './scripts/npm-licenses.mjs';
import type { Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { webNoticeFiles } from './scripts/web-notices.mjs';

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
// copyright notices (scripts/web-notices.mjs: LICENSE.md, THIRD-PARTY-NOTICES.md, licenses/…)
// travel with it, at the root of every build, as in the desktop package.

function thirdPartyNotices(): Plugin {
  return {
    name: 'kaona-third-party-notices',
    apply: 'build',
    generateBundle() {
      for (const fileName of webNoticeFiles()) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(`./${fileName}`, import.meta.url)) });
      }
    },
  };
}

// Packages the bundle must contain: the build stops if one is missing from the npm licence file.
const NPM_REQUIRED = ['pdf-lib', 'pako', 'node-forge', 'qrcode', 'pdfjs-dist', 'react', 'lucide-react'];

// Service addresses come from the environment (KAONA_API, KAONA_SITE, KAONA_BUG_RELAY), read from the
// local .env.local file or the process. A missing value stays empty: the feature is off, and the
// page's connect-src does not list it.
function serviceOrigin(value: string | undefined): string {
  try {
    const u = new URL(String(value || '').trim());
    return u.protocol === 'https:' ? u.origin : '';
  } catch {
    return '';
  }
}

function serviceConfig(mode: string) {
  const env = loadEnv(mode, process.cwd(), 'KAONA_');
  const pick = (k: string) => process.env[k] || env[k];
  const bugRelay = (pick('KAONA_BUG_RELAY') || '').trim();
  return {
    api: serviceOrigin(pick('KAONA_API')),
    site: serviceOrigin(pick('KAONA_SITE')),
    bugRelay: serviceOrigin(bugRelay) ? bugRelay : '',
  };
}

function serviceCsp(mode: string): Plugin {
  const s = serviceConfig(mode);
  const origins = [s.api, s.bugRelay ? serviceOrigin(s.bugRelay) : ''].filter(Boolean);
  return {
    name: 'kaona-service-csp',
    transformIndexHtml: (html) => html.replace('%KAONA_CONNECT_SRC%', origins.join(' ')),
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  define: {
    __KAONA_APP_VERSION__: JSON.stringify(APP_VERSION),
    __KAONA_SERVICES__: JSON.stringify(serviceConfig(mode)),
  },
  plugins: [
    react(),
    serviceCsp(mode),
    tailwindcss(),
    strictScriptCsp(),
    thirdPartyNotices(),
    // dist/licenses/npm/THIRD-PARTY-npm.txt: the licence texts of the npm packages in the bundle.
    npmLicenses({
      appName: 'Kaona Files',
      nodeModules: fileURLToPath(new URL('./node_modules', import.meta.url)),
      required: NPM_REQUIRED,
    }),
  ],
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
}));
