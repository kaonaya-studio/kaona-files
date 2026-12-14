// Admin-only tools and the "Preview as a standard user" switch (Settings > App).
//
// `isAdmin` comes from kaona-api (/v1/auth/me, read strictly in electron/kaona-account.cjs).
// The switch is offered on the real flag, and everything else follows the effective view: so
// turning the preview on never hides the switch that turns it off.

export const PREVIEW_NON_ADMIN_KEY = 'kaona:previewNonAdmin';

export function readPreviewNonAdmin(storage: Pick<Storage, 'getItem'> | null | undefined): boolean {
  try {
    return storage?.getItem(PREVIEW_NON_ADMIN_KEY) === '1';
  } catch {
    return false;
  }
}

export function writePreviewNonAdmin(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined,
  on: boolean
): void {
  try {
    if (on) storage?.setItem(PREVIEW_NON_ADMIN_KEY, '1');
    else storage?.removeItem(PREVIEW_NON_ADMIN_KEY);
  } catch {
    // private mode: the preview lasts for this window only
  }
}

/** Admin-only tools show only for a real admin who is not previewing the standard view. */
export function isAdminView(isAdmin: boolean | null | undefined, previewNonAdmin: boolean): boolean {
  return isAdmin === true && !previewNonAdmin;
}

/** The preview switch itself follows the real flag. */
export function showsAdminPreviewSwitch(isAdmin: boolean | null | undefined): boolean {
  return isAdmin === true;
}
