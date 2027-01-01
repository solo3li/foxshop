import { AppState, Platform, Vibration } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { api } from './api';
import { centrifugo } from './centrifugo';
import { addMonitoringBreadcrumb, captureException } from './monitoring';
import {
  registerDriverWebPush,
  getStoredDriverWebPushToken,
  deleteDriverBrowserWebPushSubscription,
} from './webPush';

export const OFFER_CHANNEL_ID = 'offers_urgent_v2';
export const GENERAL_CHANNEL_ID = 'general_alerts_v2';
export const OFFER_CATEGORY_ID = 'OFFER_ACTIONS';
export const ACTION_ACCEPT_OFFER = 'ACCEPT_OFFER';
export const ACTION_REJECT_OFFER = 'REJECT_OFFER';
export const BACKGROUND_NOTIFICATION_TASK = 'BACKGROUND_DRIVER_OFFER_PUSH_TASK';

const MAX_NOTIFIED_OFFER_IDS = 200;
const notifiedOfferIds = new Set<string>();
let backgroundTaskRegistrationPromise: Promise<void> | null = null;
let backgroundTaskRegistered = false;
let activeAlertPlayer: ReturnType<typeof createAudioPlayer> | null = null;
let activeAlertTimeout: ReturnType<typeof setTimeout> | null = null;

function rememberNotifiedOffer(offerId: string) {
  if (notifiedOfferIds.has(offerId)) {
    notifiedOfferIds.delete(offerId);
  }
  notifiedOfferIds.add(offerId);
  while (notifiedOfferIds.size > MAX_NOTIFIED_OFFER_IDS) {
    const oldest = notifiedOfferIds.values().next().value;
    if (oldest === undefined) break;
    notifiedOfferIds.delete(oldest);
  }
}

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
    const player = createAudioPlayer(require('../../assets/sounds/nawlny_offer_alert.wav'));
    activeAlertPlayer = player;
    player.volume = 0.8;
    player.play();
    activeAlertTimeout = setTimeout(() => {
      if (activeAlertPlayer === player) {
        stopForegroundAlertSound();
      }
    }, 2200);
  } catch {
    stopForegroundAlertSound();
  }
}

async function ensureBackgroundNotificationTaskRegistered() {
  if (Platform.OS === 'web' || backgroundTaskRegistered) return;
  if (backgroundTaskRegistrationPromise) {
    return backgroundTaskRegistrationPromise;
  }
  backgroundTaskRegistrationPromise = (async () => {
    try {
      await Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK);
      backgroundTaskRegistered = true;
    } catch (err) {
      // Task may already be registered on the native side
      const msg = String(err || '');
      if (msg.toLowerCase().includes('already')) {
        backgroundTaskRegistered = true;
      } else {
        addMonitoringBreadcrumb('notifications', 'registerTaskAsync warning', { error: msg }, 'warning');
      }
    } finally {
      backgroundTaskRegistrationPromise = null;
    }
  })();
  return backgroundTaskRegistrationPromise;
}

// Ensure foreground notifications show banner + play sound for normal alerts,
// while suppressing duplicate tray banners for urgent offers handled by the in-app Offer Modal
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification?.request?.content?.data as Record<string, any> | undefined;
      const evt = String(data?.event || '');
      const isUrgentOffer =
        evt === 'NEW_DELIVERY_OFFER' ||
        evt === 'RETURN_OFFER' ||
        Boolean(data?.offer_id || data?.return_id);
      if (isUrgentOffer) {
        return {
          shouldShowAlert: false,
          shouldShowBanner: false,
          shouldShowList: false,
          shouldPlaySound: false,
          shouldSetBadge: false,
        };
      }
      return {
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      };
    },
  });
}

export async function handleOfferActionResponse(
  actionIdentifier: string,
  data: Record<string, any> | undefined,
  notificationId?: string,
  onCompleted?: () => void
) {
  const offerKind = String(data?.offer_kind || '').toLowerCase();
  const offerId = String(data?.offer_id || data?.return_id || data?.trip_id || '');
  if (!offerId) return;

  try {
    if (actionIdentifier === ACTION_ACCEPT_OFFER) {
      if (offerKind === 'return') {
        await api.post(`/api/v1/driver/returns/${offerId}/accept/`, {});
      } else {
        const res = await api.post(`/api/v1/driver/offers/${offerId}/accept/`, {});
        if (!res.data) {
          await api.post(`/api/v1/driver/trips/${offerId}/accept/`, {});
        }
      }
      if (notificationId) {
        await Notifications.dismissNotificationAsync(notificationId).catch(() => {});
      }
      onCompleted?.();
    } else if (actionIdentifier === ACTION_REJECT_OFFER) {
      if (offerKind === 'return') {
        await api.post(`/api/v1/driver/returns/${offerId}/reject/`, {});
      } else {
        const res = await api.post(`/api/v1/driver/offers/${offerId}/reject/`, {});
        if (!res.data) {
          await api.post(`/api/v1/driver/trips/${offerId}/reject/`, {});
        }
      }
      if (notificationId) {
        await Notifications.dismissNotificationAsync(notificationId).catch(() => {});
      }
      onCompleted?.();
    }
    notifiedOfferIds.delete(offerId);
  } catch (err) {
    console.warn('[pushOfferService] Offer action error:', err);
  }
}

// Register background notification task so action buttons & incoming data pushes work outside the app
if (Platform.OS !== 'web' && typeof TaskManager.defineTask === 'function') {
  TaskManager.defineTask(BACKGROUND_NOTIFICATION_TASK, async ({ data, error }: any) => {
    try {
      if (error) {
        console.warn('[pushOfferService] Background task error:', error);
        addMonitoringBreadcrumb('notifications', 'Background notification task error', { error: String(error) }, 'warning');
        return;
      }
      const actionId = data?.actionIdentifier;
      const notifData = data?.notification?.request?.content?.data || data?.data;
      const notifId = data?.notification?.request?.identifier;

      if (actionId === ACTION_ACCEPT_OFFER || actionId === ACTION_REJECT_OFFER) {
        await handleOfferActionResponse(actionId, notifData, notifId);
      }
    } catch (e) {
      captureException(e, { source: 'BACKGROUND_DRIVER_OFFER_PUSH_TASK' });
    }
  });
}

export async function setupOfferNotificationChannelAndCategory() {
  if (Platform.OS === 'web') return;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(OFFER_CHANNEL_ID, {
      name: 'طلبات التوصيل والمرتجعات العاجلة',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 600, 250, 600, 250, 600],
      lightColor: '#D70F64',
      sound: 'nawlny_offer_alert.wav',
      bypassDnd: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      enableVibrate: true,
      showBadge: true,
      audioAttributes: {
        usage: Notifications.AndroidAudioUsage.NOTIFICATION_RINGTONE,
        contentType: Notifications.AndroidAudioContentType.SONIFICATION,
      },
    });

    await Notifications.setNotificationChannelAsync(GENERAL_CHANNEL_ID, {
      name: 'إشعارات وتحديثات الكابتن',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 350, 150, 350],
      lightColor: '#D70F64',
      sound: 'default',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      enableVibrate: true,
      showBadge: true,
    });
  }

  await Notifications.setNotificationCategoryAsync(OFFER_CATEGORY_ID, [
    {
      identifier: ACTION_ACCEPT_OFFER,
      buttonTitle: 'قبول',
      options: {
        opensAppToForeground: true,
      },
    },
    {
      identifier: ACTION_REJECT_OFFER,
      buttonTitle: 'رفض',
      options: {
        isDestructive: true,
        opensAppToForeground: false,
      },
    },
  ]);

  await ensureBackgroundNotificationTaskRegistered();
}

export async function scheduleLocalOfferNotification(
  offerKind: 'delivery' | 'return',
  payload: Record<string, any>
) {
  if (Platform.OS === 'web') return;
  const offerId = String(payload?.id || payload?.trip_id || payload?.return_id || '');
  if (!offerId || notifiedOfferIds.has(offerId)) return;
  rememberNotifiedOffer(offerId);

  try {
    await setupOfferNotificationChannelAndCategory();
    const orderNum = payload?.order_number || '';
    const storeName = payload?.restaurant?.name || payload?.restaurant_name || 'المتجر';
    const earnings = payload?.driver_earnings || payload?.earnings || '';
    const isReturn = offerKind === 'return';

    const title = isReturn
      ? `مهمة إرجاع أوردر #${orderNum}`
      : `طلب توصيل جديد #${orderNum}`;
    const body = isReturn
      ? `استلام من ${payload?.customer_name || 'العميل'} ← ${storeName}${earnings ? ` • أرباحك ${earnings} ج.م` : ''}`
      : `${storeName}${earnings ? ` • أرباحك ${earnings} ج.م` : ''}`;

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'nawlny_offer_alert.wav',
        sticky: true,
        categoryIdentifier: OFFER_CATEGORY_ID,
        priority: Notifications.AndroidNotificationPriority.MAX,
        vibrate: [0, 600, 250, 600, 250, 600],
        data: {
          event: isReturn ? 'RETURN_OFFER' : 'NEW_DELIVERY_OFFER',
          offer_kind: offerKind,
          offer_id: offerId,
          trip_id: isReturn ? undefined : offerId,
          return_id: isReturn ? offerId : undefined,
          order_number: orderNum,
        },
      },
      trigger:
        Platform.OS === 'android'
          ? { channelId: OFFER_CHANNEL_ID }
          : null,
    });
  } catch (err) {
    console.warn('[pushOfferService] Local offer notification failed:', err);
  }
}

export function startOfferRealtimeListener(userId: string): () => void {
  if (Platform.OS === 'web' || !userId) return () => {};

  const unsubTrip = centrifugo.subscribe(`orders:driver_${userId}`, (data: any) => {
    if (data?.event === 'NEW_DELIVERY_OFFER' && data?.trip) {
      if (AppState.currentState !== 'active') {
        scheduleLocalOfferNotification('delivery', data.trip);
      }
    }
  });

  const unsubReturn = centrifugo.subscribe(`driver_${userId}`, (data: any) => {
    if (data?.event === 'RETURN_OFFER' || data?.is_return_offer) {
      if (AppState.currentState !== 'active') {
        scheduleLocalOfferNotification('return', data);
      }
    }
  });

  return () => {
    unsubTrip();
    unsubReturn();
  };
}

export function startFcmForegroundOfferFallback(onOffer: () => void): () => void {
  if (Platform.OS === 'web') return () => {};
  const sub = Notifications.addNotificationReceivedListener((notification) => {
    const data = notification?.request?.content?.data as Record<string, any> | undefined;
    const evt = String(data?.event || '');
    const isUrgentOffer =
      evt === 'NEW_DELIVERY_OFFER' ||
      evt === 'RETURN_OFFER' ||
      Boolean(data?.offer_id || data?.return_id);

    if (isUrgentOffer) {
      onOffer();
      return;
    }

    // Normal alerts in foreground: trigger double vibration + crisp chime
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

export async function presentLocalDriverStatusNotification(title: string, body: string): Promise<void> {
  try {
    Vibration.vibrate([0, 350, 150, 350]);
  } catch {}
  if (Platform.OS === 'web') {
    return;
  }
  try {
    await setupOfferNotificationChannelAndCategory();
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'nawlny_offer_alert.wav',
        data: { event: 'DRIVER_APPROVED' },
        ...(Platform.OS === 'android' ? { channelId: OFFER_CHANNEL_ID, color: '#D70F64' } : {}),
      },
      trigger: null,
    });
  } catch {
    // Ignore local status notification failures
  }
}

export async function acquireDriverPushDeviceInfo(): Promise<{
  push_token?: string;
  platform?: string;
  device_name?: string;
}> {
  if (Platform.OS === 'web') {
    try {
      const existing = getStoredDriverWebPushToken();
      if (existing) {
        return {
          push_token: existing,
          platform: 'web',
          device_name: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 100) : 'Web Browser',
        };
      }
    } catch {}
    return {};
  }

  try {
    await setupOfferNotificationChannelAndCategory();
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: true, allowSound: true },
      });
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      return {};
    }

    let pushToken: string | null = null;
    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      (Constants as any)?.easConfig?.projectId;

    if (Platform.OS === 'android') {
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

    if (!pushToken) return {};
    return {
      push_token: pushToken,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      device_name: Device.modelName || Device.deviceName || Platform.OS,
    };
  } catch {
    return {};
  }
}

export async function registerDriverPushToken(pendingToken?: string): Promise<string | null> {
  const sendTokenPayload = async (token: string, platform: string, deviceName: string) => {
    await api.request('/api/v1/notifications/register-device/', {
      method: 'POST',
      headers: pendingToken ? { 'X-Pending-Token': pendingToken } : undefined,
      body: JSON.stringify({
        token,
        platform,
        device_name: deviceName,
        ...(pendingToken ? { pending_token: pendingToken } : {}),
      }),
    });
  };

  if (Platform.OS === 'web') {
    return registerDriverWebPush({
      onToken: async (webToken) => {
        await sendTokenPayload(
          webToken,
          'web',
          typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 100) : 'Web Browser'
        );
      },
    });
  }

  try {
    const info = await acquireDriverPushDeviceInfo();
    if (info.push_token) {
      await sendTokenPayload(
        info.push_token,
        info.platform || (Platform.OS === 'ios' ? 'ios' : 'android'),
        info.device_name || Device.modelName || Device.deviceName || Platform.OS
      );
      return info.push_token;
    }
    return null;
  } catch (err) {
    console.warn('[pushOfferService] Token registration failed:', err);
    return null;
  }
}

export async function unregisterDriverPushToken(): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      const webToken = getStoredDriverWebPushToken() || '';
      if (webToken) {
        await api.post('/api/v1/notifications/unregister-device/', { token: webToken });
      }
      await deleteDriverBrowserWebPushSubscription();
      return;
    }
    await api.post('/api/v1/notifications/unregister-device/', {});
  } catch {
    // Ignore logout cleanup error
  }
}
