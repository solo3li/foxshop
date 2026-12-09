import { AppState, NativeModules, Platform } from 'react-native';
import { api } from './api';
import { storage } from './storage';

interface HatlyOfferNativeModule {
  startService: (baseUrl: string, accessToken: string, refreshToken: string) => Promise<boolean>;
  updateCredentials: (
    baseUrl: string,
    accessToken: string,
    refreshToken: string,
    isOnline: boolean
  ) => void;
  stopService: () => Promise<boolean>;
  isRunning: () => Promise<boolean>;
}

const nativeModule: HatlyOfferNativeModule | undefined =
  Platform.OS === 'android' ? NativeModules.HatlyOfferService : undefined;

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

export async function startIndependentOfferService(): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule) return false;
  if (AppState.currentState !== 'active') return false;

  try {
    const { baseUrl, accessToken, refreshToken } = await readTokens();
    if (!baseUrl || !accessToken) return false;
    return await nativeModule.startService(baseUrl, accessToken, refreshToken);
  } catch (err) {
    console.warn('[offerBackgroundService] Failed to start service:', err);
    return false;
  }
}

export async function syncIndependentOfferService(isOnline: boolean): Promise<void> {
  if (Platform.OS !== 'android' || !nativeModule) return;

  try {
    const { baseUrl, accessToken, refreshToken } = await readTokens();
    nativeModule.updateCredentials(baseUrl, accessToken, refreshToken, isOnline);

    if (!isOnline || !accessToken) {
      await nativeModule.stopService();
      return;
    }

    if (AppState.currentState === 'active') {
      const running = await nativeModule.isRunning();
      if (!running) {
        await nativeModule.startService(baseUrl, accessToken, refreshToken);
      }
    }
  } catch (err) {
    console.warn('[offerBackgroundService] Failed to sync service:', err);
  }
}

export async function stopIndependentOfferService(): Promise<void> {
  if (Platform.OS !== 'android' || !nativeModule) return;

  try {
    await nativeModule.stopService();
  } catch (err) {
    console.warn('[offerBackgroundService] Failed to stop service:', err);
  }
}
