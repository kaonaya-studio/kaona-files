import type { Plugin } from 'vite';

export const NPM_NOTICES_FILE: string;
export function npmLicenses(options: { appName: string; nodeModules: string; required?: string[] }): Plugin;
