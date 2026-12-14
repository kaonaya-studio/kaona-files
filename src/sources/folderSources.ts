import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * File sources for the Library explorer.
 *
 * `FileSource` is the shape every source implements; today the only implementation is the native
 * folder access plugin, with the same contract on both phones:
 *  - iOS: the app's own folder, plus folders picked in the system picker (iCloud Drive, Nextcloud
 *    or any File Provider, an SMB server connected in Files such as the Hetzner Storage Box);
 *  - Android: the app's own folder, plus folder trees granted through the system folder picker
 *    (phone storage, SD card, Nextcloud, Google Drive or any DocumentsProvider).
 * A WebDAV source can implement the same interface later.
 */

export interface SourceEntry {
  name: string;
  isDirectory: boolean;
  size?: number;
  /** Milliseconds since epoch */
  modified?: number;
  /** false for an iCloud / File Provider item not downloaded yet (opening downloads it) */
  downloaded: boolean;
}

export interface SourceInfo {
  id: string;
  /** Display name; empty for the built-in "On this iPhone" source (named by the UI) */
  name: string;
  kind: 'local' | 'folder';
  available: boolean;
}

export interface FileSource {
  readonly info: SourceInfo;
  list(path: string): Promise<{ entries: SourceEntry[]; truncated: boolean }>;
  read(path: string): Promise<Uint8Array>;
  write(dirPath: string, name: string, bytes: Uint8Array): Promise<string>;
  createFolder(dirPath: string, name: string): Promise<string>;
}

interface KaonaFolderAccessNativePlugin {
  listSources(): Promise<{ sources: SourceInfo[] }>;
  addFolder(): Promise<{ cancelled: boolean; source?: SourceInfo }>;
  removeSource(options: { sourceId: string }): Promise<{ removed: boolean }>;
  list(options: { sourceId: string; path: string }): Promise<{ entries: SourceEntry[]; truncated: boolean }>;
  readFile(options: { sourceId: string; path: string }): Promise<{ path: string; name: string; size: number }>;
  writeFile(options: { sourceId: string; path: string; name: string; base64: string }): Promise<{ name: string }>;
  createFolder(options: { sourceId: string; path: string; name: string }): Promise<{ name: string }>;
  releaseReadCopies(): Promise<void>;
}

const KaonaFolderAccess = registerPlugin<KaonaFolderAccessNativePlugin>('KaonaFolderAccess');

export function hasFolderSources(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      (Capacitor.getPlatform() === 'ios' || Capacitor.getPlatform() === 'android') &&
      Capacitor.isPluginAvailable('KaonaFolderAccess')
    );
  } catch {
    return false;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Joins path segments relative to a source root ("" is the root). */
export function joinSourcePath(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name;
}

class NativeFolderSource implements FileSource {
  constructor(readonly info: SourceInfo) {}

  list(path: string) {
    return KaonaFolderAccess.list({ sourceId: this.info.id, path });
  }

  async read(path: string): Promise<Uint8Array> {
    const copy = await KaonaFolderAccess.readFile({ sourceId: this.info.id, path });
    // The native side copied the file into a private temp folder: fetch it as binary through
    // Capacitor's file URL rather than pushing base64 over the bridge.
    const res = await fetch(Capacitor.convertFileSrc(copy.path));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async write(dirPath: string, name: string, bytes: Uint8Array): Promise<string> {
    const res = await KaonaFolderAccess.writeFile({
      sourceId: this.info.id,
      path: dirPath,
      name,
      base64: bytesToBase64(bytes),
    });
    return res.name;
  }

  async createFolder(dirPath: string, name: string): Promise<string> {
    const res = await KaonaFolderAccess.createFolder({ sourceId: this.info.id, path: dirPath, name });
    return res.name;
  }
}

export async function listFileSources(): Promise<FileSource[]> {
  if (!hasFolderSources()) return [];
  const { sources } = await KaonaFolderAccess.listSources();
  return sources.map((info) => new NativeFolderSource(info));
}

/** Opens the system folder picker; resolves to the new source, or null if the user cancelled. */
export async function addFolderSource(): Promise<FileSource | null> {
  const res = await KaonaFolderAccess.addFolder();
  if (res.cancelled || !res.source) return null;
  return new NativeFolderSource(res.source);
}

export async function removeFileSource(sourceId: string): Promise<void> {
  await KaonaFolderAccess.removeSource({ sourceId });
}

/** Frees the temp copies made by `read` (once the document is loaded in memory). */
export function releaseSourceReadCopies(): void {
  if (!hasFolderSources()) return;
  KaonaFolderAccess.releaseReadCopies().catch(() => {});
}
