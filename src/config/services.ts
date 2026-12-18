/** Addresses of the online services. Read at build time from the environment (see .env.example);
 *  an empty value switches the matching feature off. */
declare const __KAONA_SERVICES__: { api: string; site: string; bugRelay: string };

const raw = typeof __KAONA_SERVICES__ === 'undefined' ? { api: '', site: '', bugRelay: '' } : __KAONA_SERVICES__;

export const SERVICES = {
  /** Update and account service. */
  api: raw.api,
  /** Public site. */
  site: raw.site,
  /** Bug report relay (full address). */
  bugRelay: raw.bugRelay,
} as const;

/** Host shown for the update service ("" when not configured). */
export function apiHost(): string {
  try {
    return SERVICES.api ? new URL(SERVICES.api).host : '';
  } catch {
    return '';
  }
}
