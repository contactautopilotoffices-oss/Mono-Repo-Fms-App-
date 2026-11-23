/**
 * MST home — Figma 04_01 (owner 2026-11-23: "MST screens are not good, check as per role").
 * Look from Figma; data and actions only from what the server already supports (audit 2026-11-23):
 *  - GET /api/dashboard/mst-home (shift, my counts, assigned to me, readings logged today)
 *  - duty: POST /api/users/shift-status (same as before); break: the existing live-alert "On break"
 *  - raise ticket: TicketCreateModal (web flow: describe it, AI picks the category)
 * Not built yet (no backing data; owner decisions listed in the hand-over): SOS, reading schedule
 * ("due at 2:00 PM"), roster tab, My project work, check-in selfie / location.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, RefreshControl, Image } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bell, Plus, Clock, Coffee, LogIn, Ticket, ScanLine, Zap, Gauge, Droplet, ListChecks, Package, Tag, ChevronRight, CircleCheck,
} from 'lucide-react-native';
import { OC, OF, shadowCard } from '@/components/ops/theme';
import { Badge, OCard, SkeletonBar } from '@/components/ops/primitives';
import Tap from '@/components/ui/Tap';
import { useAuth } from '@/hooks/useAuth';
import { useServerQuery } from '@/hooks/useServerQuery';
import { serverApi } from '@/lib/serverApi';
import { toast } from '@/lib/toast';
import { haptics } from '@/lib/haptics';
import { getUnreadCount } from '@/services/notificationService';
import { TicketCreateModal } from '@/components/tickets/TicketCreateModal';
import NotificationModal from '@/components/notifications/NotificationModal';
import { useAlertSettings } from '@/lib/liveTickets/settings';
import { syncLiveTickets } from '@/lib/liveTickets/sync';
import { markHomeReady } from '@/lib/startup';
import { OPS_NAV_HEIGHT } from '@/components/ops/OpsBottomNav';

type Reading = { id: string; name: string; logged: boolean };
type Assigned = { id: string; title: string; priority: string; status: string; number: string | null; floor: string | number | null; slaDeadline: string | null; overdue: boolean; reopened: boolean };
type MstHomeData = {
  me: { name: string | null; photo: string | null; skills: string[] };
  shift: { onDuty: boolean; since: string | null; rostered: { name: string | null; start: string | null; end: string | null; working: boolean } | null };
  counts: { overdue: number; open: number; closedToday: number; avgHoursToday: number | null };
  assigned: Assigned[];
  readings: { electricity: Reading[]; diesel: Reading[]; water: Reading[] };
};

export const mstHomeKey = (propertyId: string) => ['mst-home', propertyId] as const;

const SKILL_LABEL: Record<string, string> = { technical: 'Technical', plumbing: 'Plumbing', vendor: 'Vendor', soft_services: 'Soft services' };

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Good morning,' : h < 17 ? 'Good afternoon,' : 'Good evening,';
}
const clock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase() : null;
/** "18:00:00" (roster time) → "6:00 PM". */
function rosterTime(t: string | null) {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  if (!Number.isFinite(h)) return null;
  const d = new Date();
  d.setHours(h, m || 0, 0, 0);
  return clock(d.toISOString());
}
/** SLA: "38m", "1h 42m", "5h" left, or "25m late". */
function slaText(deadline: string | null, now = Date.now()) {
  if (!deadline) return null;
  const mins = Math.round((new Date(deadline).getTime() - now) / 60000);
  const abs = Math.abs(mins);
  const txt = abs < 60 ? `${abs}m` : abs < 600 ? `${Math.floor(abs / 60)}h ${abs % 60 ? `${abs % 60}m` : ''}`.trim() : `${Math.round(abs / 60)}h`;
  return mins >= 0 ? { text: txt, late: false } : { text: `${txt} late`, late: true };
}

export default function MstHome({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { user, membership } = useAuth();
  const orgId = membership?.org_id ?? '';
  const [alerts, setAlerts] = useAlertSettings();
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const q = useServerQuery<MstHomeData>(
    mstHomeKey(propertyId) as any,
    async () => {
      const res = await serverApi.get<MstHomeData>('/api/dashboard/mst-home', { propertyId });
      if (res.error) throw new Error(res.error.message);
      return res.data as MstHomeData;
    },
    { enabled: !!propertyId, staleTime: 60_000 },
  );
  const d = q.data;
  useEffect(() => {
    if (d || q.error) markHomeReady();
  }, [d, q.error]);

  const { data: unread = 0, refetch: refetchUnread } = useServerQuery<number>(
    ['mst-unread', user?.id ?? ''] as any,
    async () => (await getUnreadCount(user!.id)).count ?? 0,
    { enabled: !!user?.id, staleTime: 60_000 },
  );

  const go = (path: string) => router.push(path as any);
  const pid = propertyId;
  const onBreak = !!alerts.paused;
  const onDuty = !!d?.shift.onDuty;

  const setDuty = useCallback(
    async (next: boolean) => {
      if (busy) return;
      setBusy(true);
      haptics.select();
      qc.setQueryData(mstHomeKey(pid), (old: MstHomeData | undefined) => (old ? { ...old, shift: { ...old.shift, onDuty: next, since: next ? new Date().toISOString() : null } } : old));
      try {
        const res = await serverApi.post(`/api/users/shift-status?propertyId=${pid}`, { is_checked_in: next });
        if ((res as any)?.error) throw new Error((res as any).error.message);
        if (!next && onBreak) setAlerts({ paused: false, pausedAt: null });
        toast.success(next ? 'You are on duty' : 'You are off duty', next ? 'New tickets can be assigned to you.' : 'You will not get new tickets.');
      } catch (e) {
        toast.fromError(e, 'Could not change your duty status.');
      } finally {
        setBusy(false);
        qc.invalidateQueries({ queryKey: mstHomeKey(pid) });
      }
    },
    [busy, pid, qc, onBreak, setAlerts],
  );

  const setBreak = (next: boolean) => {
    haptics.select();
    setAlerts({ paused: next, pausedAt: next ? new Date().toISOString() : null });
    setTimeout(() => void syncLiveTickets(user?.id, [pid], true), 50);
  };

  const skill = d?.me.skills?.[0];
  const name = d?.me.name || user?.full_name || 'there';
  const initials = name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  const rostered = d?.shift.rostered;
  const shiftLine = rostered?.name
    ? `${rostered.name}${rosterTime(rostered.end) ? ` · ends ${rosterTime(rostered.end)}` : ''}`
    : null;

  const readings = useMemo(() => {
    const r = d?.readings;
    if (!r) return null;
    const all = [
      ...r.electricity.map((x) => ({ ...x, kind: 'electricity' as const })),
      ...r.diesel.map((x) => ({ ...x, kind: 'diesel' as const })),
      ...r.water.map((x) => ({ ...x, kind: 'water' as const })),
    ];
    if (!all.length) return null;
    const next = all.find((x) => !x.logged);
    return { all, logged: all.filter((x) => x.logged).length, next };
  }, [d?.readings]);

  const refresh = () => {
    q.refetch();
    refetchUnread();
  };

  return (
    <View style={{ flex: 1, backgroundColor: OC.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: OPS_NAV_HEIGHT + Math.max(insets.bottom, 10) + 28 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isLoading} onRefresh={refresh} tintColor={OC.primaryDark} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={s.header}>
          <View style={s.avatarWrap}>
            {d?.me.photo ? <Image source={{ uri: d.me.photo }} style={s.avatar} /> : <View style={[s.avatar, s.avatarEmpty]}><Text style={s.avatarText}>{initials}</Text></View>}
            <View style={[s.dot, { backgroundColor: onDuty ? (onBreak ? '#3B82F6' : '#10B981') : '#9CA3AF' }]} />
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={s.hello}>{greeting()}</Text>
            <Text style={s.name} numberOfLines={1}>{name}</Text>
            <View style={s.roleChip}>
              <Text style={s.roleText}>MST{skill ? ` · ${SKILL_LABEL[skill] ?? skill}` : ''}</Text>
            </View>
          </View>
          <Tap onPress={() => setNotifOpen(true)} style={s.round} accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
            <Bell size={20} color={OC.text} />
            {unread > 0 ? <View style={s.bellDot} /> : null}
          </Tap>
          <Tap onPress={() => setCreateOpen(true)} style={[s.round, { backgroundColor: OC.navy, marginLeft: 10 }]} accessibilityLabel="Raise a ticket">
            <Plus size={22} color="#fff" />
          </Tap>
        </View>

        {/* Shift card */}
        <View style={{ paddingHorizontal: 20, marginTop: 16 }}>
          {!d ? (
            <View style={[s.shift, { backgroundColor: '#DCE5E8' }]}><SkeletonBar width="50%" /><SkeletonBar width="80%" height={22} style={{ marginTop: 10 }} /></View>
          ) : onDuty && onBreak ? (
            <LinearGradient colors={['#3B82F6', '#2563EB']} style={s.shift}>
              <View style={s.shiftTop}>
                <View style={{ flex: 1 }}>
                  <Text style={s.shiftLabel}>On break</Text>
                  <Text style={s.shiftTitle}>Since {clock(alerts.pausedAt) ?? 'now'}</Text>
                  <Text style={s.shiftSub}>New tickets wait as quiet notifications.</Text>
                </View>
                <View style={s.shiftIcon}><Coffee size={22} color="#fff" /></View>
              </View>
              <Tap onPress={() => setBreak(false)} style={[s.shiftBtn, s.shiftBtnLight]} accessibilityRole="button">
                <Text style={[s.shiftBtnText, { color: '#1D4ED8' }]}>End break</Text>
              </Tap>
            </LinearGradient>
          ) : onDuty ? (
            <LinearGradient colors={['#7D9CA3', '#5E7F86']} style={s.shift}>
              <View style={s.shiftTop}>
                <View style={{ flex: 1 }}>
                  <Text style={s.shiftLabel}>Shift status</Text>
                  <Text style={s.shiftTitle}>On duty{d.shift.since ? ` since ${clock(d.shift.since)}` : ''}</Text>
                  {shiftLine ? <Text style={s.shiftSub}>{shiftLine}</Text> : null}
                </View>
                <View style={s.shiftIcon}><Clock size={22} color="#fff" /></View>
              </View>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Tap onPress={() => setBreak(true)} style={[s.shiftBtn, s.shiftBtnLight, { flex: 1 }]} accessibilityRole="button">
                  <Text style={[s.shiftBtnText, { color: OC.text }]}>Take a break</Text>
                </Tap>
                <Tap onPress={() => setDuty(false)} disabled={busy} style={[s.shiftBtn, s.shiftBtnDark, { flex: 1 }]} accessibilityRole="button">
                  <Text style={s.shiftBtnText}>{busy ? 'Saving…' : 'Check out'}</Text>
                </Tap>
              </View>
            </LinearGradient>
          ) : (
            <View style={[s.shift, { backgroundColor: '#FFFFFF' }, shadowCard]}>
              <View style={s.shiftTop}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.shiftLabel, { color: OC.textMuted }]}>Shift status</Text>
                  <Text style={[s.shiftTitle, { color: OC.text }]}>You are off duty</Text>
                  <Text style={[s.shiftSub, { color: OC.textMuted }]}>
                    {rostered?.name
                      ? `${rostered.name}${rosterTime(rostered.start) ? ` · ${rosterTime(rostered.start)} to ${rosterTime(rostered.end) ?? '—'}` : ''}`
                      : 'Check in to get new tickets.'}
                  </Text>
                </View>
                <View style={[s.shiftIcon, { backgroundColor: '#EEF2F4' }]}><LogIn size={22} color={OC.navy} /></View>
              </View>
              <Tap onPress={() => setDuty(true)} disabled={busy} style={[s.shiftBtn, { backgroundColor: OC.navy }]} accessibilityRole="button">
                <Text style={s.shiftBtnText}>{busy ? 'Saving…' : 'Check in'}</Text>
              </Tap>
            </View>
          )}
        </View>

        {/* Counts */}
        <View style={s.counts}>
          <Count label="Overdue" value={d?.counts.overdue} color="#DC2626" onPress={() => go(`/property/${pid}/tickets?filter=sla`)} />
          <Count label="Open" value={d?.counts.open} color="#D97706" onPress={() => go(`/property/${pid}/tickets?filter=mine`)} />
          <Count label="Closed today" value={d?.counts.closedToday} color="#059669" onPress={() => go(`/property/${pid}/tickets?filter=closed`)} />
        </View>

        {/* Readings logged today */}
        {readings ? (
          <OCard style={s.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={[s.tileIcon, { backgroundColor: '#FEF6E4', marginRight: 12 }]}><Zap size={20} color="#F59E0B" /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>Readings today</Text>
                <Text style={s.cardSub}>{readings.logged} of {readings.all.length} logged</Text>
              </View>
              {readings.next ? (
                <Tap
                  onPress={() => go(`/property/${pid}/${readings.next!.kind === 'electricity' ? 'electricity' : readings.next!.kind === 'diesel' ? 'diesel' : 'water'}`)}
                  style={s.logNow}
                  accessibilityRole="button"
                >
                  <Text style={s.logNowText}>Log now</Text>
                </Tap>
              ) : (
                <CircleCheck size={22} color="#10B981" />
              )}
            </View>
            <View style={s.chips}>
              {readings.all.slice(0, 8).map((r) => (
                <View key={`${r.kind}-${r.id}`} style={[s.chip, r.logged ? s.chipDone : s.chipDue]}>
                  <Text style={[s.chipText, { color: r.logged ? '#047857' : '#B45309' }]} numberOfLines={1}>
                    {r.logged ? '✓ ' : ''}{r.kind === 'electricity' && !/meter/i.test(r.name) ? `Meter ${r.name}` : r.name}
                  </Text>
                </View>
              ))}
            </View>
          </OCard>
        ) : null}

        {/* Quick actions */}
        <Text style={s.section}>Quick actions</Text>
        <View style={s.grid}>
          <Action label="Raise ticket" Icon={Ticket} tint="#EEF2F4" fg={OC.navy} onPress={() => setCreateOpen(true)} />
          <Action label="Scan QR" Icon={ScanLine} tint="#E7F8F1" fg="#10B981" onPress={() => go(`/property/${pid}/checklist/scan`)} />
          <Action label="Meter reading" Icon={Zap} tint="#FEF6E4" fg="#F59E0B" onPress={() => go(`/property/${pid}/electricity`)} />
          <Action label="DG log" Icon={Gauge} tint="#EEF2F4" fg="#5A737A" onPress={() => go(`/property/${pid}/diesel`)} />
          <Action label="Water log" Icon={Droplet} tint="#EAF1FE" fg="#3B82F6" onPress={() => go(`/property/${pid}/water`)} />
          <Action label="Checklist" Icon={ListChecks} tint="#E7F8F1" fg="#10B981" onPress={() => go(`/property/${pid}/checklist`)} />
          <Action label="Stock" Icon={Package} tint="#F1ECFE" fg="#7C3AED" onPress={() => go(`/property/${pid}/stock`)} />
          <Action label="Assets" Icon={Tag} tint="#FFF1E7" fg="#EA580C" onPress={() => go(`/property/${pid}/assets`)} />
        </View>

        {/* Assigned to me */}
        <OCard style={[s.card, { paddingHorizontal: 0, paddingBottom: 6 }]}>
          <View style={[s.rowHead, { paddingHorizontal: 18 }]}>
            <Text style={s.cardTitle}>Assigned to me</Text>
            {d && d.counts.open > 0 ? (
              <Tap onPress={() => go(`/property/${pid}/tickets?filter=mine`)} hitSlop={8}>
                <Text style={s.viewAll}>View all {d.counts.open}</Text>
              </Tap>
            ) : null}
          </View>
          {!d ? (
            <View style={{ paddingHorizontal: 18, gap: 12, paddingVertical: 8 }}><SkeletonBar /><SkeletonBar width="70%" /></View>
          ) : d.assigned.length === 0 ? (
            <View style={s.empty}>
              <CircleCheck size={20} color="#10B981" />
              <Text style={s.emptyText}>Nothing assigned to you right now</Text>
            </View>
          ) : (
            d.assigned.map((t, i) => {
              const sla = slaText(t.slaDeadline);
              return (
                <Tap key={t.id} onPress={() => go(`/property/${pid}/tickets/${t.id}`)} style={[s.tRow, i > 0 && s.tRowLine, t.reopened && { backgroundColor: '#FEF2F2' }]}>
                  <Badge label={t.reopened ? 'Reopened' : t.priority === 'urgent' ? 'critical' : t.priority} kind={t.reopened ? 'critical' : t.priority} />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={s.tTitle} numberOfLines={1}>{t.title}</Text>
                    {t.number || t.floor != null ? (
                      <Text style={s.tSub} numberOfLines={1}>{[t.number, t.floor != null && t.floor !== '' ? `Floor ${t.floor}` : null].filter(Boolean).join(' · ')}</Text>
                    ) : null}
                  </View>
                  <Text style={[s.tRight, { color: t.reopened || sla?.late ? '#DC2626' : t.priority === 'high' ? '#D97706' : OC.textMuted }]}>
                    {t.reopened ? 'Redo' : sla?.text ?? ''}
                  </Text>
                  <ChevronRight size={16} color={OC.textSoft} style={{ marginLeft: 4 }} />
                </Tap>
              );
            })
          )}
        </OCard>
      </ScrollView>

      <TicketCreateModal
        isOpen={createOpen}
        onClose={() => {
          setCreateOpen(false);
          qc.invalidateQueries({ queryKey: mstHomeKey(pid) });
        }}
        propertyId={pid}
        organizationId={orgId}
        role="staff"
      />
      <NotificationModal
        visible={notifOpen}
        onClose={() => {
          setNotifOpen(false);
          refetchUnread();
        }}
        propertyId={pid}
      />
    </View>
  );
}

function Count({ label, value, color, onPress }: { label: string; value?: number; color: string; onPress: () => void }) {
  return (
    <OCard onPress={onPress} style={s.count}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={s.countLabel} numberOfLines={1}>{label}</Text>
        <ChevronRight size={15} color={OC.textSoft} />
      </View>
      <Text style={[s.countValue, { color }]}>{value ?? '–'}</Text>
    </OCard>
  );
}

function Action({ label, Icon, tint, fg, onPress }: { label: string; Icon: any; tint: string; fg: string; onPress: () => void }) {
  return (
    <OCard onPress={onPress} style={s.action}>
      <View style={[s.tileIcon, { backgroundColor: tint }]}>
        <Icon size={21} color={fg} />
      </View>
      <Text style={s.actionText} numberOfLines={2}>{label}</Text>
    </OCard>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20 },
  avatarWrap: { width: 58, height: 58 },
  avatar: { width: 58, height: 58, borderRadius: 29, borderWidth: 3, borderColor: '#FFFFFF' },
  avatarEmpty: { backgroundColor: '#7D9CA3', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: OF.display, fontSize: 18, color: '#FFFFFF' },
  dot: { position: 'absolute', right: 1, bottom: 2, width: 14, height: 14, borderRadius: 7, borderWidth: 2.5, borderColor: '#FFFFFF' },
  hello: { fontFamily: 'Urbanist-Regular', fontSize: 14, color: OC.textMuted },
  name: { fontFamily: OF.display, fontSize: 22, color: OC.text, marginTop: -2 },
  roleChip: { alignSelf: 'flex-start', backgroundColor: '#E8EEF0', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, marginTop: 4 },
  roleText: { fontFamily: OF.body, fontSize: 12, color: '#3F5A60' },
  round: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', ...shadowCard },
  bellDot: { position: 'absolute', top: 11, right: 13, width: 8, height: 8, borderRadius: 4, backgroundColor: '#EF4444', borderWidth: 1.5, borderColor: '#FFFFFF' },
  shift: { borderRadius: 26, padding: 18, gap: 16 },
  shiftTop: { flexDirection: 'row', alignItems: 'flex-start' },
  shiftLabel: { fontFamily: OF.body, fontSize: 13, color: 'rgba(255,255,255,0.85)' },
  shiftTitle: { fontFamily: OF.display, fontSize: 22, color: '#FFFFFF', marginTop: 2 },
  shiftSub: { fontFamily: 'Urbanist-Medium', fontSize: 13, color: 'rgba(255,255,255,0.85)', marginTop: 2 },
  shiftIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  shiftBtn: { height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  shiftBtnLight: { backgroundColor: '#FFFFFF' },
  shiftBtnDark: { backgroundColor: 'rgba(29,78,86,0.55)' },
  shiftBtnText: { fontFamily: 'Urbanist-Bold', fontSize: 15, color: '#FFFFFF' },
  counts: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginTop: 14 },
  count: { flex: 1, paddingVertical: 12, paddingHorizontal: 12 },
  countLabel: { fontFamily: OF.body, fontSize: 13, color: OC.textMuted, flex: 1 },
  countValue: { fontFamily: OF.display, fontSize: 26, marginTop: 2 },
  card: { marginHorizontal: 20, marginTop: 14, padding: 18 },
  cardTitle: { fontFamily: OF.display, fontSize: 16, color: OC.text },
  cardSub: { fontFamily: 'Urbanist-Medium', fontSize: 13, color: OC.textMuted, marginTop: 1 },
  logNow: { backgroundColor: OC.text, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 },
  logNowText: { fontFamily: 'Urbanist-Bold', fontSize: 14, color: '#FFFFFF' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  chip: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, maxWidth: '100%' },
  chipDone: { backgroundColor: '#E7F8F1' },
  chipDue: { backgroundColor: '#FEF6E4' },
  chipText: { fontFamily: 'Urbanist-SemiBold', fontSize: 13 },
  section: { fontFamily: OF.display, fontSize: 18, color: OC.text, marginTop: 22, marginBottom: 10, paddingHorizontal: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 15 },
  action: { width: '22%', marginHorizontal: '1.5%', marginBottom: 10, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 4 },
  tileIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: 'Urbanist-Medium', fontSize: 12.5, color: OC.text, textAlign: 'center', marginTop: 8, minHeight: 32 },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  viewAll: { fontFamily: 'Urbanist-SemiBold', fontSize: 13, color: OC.textMuted },
  tRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 13 },
  tRowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E5E7EB' },
  tTitle: { fontFamily: 'Urbanist-SemiBold', fontSize: 15, color: OC.text },
  tSub: { fontFamily: 'Urbanist-Regular', fontSize: 12, color: OC.textMuted, marginTop: 1 },
  tRight: { fontFamily: 'Urbanist-Bold', fontSize: 13, marginLeft: 8 },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 14 },
  emptyText: { fontFamily: 'Urbanist-Medium', fontSize: 14, color: OC.textMuted },
});
