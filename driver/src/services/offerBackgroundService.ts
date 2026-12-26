import { NativeModules, Platform } from 'react-native';
import { api } from './api';
import { storage } from './storage';

interface NawlnyOfferNativeModule {
  updateCredentials: (
    baseUrl: string,
    accessToken: string,
    refreshToken: string,
    isOnline: boolean
  ) => void;
  clearCredentials: () => Promise<boolean>;
  openAppNotificationSettings: () => Promise<boolean>;
}

const nativeModule: NawlnyOfferNativeModule | undefined =
  Platform.OS === 'android' ? NativeModules.NawlnyOfferService : undefined;

async function readTokens() {
  const [accessToken, refreshToken] = await Promise.all([
    storage.getItem('foxshop_driver_access_token'),
    storage.getItem('foxshop_driver_refresh_token'),
  ]);
  return {
    baseUrl: api.getBaseUrl(),
    accessToken: accessToken || '',
    refreshToken: refreshToken || '',
  };
}

/**
 * Syncs JWT credentials with the native Android NawlnyFirebaseMessagingService &
 * NawlnyOfferActionReceiver so background FCM Accept/Reject buttons & token rotation work.
 */
export async function syncOfferCredentials(isOnline: boolean): Promise<void> {
  if (Platform.OS !== 'android' || !nativeModule) return;

  try {
    const { baseUrl, accessToken, refreshToken } = await readTokens();
    if (!baseUrl || !accessToken) {
      await nativeModule.clearCredentials();
      return;
    }
    nativeModule.updateCredentials(baseUrl, accessToken, refreshToken, isOnline);
  } catch (err) {
    console.warn('[offerBackgroundService] Failed to sync native FCM credentials:', err);
  }
}

export async function clearOfferCredentials(): Promise<void> {
  if (Platform.OS !== 'android' || !nativeModule) return;

  try {
    await nativeModule.clearCredentials();
  } catch (err) {
    console.warn('[offerBackgroundService] Failed to clear native FCM credentials:', err);
  }
}

export async function openAppNotificationSettings(): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.openAppNotificationSettings) return false;
  try {
    return await nativeModule.openAppNotificationSettings();
  } catch {
    return false;
  }
}
