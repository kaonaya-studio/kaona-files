import { Capacitor } from '@capacitor/core';

/**
 * Password protection for PDFs (AES/RC4 encryption through pdf-encrypt-lite) is
 * left out of the iPhone app: the App Store build declares
 * ITSAppUsesNonExemptEncryption = false, which only holds if the app does not
 * encrypt user content. Desktop and Android keep the feature.
 */
export function isPdfPasswordProtectionAvailable(): boolean {
  return !(Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios');
}

/**
 * The native media plugin (AVFoundation / ImageIO on iOS, Media3 / ExifInterface on Android)
 * is there: photo location removal and native compression can be offered.
 */
export function hasNativeMediaTools(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('KaonaMediaCompressor');
}
