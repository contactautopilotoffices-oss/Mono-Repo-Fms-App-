/**
 * Mounted once in the root layout. Keeps the live ticket cards in sync and turns "assigned to you" pushes into
 * the ringing alert. Also handles taps on the notification buttons (View ticket, Reassign, Add photo, Complete).
 */
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useAuth } from '@/hooks/useAuth';
import { notifeeMod, ensureChannels } from '@/lib/liveTickets/notifee';
import { loadAlertSettings } from '@/lib/liveTickets/settings';
import { setLiveScope, syncLiveTickets } from '@/lib/liveTickets/sync';
import { catchUp, markOpened, onAssignedPush } from '@/lib/liveTickets/assigned';

function openTicket(data: Record<string, any> | undefined, action?: string) {
  const ticketId = String(data?.ticketId ?? '');
  const propertyId = String(data?.propertyId ?? '');
  if (!ticketId || !propertyId || ticketId.startsWith('preview-')) return;
  void markOpened(ticketId);
  const q = action && action !== 'open' && action !== 'view' && action !== 'default' ? `?action=${action}` : '';
  router.push(`/property/${propertyId}/tickets/${ticketId}${q}` as any);
}

export default function LiveTicketsHost() {
  const { user, membership, isLoading } = useAuth() as any;
  const userId: string | undefined = user?.id;
  const propertyIds: string[] = (membership?.properties ?? []).map((p: any) => p.id).filter(Boolean);
  const pidsRef = useRef(propertyIds);
  pidsRef.current = propertyIds;
  setLiveScope({ orgId: membership?.org_id ?? null, propertyIds });

  // Start: channels, settings, first sync, catch-up for tickets assigned while the app was closed.
  useEffect(() => {
    if (isLoading || !userId || Platform.OS === 'web') return;
    void (async () => {
      await loadAlertSettings();
      await ensureChannels();
      await syncLiveTickets(userId, pidsRef.current, true);
      await catchUp(userId);
    })();
  }, [userId, isLoading, membership?.org_id]);

  // App comes back to the front: refresh the cards.
  useEffect(() => {
    if (!userId) return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void syncLiveTickets(userId, pidsRef.current);
    });
    return () => sub.remove();
  }, [userId]);

  // Pushes while the app is open: ring for my own assignments, refresh cards for any ticket change.
  useEffect(() => {
    if (!userId || Platform.OS === 'web') return;
    const sub = Notifications.addNotificationReceivedListener((n) => {
      const data = (n.request.content.data ?? {}) as Record<string, any>;
      const type = String(data.type ?? '');
      if (!type.startsWith('TICKET')) return;
      if ((type === 'TICKET_ASSIGNED' || type === 'TICKET_REASSIGNED') && data.ticketId) void onAssignedPush(String(data.ticketId), userId);
      setTimeout(() => void syncLiveTickets(userId, pidsRef.current, true), 800);
    });
    return () => sub.remove();
  }, [userId]);

  // Taps on our own notifications (live card, re-ring alarm) and their buttons.
  useEffect(() => {
    const m = notifeeMod();
    if (!m || !userId) return;
    const { default: notifee, EventType } = m;
    const handle = (type: number, detail: any) => {
      if (type !== EventType.PRESS && type !== EventType.ACTION_PRESS) return;
      const data = detail?.notification?.data;
      const id = detail?.pressAction?.id ?? 'open';
      openTicket(data, id);
    };
    const off = notifee.onForegroundEvent(({ type, detail }: any) => handle(type, detail));
    notifee
      .getInitialNotification()
      .then((init: any) => {
        if (init?.notification) openTicket(init.notification.data, init.pressAction?.id);
      })
      .catch(() => null);
    return () => off();
  }, [userId]);

  return null;
}
