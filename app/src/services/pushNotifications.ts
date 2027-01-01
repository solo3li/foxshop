import { AppState, Platform, Vibration } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { api } from './api';
import {
  registerCustomerWebPush,
  getStoredWebPushToken,
  deleteBrowserWebPushSubscription,
} from './webPush';

let lastRegisteredToken: string | null = null;
let handlerConfigured = false;
let activeAlertPlayer: ReturnType<typeof createAudioPlayer> | null = null;
let activeAlertTimeout: ReturnType<typeof setTimeout> | null = null;

function stopForegroundAlertSound() {
  if (activeAlertTimeout) {
    clearTimeout(activeAlertTimeout);
    activeAlertTimeout = null;
  }
  if (activeAlertPlayer) {
    try {
      activeAlertPlayer.pause();
      activeAlertPlayer.remove();
    } catch {}
    activeAlertPlayer = null;
  }
}

function playForegroundAlertSound() {
  stopForegroundAlertSound();
  try {
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => {});
    const player = createAudioPlayer(require('../../assets/sounds/nawlny_order_alert.wav'));
    activeAlertPlayer = player;
    player.volume = 0.95;
    player.play();
    activeAlertTimeout = setTimeout(() => {
      if (activeAlertPlayer === player) {
        stopForegroundAlertSound();
      }
    }, 1500);
  } catch {
    stopForegroundAlertSound();
  }
}

export function ensureNotificationHandler() {
  if (handlerConfigured || Platform.OS === 'web') return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export async function registerCustomerPushToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return registerCustomerWebPush({
      onToken: async (webToken) => {
        lastRegisteredToken = webToken;
        await api.post('/api/v1/notifications/register-device/', {
          token: webToken,
          platform: 'web',
          device_name: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 100) : 'Web Browser',
        });
      },
    });
  }

  try {
    ensureNotificationHandler();

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('orders_updates_v2', {
        name: 'تحديثات الطلبات والعروض',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 350, 150, 350],
        lightColor: '#D70F64',
        sound: 'nawlny_order_alert.wav',
        enableVibrate: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        showBadge: true,
      });
      await Notifications.setNotificationChannelAsync('general_alerts_v2', {
        name: 'الدعم الفني والتنبيهات العامة',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 120, 250],
        lightColor: '#D70F64',
        sound: 'nawlny_order_alert.wav',
        enableVibrate: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        showBadge: true,
      });
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: true, allowSound: true },
      });
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return null;

    let pushToken: string | null = null;
    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      (Constants as any)?.easConfig?.projectId;

    if (Platform.OS === 'android') {
      // Direct native FCM token so backend dispatches via FCM HTTP v1 without Expo push relay
      try {
        const devToken = await Notifications.getDevicePushTokenAsync();
        pushToken = typeof devToken.data === 'string' ? devToken.data : null;
      } catch {
        pushToken = null;
      }
      if (!pushToken) {
        try {
          const expoToken = await Notifications.getExpoPushTokenAsync(
            projectId ? { projectId } : undefined
          );
          pushToken = expoToken.data;
        } catch {
          pushToken = null;
        }
      }
    } else {
      try {
        const expoToken = await Notifications.getExpoPushTokenAsync(
          projectId ? { projectId } : undefined
        );
        pushToken = expoToken.data;
      } catch {
        const devToken = await Notifications.getDevicePushTokenAsync();
        pushToken = typeof devToken.data === 'string' ? devToken.data : null;
      }
    }

    if (pushToken) {
      lastRegisteredToken = pushToken;
      await api.post('/api/v1/notifications/register-device/', {
        token: pushToken,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        device_name: Device.modelName || Device.deviceName || Platform.OS,
      });
    }
    return pushToken;
  } catch (err) {
    console.warn('[pushNotifications] Token registration skipped:', err);
    return null;
  }
}

export function startCustomerForegroundNotificationFeedback(): () => void {
  if (Platform.OS === 'web') return () => {};
  ensureNotificationHandler();
  const sub = Notifications.addNotificationReceivedListener(() => {
    try {
      Vibration.vibrate([0, 350, 150, 350]);
    } catch {}
    if (AppState.currentState === 'active') {
      playForegroundAlertSound();
    }
  });
  return () => {
    sub.remove();
    stopForegroundAlertSound();
  };
}

export async function unregisterCustomerPushToken(): Promise<void> {
  if (Platform.OS === 'web') {
    const webToken = lastRegisteredToken || getStoredWebPushToken() || '';
    try {
      if (webToken) {
        await api.post('/api/v1/notifications/unregister-device/', { token: webToken });
      }
    } catch {
      // Ignore logout cleanup error
    } finally {
      lastRegisteredToken = null;
      await deleteBrowserWebPushSubscription();
    }
    return;
  }
  try {
    await api.post('/api/v1/notifications/unregister-device/', {
      token: lastRegisteredToken || '',
    });
    lastRegisteredToken = null;
  } catch {
    // Ignore logout cleanup error
  }
}
