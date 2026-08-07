import { supabase } from '@/lib/supabase'

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export interface NotificationPref {
  user_id: string
  category: 'payments' | 'fulfillment' | 'social' | 'account'
  channel: 'email' | 'sms' | 'push'
  enabled: boolean
}

export const DEFAULT_PREFS: Record<string, Record<string, boolean>> = {
  payments: { email: true, sms: true, push: true },
  fulfillment: { email: true, sms: true, push: true },
  social: { email: false, sms: false, push: false },
  account: { email: true, sms: false, push: true },
}

export const CATEGORY_LABELS: Record<string, string> = {
  payments: 'Payments',
  fulfillment: 'Fulfillment',
  social: 'Social',
  account: 'Account',
}

export const CHANNEL_LABELS: Record<string, string> = {
  email: 'Email',
  sms: 'SMS',
  push: 'Push',
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

export async function loadPreferences(userId: string): Promise<NotificationPref[]> {
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('*')
    .eq('user_id', userId)
  if (error) throw error
  return (data ?? []) as NotificationPref[]
}

export async function setPreference(pref: NotificationPref): Promise<void> {
  const { error } = await supabase
    .from('notification_preferences')
    .upsert(
      {
        user_id: pref.user_id,
        category: pref.category,
        channel: pref.channel,
        enabled: pref.enabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,category,channel' }
    )
  if (error) throw error
}

export async function hasPushSubscription(userId: string): Promise<boolean> {
  const { data } = await supabase
    .from('push_subscriptions')
    .select('id')
    .eq('user_id', userId)
    .limit(1)
  return (data?.length ?? 0) > 0
}

export async function enablePush(userId: string): Promise<void> {
  if (!isPushSupported()) throw new Error('Push notifications aren’t supported in this browser')
  if (!VAPID_PUBLIC_KEY) throw new Error('Push isn’t configured yet — try again later')

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notification permission wasn’t granted')

  const reg = await navigator.serviceWorker.register('/sw.js')
  const subscription = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
  })

  const json = subscription.toJSON()
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: subscription.endpoint,
      keys_auth: json.keys?.auth ?? '',
      keys_p256dh: json.keys?.p256dh ?? '',
      user_agent: navigator.userAgent,
    },
    { onConflict: 'endpoint' }
  )
  if (error) throw error
}

export async function disablePush(userId: string): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) await sub.unsubscribe()

  const { error } = await supabase.from('push_subscriptions').delete().eq('user_id', userId)
  if (error) throw error
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}
