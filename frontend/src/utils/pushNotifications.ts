import { apiClient } from '../api/client';

export interface PushPreferences {
  enabled: boolean;
  mode: 'all' | 'releases' | 'social' | 'custom';
  releases: boolean;
  social_likes: boolean;
  social_comments: boolean;
  social_mentions: boolean;
  social_follows: boolean;
}

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  enabled: false,
  mode: 'all',
  releases: true,
  social_likes: true,
  social_comments: true,
  social_mentions: true,
  social_follows: true,
};

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function isIOSNonStandalone(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true;
  return isIOS && !isStandalone;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getCurrentDeviceSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function subscribeDeviceToPush(): Promise<{
  preferences: PushPreferences;
  subscriptions_count: number;
}> {
  if (!isPushSupported()) {
    throw new Error('PUSH_UNSUPPORTED');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('PERMISSION_DENIED');
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();

  if (!subscription) {
    const keyResp = await apiClient.get('/notifications/push/vapid-public-key');
    const publicKey = keyResp.data?.public_key;
    if (!publicKey) {
      throw new Error('VAPID_KEY_MISSING');
    }
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
    });
  }

  const json = subscription.toJSON();
  const res = await apiClient.post('/notifications/push/subscribe', {
    endpoint: json.endpoint,
    keys: {
      p256dh: json.keys?.p256dh || '',
      auth: json.keys?.auth || '',
    },
  });
  return res.data;
}

export async function unsubscribeDeviceFromPush(): Promise<{
  preferences: PushPreferences;
  subscriptions_count: number;
}> {
  let endpoint: string | undefined;
  if (isPushSupported()) {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      endpoint = subscription.endpoint;
      await subscription.unsubscribe().catch(() => false);
    }
  }
  const res = await apiClient.post('/notifications/push/unsubscribe', { endpoint });
  return res.data;
}
