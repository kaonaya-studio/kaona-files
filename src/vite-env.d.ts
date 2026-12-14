/// <reference types="vite/client" />

/** package.json version, injected by vite.config.ts */
declare const __KAONA_APP_VERSION__: string;

declare module '*.mjs?url' {
  const src: string;
  export default src;
}
