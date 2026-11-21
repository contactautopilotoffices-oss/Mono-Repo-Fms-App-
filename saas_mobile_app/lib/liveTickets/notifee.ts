/**
 * Safe Notifee access: the module is required lazily and every call is guarded, so an app build without the
 * native module (or iOS before the Live Activity work) just skips the live cards instead of crashing.
 */
import { NativeModules, Platform } from 'react-native';

let mod: any = null;
let tried = false;

export function notifeeMod(): any | null {
  if (tried) return mod;
  tried = true;
  if (Platform.OS === 'web') return null;
  if (!NativeModules.NotifeeApiModule) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    mod = require('@notifee/react-native');
  } catch {
    mod = null;
  }
  return mod;
}

export const hasNotifee = () => !!notifeeMod();

export const CH = {
  /** Ring for "assigned to you": high importance, sound, long vibration, public on the lock screen. */
  ring: 'ticket_ring_v1',
  /** Pinned live tracker: low importance, silent, public. */
  live: 'ticket_live_v1',
} as const;

let channelsReady: Promise<void> | null = null;

export function ensureChannels(): Promise<void> {
  const m = notifeeMod();
  if (!m || Platform.OS !== 'android') return Promise.resolve();
  if (channelsReady) return channelsReady;
  const { default: notifee, AndroidImportance, AndroidVisibility } = m;
  channelsReady = (async () => {
    try {
      await notifee.createChannel({
        id: CH.ring,
        name: 'Ticket assigned to you (ringing)',
        description: 'Rings and wakes the screen when a ticket is assigned to you',
        importance: AndroidImportance.HIGH,
        visibility: AndroidVisibility.PUBLIC,
        sound: 'notification',
        vibration: true,
        vibrationPattern: [300, 700, 300, 700, 300, 700],
        lights: true,
        lightColor: '#2F6B73',
        bypassDnd: true,
      });
      await notifee.createChannel({
        id: CH.live,
        name: 'Live ticket tracker',
        description: 'Running ticket with time left to SLA, on the lock screen',
        importance: AndroidImportance.LOW,
        visibility: AndroidVisibility.PUBLIC,
        vibration: false,
      });
    } catch (e) {
      console.warn('[liveTickets] channels', e);
      channelsReady = null;
    }
  })();
  return channelsReady;
}

export async function requestNotifeePermission() {
  const m = notifeeMod();
  if (!m) return;
  try {
    await m.default.requestPermission();
  } catch {
    // the push permission explainer already asked
  }
}
