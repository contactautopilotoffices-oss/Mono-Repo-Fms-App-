/**
 * "Ticket assigned to you" full-screen alert (Figma "10 Ticket assigned alerts": 02 rings, 04 +1 more, 06 reassign,
 * 07 reassigned, 09 assigned while away). Look in dark teal (owner: never black). Tickets are auto-assigned, so
 * the only actions are View ticket and Reassign; "Silence ringing" stops the sound but keeps the alert.
 *
 * Preview mode (from Ticket alert settings) uses a sample ticket and never calls the server.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, Vibration, View } from 'react-native';
import { Stack, router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeIn, FadeInDown, SlideInDown, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Bell, BellOff, Check, ChevronRight, Clock3, MapPin, UsersRound, X } from 'lucide-react-native';
import Tap from '@/components/ui/Tap';
import { OC, OF, OR } from '@/components/ops/theme';
import { showSuccess } from '@/components/ops/Motion';
import { toast } from '@/lib/toast';
import { haptics } from '@/lib/haptics';
import { alertQueue, dropFromQueue, loadAssignees, markOpened, onAlertQueue, reassignTicket, setAlertScreenOpen, type Assignee, type QueuedAlert } from '@/lib/liveTickets/assigned';
import { fmtDur, minsLeft, placeOf } from '@/lib/liveTickets/tracker';
import { getAlertSettings } from '@/lib/liveTickets/settings';
import { CH, ensureChannels, notifeeMod } from '@/lib/liveTickets/notifee';

// Same order as the real list: fewest open tickets first.
const SAMPLE_PEOPLE: Assignee[] = [
  { id: 'b', full_name: 'Suresh More', role: 'mst', open_count: 0 },
  { id: 'a', full_name: 'Amit Shah', role: 'mst', open_count: 1 },
  { id: 'c', full_name: 'Rakesh Verma', role: 'mst', open_count: 3 },
];

const PRIORITY: Record<string, { label: string; bg: string; fg: string }> = {
  critical: { label: 'CRITICAL', bg: '#B91C1C', fg: '#fff' },
  urgent: { label: 'URGENT', bg: '#B91C1C', fg: '#fff' },
  high: { label: 'HIGH', bg: '#EA580C', fg: '#fff' },
  medium: { label: 'MEDIUM', bg: '#FEF3C7', fg: '#B45309' },
  low: { label: 'LOW', bg: '#E0F2FE', fg: '#0369A1' },
};

function ago(iso?: string | null) {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}
const t12 = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase() : '');
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

/* ---------------------------------------------------------------- ringing */

/**
 * Ring while the alert is on screen: a looping notification sound on our own channel, plus a long vibration
 * pattern. expo-av's Sound.createAsync throws 'iterator method is not callable' on this build (tested on the
 * realme 2026-11-21, both require() and android.resource URIs), so there is no media-stream ring yet; with the
 * phone on vibrate the alert vibrates until handled. The next app build adds expo-audio for ringing in silent mode. Stops on Silence / View / Reassign / leave, and
 * after 45 s (the every-minute re-rings take over).
 */
const RING_ID = 'tkt-ring-active';
async function startRing(ticket?: { title?: string | null }) {
  const m = notifeeMod();
  if (!m || Platform.OS !== 'android') return;
  await ensureChannels();
  const { default: notifee, AndroidCategory, AndroidVisibility } = m;
  try {
    await notifee.displayNotification({
      id: RING_ID,
      title: 'Ticket assigned to you',
      body: ticket?.title ?? 'Ringing',
      data: { kind: 'ring' },
      android: {
        channelId: CH.ringInApp,
        smallIcon: 'notification_icon',
        color: '#1D4E56',
        category: AndroidCategory.ALARM,
        visibility: AndroidVisibility.PUBLIC,
        loopSound: true,
        ongoing: true,
        autoCancel: false,
        pressAction: { id: 'ring', launchActivity: 'default' },
      },
    });
  } catch (e) {
    console.warn('[ticket-alert] ring', e);
  }
}
async function stopRing() {
  Vibration.cancel();
  try {
    await notifeeMod()?.default.cancelNotification(RING_ID);
  } catch {
    // not ringing
  }
}

function useRinging(active: boolean, ticket?: { title?: string | null }) {
  useEffect(() => {
    if (!active) {
      void stopRing();
      return;
    }
    void startRing(ticket);
    if (getAlertSettings().vibrate) Vibration.vibrate([0, 700, 500, 700, 500], true);
    const t = setTimeout(() => void stopRing(), 45_000);
    return () => {
      clearTimeout(t);
      void stopRing();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ticket?.title]);
}

function Ripples() {
  const a = useSharedValue(0);
  useEffect(() => {
    a.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false);
  }, [a]);
  const ring = (delay: number) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useAnimatedStyle(() => {
      const v = (a.value + delay) % 1;
      return { transform: [{ scale: 0.7 + v * 0.9 }], opacity: 0.45 * (1 - v) };
    });
  const r1 = ring(0);
  const r2 = ring(0.33);
  const r3 = ring(0.66);
  return (
    <>
      {[r1, r2, r3].map((st, i) => (
        <Animated.View key={i} pointerEvents="none" style={[s.ripple, st]} />
      ))}
    </>
  );
}

/* ---------------------------------------------------------------- screen */

export default function TicketAlertScreen() {
  const insets = useSafeAreaInsets();
  const [queue, setQueue] = useState<QueuedAlert[]>(alertQueue());
  const [ringing, setRinging] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [done, setDone] = useState<{ name: string } | null>(null);

  useEffect(() => {
    setAlertScreenOpen(true);
    void activateKeepAwakeAsync('ticket-alert').catch(() => null);
    const off = onAlertQueue(setQueue);
    return () => {
      off();
      setAlertScreenOpen(false);
      deactivateKeepAwake('ticket-alert');
    };
  }, []);

  const current = queue[0];
  const preview = !!current?.preview;
  useRinging(ringing && !!current && !done, current?.ticket);

  // Queue emptied (all opened / reassigned): close.
  useEffect(() => {
    if (!current && !done) {
      const t = setTimeout(() => (router.canGoBack() ? router.back() : router.replace('/')), 50);
      return () => clearTimeout(t);
    }
  }, [current, done]);

  if (!current && !done) return <View style={{ flex: 1, backgroundColor: OC.heroFrom }} />;

  const view = () => {
    if (!current) return;
    haptics.tap();
    setRinging(false);
    if (preview) {
      dropFromQueue(current.ticket.id);
      toast.info('Preview', 'Nothing was opened or sent.');
      return;
    }
    const t = current.ticket;
    void markOpened(t.id);
    router.replace(`/property/${t.property_id}/tickets/${t.id}` as any);
  };

  const missedCount = queue.filter((a) => a.reason === 'missed').length;
  const header = missedCount > 1 ? `${missedCount} tickets were assigned while you were away` : 'Ticket assigned to you';

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
      <LinearGradient colors={['#123B42', '#1D4E56', '#2F6B73']} style={StyleSheet.absoluteFill} />
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 18, paddingBottom: insets.bottom + 18, paddingHorizontal: 20 }} bounces={false}>
        {done ? (
          <ReassignedView name={done.name} onDone={() => setDone(null)} />
        ) : current ? (
          <>
            <Text style={s.when}>
              {new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · {t12(new Date().toISOString())}
              {preview ? ' · Preview' : ''}
            </Text>
            <View style={s.bellWrap}>
              {ringing ? <Ripples /> : null}
              <View style={s.bell}>{ringing ? <Bell size={38} color={OC.heroFrom} strokeWidth={2.2} /> : <BellOff size={36} color={OC.heroFrom} />}</View>
            </View>
            <Text style={s.h1}>{header}</Text>
            <Text style={s.h2}>
              {[ringing ? 'Ringing' : 'Silenced', current.ticket.ticket_number ? String(current.ticket.ticket_number) : null, current.ticket.created_at ? `raised ${ago(current.ticket.created_at)}` : null].filter(Boolean).join(' · ')}
            </Text>

            <View style={{ marginTop: 22 }}>
              {queue.length > 1 ? (
                <View style={s.stackBehind}>
                  <Text style={s.stackText}>+{queue.length - 1} more</Text>
                </View>
              ) : null}
              <Animated.View key={current.ticket.id} entering={FadeInDown.duration(260)}>
                <TicketCard a={current} />
              </Animated.View>
            </View>

            <View style={{ flex: 1, minHeight: 24 }} />

            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Tap
                onPress={() => {
                  haptics.tap();
                  setSheet(true);
                }}
                style={[s.btn, s.btnGhost, { flex: 0.85 }]}
                accessibilityLabel="Reassign"
              >
                <UsersRound size={19} color="#fff" />
                <Text style={[s.btnText, { color: '#fff' }]}>Reassign</Text>
              </Tap>
              <Tap onPress={view} style={[s.btn, s.btnLight, { flex: 1.15 }]} accessibilityLabel="View ticket">
                <Text style={[s.btnText, { color: OC.heroFrom }]}>View ticket</Text>
                <ChevronRight size={19} color={OC.heroFrom} />
              </Tap>
            </View>
            {ringing ? (
              <Pressable onPress={() => setRinging(false)} style={s.silence} hitSlop={8} accessibilityLabel="Silence ringing">
                <BellOff size={16} color="rgba(255,255,255,0.8)" />
                <Text style={s.silenceText}>Silence ringing</Text>
              </Pressable>
            ) : (
              <Text style={[s.silenceText, { textAlign: 'center', marginTop: 16, opacity: 0.7 }]}>It rings again in a minute until you open it</Text>
            )}
          </>
        ) : null}
      </ScrollView>

      {sheet && current ? (
        <ReassignSheet
          a={current}
          onClose={() => setSheet(false)}
          onDone={(name) => {
            setSheet(false);
            setRinging(false);
            dropFromQueue(current.ticket.id);
            setDone({ name });
          }}
        />
      ) : null}
    </View>
  );
}

function TicketCard({ a }: { a: QueuedAlert }) {
  const t = a.ticket;
  const p = PRIORITY[String(t.priority || 'medium').toLowerCase()] ?? PRIORITY.medium;
  const left = minsLeft(t);
  const place = placeOf(t);
  return (
    <View style={s.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={[s.prio, { backgroundColor: p.bg }]}>
          <Text style={[s.prioText, { color: p.fg }]}>{p.label}</Text>
        </View>
        {a.reason === 'missed' ? <Text style={s.cardMeta}>Assigned {ago(t.assigned_at)}</Text> : null}
      </View>
      <Text style={s.title} numberOfLines={3}>
        {t.title || 'New ticket'}
      </Text>
      {t.creator?.full_name ? <Text style={s.cardMeta}>Raised by {t.creator.full_name}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
        <View style={s.tile}>
          <View style={s.tileHead}>
            <MapPin size={13} color={OC.textMuted} />
            <Text style={s.tileLabel}>Where</Text>
          </View>
          <Text style={s.tileValue} numberOfLines={2}>
            {place || 'Not given'}
          </Text>
        </View>
        <View style={s.tile}>
          <View style={s.tileHead}>
            <Clock3 size={13} color={OC.textMuted} />
            <Text style={s.tileLabel}>SLA</Text>
          </View>
          <Text style={[s.tileValue, left != null && left < 0 && { color: OC.errorText }]}>{left == null ? 'Not set' : left < 0 ? `${fmtDur(-left)} late` : fmtDur(left)}</Text>
          {t.sla_deadline ? <Text style={s.tileSub}>Due {t12(t.sla_deadline)}</Text> : null}
        </View>
      </View>
    </View>
  );
}

function ReassignSheet({ a, onClose, onDone }: { a: QueuedAlert; onClose: () => void; onDone: (name: string) => void }) {
  const insets = useSafeAreaInsets();
  const [people, setPeople] = useState<Assignee[] | null>(a.preview ? SAMPLE_PEOPLE : null);
  const [pick, setPick] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (a.preview) return;
    let alive = true;
    loadAssignees(a.ticket.id, a.ticket.property_id)
      .then((l) => alive && setPeople(l.filter((p) => p.id !== a.ticket.assigned_to)))
      .catch(() => alive && setPeople([]));
    return () => {
      alive = false;
    };
  }, [a]);
  const picked = useMemo(() => people?.find((p) => p.id === pick) ?? null, [people, pick]);
  const go = async () => {
    if (!picked || busy) return;
    if (a.preview) {
      toast.info('Preview', `Would reassign to ${picked.full_name}. Nothing was sent.`);
      onDone(picked.full_name);
      return;
    }
    setBusy(true);
    try {
      await reassignTicket(a.ticket.id, picked.id, note);
      showSuccess({ kind: 'reassigned', title: 'Reassigned', sub: picked.full_name });
      onDone(picked.full_name);
    } catch (e: any) {
      toast.fromError(e, "Couldn't reassign the ticket.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }} pointerEvents="box-none">
        <Animated.View entering={SlideInDown.duration(260)} style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[s.sheetTitle, { flex: 1 }]}>Reassign ticket</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <X size={22} color={OC.text} />
            </Pressable>
          </View>
          <Text style={s.sheetSub}>Pick a technician or staff member. Fewest open tickets first.</Text>
          <ScrollView style={{ maxHeight: 330, marginTop: 12 }} keyboardShouldPersistTaps="handled">
            {people == null ? (
              <ActivityIndicator color={OC.heroFrom} style={{ paddingVertical: 24 }} />
            ) : people.length === 0 ? (
              <Text style={[s.sheetSub, { textAlign: 'center', paddingVertical: 20 }]}>No one else is available at this property.</Text>
            ) : (
              people.map((p) => {
                const on = p.id === pick;
                return (
                  <Tap key={p.id} scaleTo={0.985} onPress={() => { haptics.select(); setPick(p.id); }} style={[s.person, on && s.personOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                    <View style={[s.avatar, on && { backgroundColor: OC.heroFrom }]}>
                      <Text style={[s.avatarText, on && { color: '#fff' }]}>{initials(p.full_name)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.personName} numberOfLines={1}>{p.full_name}</Text>
                      <Text style={s.personMeta} numberOfLines={1}>{String(p.role || 'staff').replace(/_/g, ' ').toUpperCase()}</Text>
                    </View>
                    {p.open_count != null ? <Text style={s.openCount}>{p.open_count} open</Text> : null}
                    <View style={[s.radio, on && s.radioOn]}>{on ? <View style={s.radioDot} /> : null}</View>
                  </Tap>
                );
              })
            )}
          </ScrollView>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder={picked ? `Note for ${picked.full_name.split(' ')[0]} (optional)` : 'Note (optional)'}
            placeholderTextColor={OC.textSoft}
            style={s.note}
            multiline
          />
          <Tap onPress={go} disabled={!picked || busy} style={[s.reassignBtn, (!picked || busy) && { opacity: 0.5 }]} accessibilityLabel={picked ? `Reassign to ${picked.full_name}` : 'Pick someone'}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.reassignText}>{picked ? `Reassign to ${picked.full_name}` : 'Pick someone'}</Text>}
          </Tap>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

function ReassignedView({ name, onDone }: { name: string; onDone: () => void }) {
  const left = alertQueue().length;
  return (
    <Animated.View entering={FadeIn.duration(220)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
      <View style={[s.bell, { backgroundColor: '#D1FAE5' }]}>
        <Check size={40} color="#047857" strokeWidth={2.6} />
      </View>
      <Text style={s.h1}>Reassigned to {name}</Text>
      <Text style={[s.h2, { textAlign: 'center' }]}>{name.split(' ')[0]} is being alerted now. You will not get more rings for this ticket.</Text>
      <Tap onPress={() => (left ? onDone() : router.canGoBack() ? router.back() : router.replace('/'))} style={[s.btn, s.btnLight, { alignSelf: 'stretch', marginTop: 18 }]}>
        <Text style={[s.btnText, { color: OC.heroFrom }]}>{left ? `Next ticket (${left})` : 'Done'}</Text>
      </Tap>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  when: { textAlign: 'center', fontFamily: OF.body, fontWeight: '600', fontSize: 14, color: 'rgba(255,255,255,0.72)' },
  bellWrap: { alignSelf: 'center', width: 200, height: 200, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  ripple: { position: 'absolute', width: 200, height: 200, borderRadius: 100, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)' },
  bell: { width: 92, height: 92, borderRadius: 28, backgroundColor: '#CFE0E3', alignItems: 'center', justifyContent: 'center' },
  h1: { fontFamily: OF.display, fontSize: 25, color: '#fff', textAlign: 'center', marginTop: 8 },
  h2: { fontFamily: OF.body, fontWeight: '600', fontSize: 14.5, color: 'rgba(255,255,255,0.72)', textAlign: 'center', marginTop: 6 },
  stackBehind: { position: 'absolute', left: 14, right: 14, top: -12, height: 60, borderRadius: OR.xl, backgroundColor: 'rgba(255,255,255,0.45)', alignItems: 'flex-end', paddingRight: 16, paddingTop: 4 },
  stackText: { fontFamily: OF.display, fontSize: 12, color: OC.heroFrom },
  card: { backgroundColor: '#fff', borderRadius: OR.xl, padding: 18 },
  prio: { paddingHorizontal: 12, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  prioText: { fontFamily: OF.display, fontSize: 12, letterSpacing: 0.6 },
  title: { fontFamily: OF.display, fontSize: 21, lineHeight: 27, color: OC.text, marginTop: 12 },
  cardMeta: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.textMuted, marginTop: 4 },
  tile: { flex: 1, backgroundColor: '#F3F6F7', borderRadius: OR.md, padding: 12 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  tileLabel: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.textMuted },
  tileValue: { fontFamily: OF.display, fontSize: 15.5, color: OC.text, marginTop: 4 },
  tileSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.textMuted, marginTop: 2 },
  btn: { height: 58, borderRadius: OR.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnGhost: { backgroundColor: 'rgba(255,255,255,0.16)' },
  btnLight: { backgroundColor: '#fff' },
  btnText: { fontFamily: OF.display, fontSize: 16 },
  silence: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 16, paddingVertical: 6 },
  silenceText: { fontFamily: OF.body, fontWeight: '700', fontSize: 14, color: 'rgba(255,255,255,0.85)' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(8,30,34,0.55)' },
  sheet: { backgroundColor: '#F5F8F8', borderTopLeftRadius: OR.xl, borderTopRightRadius: OR.xl, paddingHorizontal: 18, paddingTop: 20 },
  sheetTitle: { fontFamily: OF.display, fontSize: 20, color: OC.text },
  sheetSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 13, color: OC.textMuted, marginTop: 4 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: OR.lg, padding: 12, marginBottom: 8, borderWidth: 2, borderColor: 'transparent' },
  personOn: { borderColor: OC.heroFrom },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#E6EEF0', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: OF.display, fontSize: 15, color: OC.heroFrom },
  personName: { fontFamily: OF.display, fontSize: 15.5, color: OC.text },
  personMeta: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textMuted, marginTop: 2, letterSpacing: 0.3 },
  openCount: { fontFamily: OF.display, fontSize: 13, color: OC.textMuted },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: OC.heroFrom, backgroundColor: OC.heroFrom },
  radioDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#fff' },
  note: { minHeight: 52, borderRadius: OR.lg, backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 12, fontFamily: OF.body, fontSize: 14.5, color: OC.text, marginTop: 4, textAlignVertical: 'top' },
  reassignBtn: { height: 56, borderRadius: OR.xl, backgroundColor: OC.heroFrom, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  reassignText: { fontFamily: OF.display, fontSize: 16, color: '#fff' },
});
