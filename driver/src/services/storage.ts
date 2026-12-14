import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

let kvStore: any = null;
if (Platform.OS !== 'web') {
  try {
    kvStore = require('expo-sqlite/kv-store').default;
  } catch {
    kvStore = null;
  }
}

// High-speed synchronous SQLite KV-Store on Native + localStorage on Web (with AsyncStorage migration fallback)
export const storage = {
  async getItem(key: string): Promise<string | null> {
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
      if (kvStore?.getItemSync) {
        try {
          const val = kvStore.getItemSync(key);
          if (val !== null && val !== undefined) return val;
          // One-time read migration from legacy AsyncStorage so existing drivers keep their session
          const legacy = await AsyncStorage.getItem(key);
          if (legacy !== null) {
            try {
              kvStore.setItemSync(key, legacy);
            } catch {}
          }
          return legacy;
        } catch {
          return await AsyncStorage.getItem(key);
        }
      }
      return await AsyncStorage.getItem(key);
    } catch (e) {
      console.warn(`[storage] getItem failed for ${key}:`, e);
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
      if (kvStore?.setItemSync) {
        try {
          kvStore.setItemSync(key, value);
          return;
        } catch {
          // Fall back to AsyncStorage only if kv-store write fails
        }
      }
      await AsyncStorage.setItem(key, value);
    } catch (e) {
      console.warn(`[storage] setItem failed for ${key}:`, e);
    }
  },

  async removeItem(key: string): Promise<void> {
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
        return;
      }
      if (kvStore?.removeItemSync) {
        try {
          kvStore.removeItemSync(key);
        } catch {}
      }
      await AsyncStorage.removeItem(key);
    } catch (e) {
      console.warn(`[storage] removeItem failed for ${key}:`, e);
    }
  },
};
