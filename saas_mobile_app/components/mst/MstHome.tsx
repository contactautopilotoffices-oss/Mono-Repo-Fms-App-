/**
 * MST home — Figma 04_01 information, mobile-app layout (owner 2026-11-23: "MST screen looks like a web
 * app, not a mobile app"). Instead of a stack of bordered boxes:
 *  - a teal header that carries the greeting and the shift (big live timer, roster line, progress,
 *    "Swipe to check in / out" — a deliberate gesture, as attendance apps do)
 *  - one floating stats strip over the header edge (Overdue · Open · Closed today)
 *  - round icon actions without boxes (wallet-app style)
 *  - plain list rows with a coloured priority bar
 * Data / actions only from what the server supports (audit 2026-11-23):
 *  - GET /api/dashboard/mst-home; duty: POST /api/users/shift-status; break: the live-alert "On break"
 *  - raise ticket: TicketCreateModal (web flow: describe it, AI picks the category)
 * Not built yet (owner decisions pending): SOS, reading schedule, roster tab, project work, check-in selfie.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, RefreshControl, Image, AppState } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, Plus, Coffee, Ticket, ScanLine, Zap, Gauge, Droplet, ListChecks, Package, Tag, ChevronRight, CircleCheck } from 'lucide-react-native';
import { OC, OF } from '@/components/ops/theme';
import { SkeletonBar } from '@/components/ops/primitives';
import Tap from '@/components/ui/Tap';
import SwipeToConfirm from '@/components/ui/SwipeToConfirm';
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
  shift: { onDuty: boolean; since: string | null; rostered: { name: string | null; start: string | null; end: string | null; working: boolean; date?: string } | null };
  counts: { overdue: number; open: number; closedToday: number; avgHoursToday: number | null };
  assigned: Assigned[];
  readings: { electricity: Reading[]; diesel: Reading[]; water: Reading[] };
};

export const mstHomeKey = (propertyId: string) => ['mst-home', propertyId] as const;

const SKILL_LABEL: Record<string, string> = { technical: 'Technical', plumbing: 'Plumbing', vendor: 'Vendor', soft_services: 'Soft services' };
const HERO = ['#1D4E56', '#2C6670'] as const;
const PRIORITY_BAR: Record<string, string> = { critical: '#DC2626', urgent: '#DC2626', high: '#F59E0B', medium: '#3B82F6', low: '#94A3B8' };

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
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
  return mins >= 0 ? { text: `${txt} left`, late: false } : { text: `${txt} late`, late: true };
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

  // White status-bar icons on the teal header, only while this screen is in front.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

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

  const readingLabel = (r: { kind: string; name: string }) => (r.kind === 'electricity' && !/meter/i.test(r.name) ? `Meter ${r.name}` : r.name);
  const readingPath = (kind: string) => `/property/${pid}/${kind === 'electricity' ? 'electricity' : kind === 'diesel' ? 'diesel' : 'water'}`;

  return (
    <View style={{ flex: 1, backgroundColor: OC.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: OPS_NAV_HEIGHT + Math.max(insets.bottom, 10) + 28 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isLoading} onRefresh={refresh} tintColor="#FFFFFF" colors={[OC.navy]} progressViewOffset={insets.top} />}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Teal header: greeting + shift ───────────────────────────────── */}
        <LinearGradient colors={HERO} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.hero, { paddingTop: insets.top + 10 }]}>
          <View style={s.heroRing} pointerEvents="none" />
          <View style={s.header}>
            <View>
              {d?.me.photo ? (
                <Image source={{ uri: d.me.photo }} style={s.avatar} />
              ) : (
                <View style={[s.avatar, s.avatarEmpty]}>
                  <Text style={s.avatarText}>{initials}</Text>
                </View>
              )}
              <View style={[s.dot, { backgroundColor: onDuty ? (onBreak ? '#60A5FA' : '#34D399') : '#9CA3AF' }]} />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={s.hello}>{greeting()}</Text>
              <Text style={s.name} numberOfLines={1}>{name}</Text>
            </View>
            <Tap onPress={() => setNotifOpen(true)} style={s.iconBtn} accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
              <Bell size={20} color="#FFFFFF" />
              {unread > 0 ? <View style={s.bellDot} /> : null}
            </Tap>
            <Tap onPress={() => setCreateOpen(true)} style={[s.iconBtn, s.plusBtn]} accessibilityLabel="Raise a ticket">
              <Plus size={22} color={OC.navy} />
            </Tap>
          </View>
          <View style={s.roleChip}>
            <Text style={s.roleText}>MST{skill ? ` · ${SKILL_LABEL[skill] ?? skill}` : ''}</Text>
          </View>

          {!d ? (
            <View style={{ marginTop: 18, gap: 10 }}>
              <SkeletonBar width="40%" style={{ backgroundColor: 'rgba(255,255,255,0.2)' }} />
              <SkeletonBar width="65%" height={34} style={{ backgroundColor: 'rgba(255,255,255,0.2)' }} />
            </View>
          ) : (
            <ShiftHero
              shift={d.shift}
              onBreak={onDuty && onBreak}
              breakSince={alerts.pausedAt ?? null}
              busy={busy}
              onCheckIn={() => setDuty(true)}
              onCheckOut={() => setDuty(false)}
              onBreakStart={() => setBreak(true)}
              onBreakEnd={() => setBreak(false)}
            />
          )}
        </LinearGradient>

        {/* ── Floating stats strip ────────────────────────────────────────── */}
        <View style={s.stats}>
          <Stat label="Overdue" value={d?.counts.overdue} color="#DC2626" onPress={() => go(`/property/${pid}/tickets?filter=sla`)} />
          <View style={s.statLine} />
          <Stat label="Open" value={d?.counts.open} color="#D97706" onPress={() => go(`/property/${pid}/tickets?filter=mine`)} />
          <View style={s.statLine} />
          <Stat label="Closed today" value={d?.counts.closedToday} color="#059669" onPress={() => go(`/property/${pid}/tickets?filter=closed`)} />
        </View>

        {/* ── Quick actions: round icons, no boxes ────────────────────────── */}
        <View style={s.actions}>
          <Action label="Raise ticket" Icon={Ticket} tint="#E6EEF0" fg={OC.navy} onPress={() => setCreateOpen(true)} />
          <Action label="Scan QR" Icon={ScanLine} tint="#DDF5EA" fg="#059669" onPress={() => go(`/property/${pid}/checklist/scan`)} />
          <Action label="Meter" Icon={Zap} tint="#FEF0D2" fg="#D97706" onPress={() => go(`/property/${pid}/electricity`)} />
          <Action label="DG log" Icon={Gauge} tint="#E6EEF0" fg="#3F5A60" onPress={() => go(`/property/${pid}/diesel`)} />
          <Action label="Water log" Icon={Droplet} tint="#DFEBFE" fg="#2563EB" onPress={() => go(`/property/${pid}/water`)} />
          <Action label="Checklist" Icon={ListChecks} tint="#DDF5EA" fg="#059669" onPress={() => go(`/property/${pid}/checklist`)} />
          <Action label="Stock" Icon={Package} tint="#ECE5FD" fg="#7C3AED" onPress={() => go(`/property/${pid}/stock`)} />
          <Action label="Assets" Icon={Tag} tint="#FFE8D9" fg="#EA580C" onPress={() => go(`/property/${pid}/assets`)} />
        </View>

        {/* ── Readings today: one line + scrollable chips ─────────────────── */}
        {readings ? (
          <View style={s.section}>
            <View style={s.sectionHead}>
              <Text style={s.sectionTitle}>Readings today</Text>
              <Text style={s.sectionMeta}>{readings.logged}/{readings.all.length} logged</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
              {readings.all.map((r) => (
                <Tap key={`${r.kind}-${r.id}`} onPress={() => go(readingPath(r.kind))} style={[s.chip, r.logged ? s.chipDone : s.chipDue]} accessibilityLabel={`${readingLabel(r)}, ${r.logged ? 'logged' : 'not logged yet'}`}>
                  {r.logged ? <CircleCheck size={14} color="#059669" /> : <Zap size={14} color="#D97706" />}
                  <Text style={[s.chipText, { color: r.logged ? '#047857' : '#92400E' }]} numberOfLines={1}>{readingLabel(r)}</Text>
                </Tap>
              ))}
            </ScrollView>
            {readings.next ? (
              <Tap onPress={() => go(readingPath(readings.next!.kind))} style={s.logBar} accessibilityRole="button">
                <Text style={s.logBarText}>Log {readingLabel(readings.next)} now</Text>
                <ChevronRight size={18} color="#FFFFFF" />
              </Tap>
            ) : null}
          </View>
        ) : null}

        {/* ── Assigned to me: plain rows with a priority bar ─────────────── */}
        <View style={s.section}>
          <View style={s.sectionHead}>
            <Text style={s.sectionTitle}>Assigned to me</Text>
            {d && d.counts.open > 0 ? (
              <Tap onPress={() => go(`/property/${pid}/tickets?filter=mine`)} hitSlop={8}>
                <Text style={s.link}>See all {d.counts.open}</Text>
              </Tap>
            ) : null}
          </View>
          <View style={s.list}>
            {!d ? (
              <View style={{ padding: 16, gap: 12 }}>
                <SkeletonBar />
                <SkeletonBar width="70%" />
              </View>
            ) : d.assigned.length === 0 ? (
              <View style={s.empty}>
                <View style={s.emptyIcon}>
                  <CircleCheck size={22} color="#059669" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.emptyTitle}>All clear</Text>
                  <Text style={s.emptySub}>Nothing is assigned to you right now.</Text>
                </View>
              </View>
            ) : (
              d.assigned.map((t, i) => {
                const sla = slaText(t.slaDeadline);
                const bar = t.reopened ? '#DC2626' : PRIORITY_BAR[t.priority] ?? '#94A3B8';
                const right = t.reopened ? 'Redo' : sla?.text ?? '';
                return (
                  <Tap key={t.id} onPress={() => go(`/property/${pid}/tickets/${t.id}`)} style={[s.row, i > 0 && s.rowLine]} accessibilityLabel={`${t.title}, ${t.reopened ? 'reopened' : t.priority}${right ? `, ${right}` : ''}`}>
                    <View style={[s.rowBar, { backgroundColor: bar }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle} numberOfLines={1}>{t.title}</Text>
                      <Text style={s.rowSub} numberOfLines={1}>
                        {[t.reopened ? 'Reopened' : t.priority === 'urgent' ? 'Critical' : t.priority.charAt(0).toUpperCase() + t.priority.slice(1), t.number, t.floor != null && t.floor !== '' ? `Floor ${t.floor}` : null].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    {right ? (
                      <View style={[s.timePill, (t.reopened || sla?.late) && s.timePillLate]}>
                        <Text style={[s.timeText, (t.reopened || sla?.late) && { color: '#DC2626' }]}>{right}</Text>
                      </View>
                    ) : null}
                  </Tap>
                );
              })
            )}
          </View>
        </View>
      </ScrollView>

      {/* Solid strip behind the status bar, so scrolled content never runs under the clock. */}
      <View pointerEvents="none" style={[s.statusStrip, { height: insets.top }]} />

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

/* ------------------------------------------------------------------ shift (inside the teal header) */

type Shift = MstHomeData['shift'];

/** Ticks every `ms` while the app is in front (no work in the background). */
function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | null = setInterval(() => setNow(Date.now()), ms);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        setNow(Date.now());
        if (!t) t = setInterval(() => setNow(Date.now()), ms);
      } else if (t) {
        clearInterval(t);
        t = null;
      }
    });
    return () => {
      if (t) clearInterval(t);
      sub.remove();
    };
  }, [ms]);
  return now;
}

/** The rostered window on its roster date (local time); an end before the start runs past midnight. */
function shiftWindow(r: Shift['rostered'], now: number): { start: number; end: number } | null {
  if (!r?.start || !r?.end) return null;
  const base = r.date ? new Date(`${r.date}T00:00:00`) : new Date(now);
  const at = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    const d = new Date(base);
    d.setHours(h || 0, m || 0, 0, 0);
    return d.getTime();
  };
  const start = at(r.start);
  let end = at(r.end);
  if (end <= start) end += 24 * 3_600_000;
  return { start, end };
}

const pad = (n: number) => String(n).padStart(2, '0');
/** 4:12:05 */
function stopwatch(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(t / 3600)}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
}
/** 2h 10m · 25m · 45s */
function span(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return `${Math.max(0, Math.round(ms / 1000))}s`;
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
}

function ShiftHero({
  shift,
  onBreak,
  breakSince,
  busy,
  onCheckIn,
  onCheckOut,
  onBreakStart,
  onBreakEnd,
}: {
  shift: Shift;
  onBreak: boolean;
  breakSince: string | null;
  busy: boolean;
  onCheckIn: () => void;
  onCheckOut: () => void;
  onBreakStart: () => void;
  onBreakEnd: () => void;
}) {
  const now = useNow(1000);
  const r = shift.rostered;
  const win = r && r.working ? shiftWindow(r, now) : null;
  const rosterLine = r
    ? r.working
      ? `${r.name ?? 'Shift'} · ${rosterTime(r.start) ?? '—'} – ${rosterTime(r.end) ?? '—'}`
      : `${r.name ?? 'Off'} today`
    : 'No shift on your roster today';
  const since = shift.since ? new Date(shift.since).getTime() : null;
  const progress = win ? Math.min(1, Math.max(0, (now - win.start) / (win.end - win.start))) : null;
  const over = !!win && now > win.end;
  const leftText = win ? (over ? `Overtime ${span(now - win.end)}` : now < win.start ? `Starts in ${span(win.start - now)}` : `${span(win.end - now)} left`) : null;

  let label: string;
  let big: string;
  let note: string | null = null;
  if (onBreak) {
    const b = breakSince ? new Date(breakSince).getTime() : now;
    label = `On break since ${clock(breakSince) ?? 'now'}`;
    big = stopwatch(now - b);
    note = 'New tickets wait as quiet notifications';
  } else if (shift.onDuty) {
    label = since ? `On duty since ${clock(shift.since)}` : 'On duty';
    big = since ? stopwatch(now - since) : '—';
    if (win && since && since > win.start + 60_000) note = `Checked in ${span(since - win.start)} late`;
  } else {
    const before = !!win && now < win.start;
    const during = !!win && now >= win.start && now <= win.end;
    label = before ? 'Your shift starts' : 'Shift status';
    big = !r ? 'Off duty' : !r.working ? 'Day off' : before ? `In ${span(win!.start - now)}` : during ? 'Not checked in' : 'Shift over';
    if (during) note = `Late by ${span(now - win!.start)}`;
  }

  return (
    <View style={{ marginTop: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {onBreak ? <Coffee size={14} color="rgba(255,255,255,0.85)" style={{ marginRight: 6 }} /> : null}
        <Text style={s.heroLabel}>{label}</Text>
      </View>
      <Text style={[s.heroBig, big.length > 9 && { fontSize: 30 }]} accessibilityLabel={label}>{big}</Text>
      {note ? <Text style={[s.heroNote, /late|Late/.test(note) && { color: '#FECACA' }]}>{note}</Text> : null}

      <View style={s.rosterRow}>
        <Text style={s.rosterText} numberOfLines={1}>{rosterLine}</Text>
        {leftText ? <Text style={[s.rosterRight, over && { color: '#FDE68A' }]}>{leftText}</Text> : null}
      </View>
      {progress != null ? (
        <View style={s.track}>
          <View style={[s.trackFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: over ? '#FBBF24' : '#FFFFFF' }]} />
        </View>
      ) : null}

      <View style={{ marginTop: 16, gap: 10 }}>
        {onBreak ? (
          <Tap onPress={onBreakEnd} style={s.pillLight} accessibilityRole="button">
            <Text style={s.pillLightText}>End break</Text>
          </Tap>
        ) : shift.onDuty ? (
          <>
            <SwipeToConfirm label="Swipe to check out" onConfirm={onCheckOut} busy={busy} />
            <Tap onPress={onBreakStart} style={s.pillGhost} accessibilityRole="button">
              <Coffee size={16} color="#FFFFFF" />
              <Text style={s.pillGhostText}>Take a break</Text>
            </Tap>
          </>
        ) : (
          <SwipeToConfirm label="Swipe to check in" onConfirm={onCheckIn} busy={busy} />
        )}
      </View>
    </View>
  );
}

function Stat({ label, value, color, onPress }: { label: string; value?: number; color: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} style={s.stat} accessibilityRole="button" accessibilityLabel={`${label}: ${value ?? 'loading'}`}>
      <Text style={[s.statValue, { color }]}>{value ?? '–'}</Text>
      <Text style={s.statLabel} numberOfLines={1}>{label}</Text>
    </Tap>
  );
}

function Action({ label, Icon, tint, fg, onPress }: { label: string; Icon: any; tint: string; fg: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} style={s.action} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[s.actionIcon, { backgroundColor: tint }]}>
        <Icon size={22} color={fg} />
      </View>
      <Text style={s.actionText} numberOfLines={1}>{label}</Text>
    </Tap>
  );
}

const s = StyleSheet.create({
  statusStrip: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: HERO[0] },
  hero: { paddingHorizontal: 20, paddingBottom: 52, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden' },
  heroRing: { position: 'absolute', width: 260, height: 260, borderRadius: 130, borderWidth: 36, borderColor: 'rgba(255,255,255,0.05)', right: -90, top: -60 },
  header: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)' },
  avatarEmpty: { backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: OF.display, fontSize: 16, color: '#FFFFFF' },
  dot: { position: 'absolute', right: -1, bottom: -1, width: 14, height: 14, borderRadius: 7, borderWidth: 2.5, borderColor: '#1D4E56' },
  hello: { fontFamily: 'Urbanist-Medium', fontSize: 14, color: 'rgba(255,255,255,0.75)' },
  name: { fontFamily: OF.display, fontSize: 20, color: '#FFFFFF', marginTop: -1 },
  iconBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  plusBtn: { backgroundColor: '#FFFFFF' },
  bellDot: { position: 'absolute', top: 10, right: 11, width: 8, height: 8, borderRadius: 4, backgroundColor: '#F87171', borderWidth: 1.5, borderColor: '#1D4E56' },
  roleChip: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginTop: 12 },
  roleText: { fontFamily: 'Urbanist-SemiBold', fontSize: 12, color: '#FFFFFF' },
  heroLabel: { fontFamily: 'Urbanist-SemiBold', fontSize: 14, color: 'rgba(255,255,255,0.85)' },
  heroBig: { fontFamily: OF.display, fontSize: 42, lineHeight: 50, color: '#FFFFFF', marginTop: 2, letterSpacing: 0.5, fontVariant: ['tabular-nums'] },
  heroNote: { fontFamily: 'Urbanist-SemiBold', fontSize: 13, color: 'rgba(255,255,255,0.8)', marginTop: 2 },
  rosterRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  rosterText: { flex: 1, fontFamily: 'Urbanist-SemiBold', fontSize: 13, color: 'rgba(255,255,255,0.9)' },
  rosterRight: { fontFamily: 'Urbanist-Bold', fontSize: 13, color: '#FFFFFF', marginLeft: 8 },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', marginTop: 8, overflow: 'hidden' },
  trackFill: { height: 6, borderRadius: 3 },
  pillLight: { height: 52, borderRadius: 26, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  pillLightText: { fontFamily: 'Urbanist-Bold', fontSize: 16, color: '#1D4ED8' },
  pillGhost: { height: 46, borderRadius: 23, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  pillGhostText: { fontFamily: 'Urbanist-Bold', fontSize: 15, color: '#FFFFFF' },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    marginTop: -32,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingVertical: 14,
    shadowColor: '#0F2A2E',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { fontFamily: OF.display, fontSize: 26, lineHeight: 32 },
  statLabel: { fontFamily: 'Urbanist-SemiBold', fontSize: 12, color: OC.textMuted, marginTop: 1 },
  statLine: { width: StyleSheet.hairlineWidth, height: 34, backgroundColor: '#E5E7EB' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, marginTop: 22 },
  action: { width: '25%', alignItems: 'center', marginBottom: 18 },
  actionIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: 'Urbanist-SemiBold', fontSize: 12.5, color: OC.text, marginTop: 7 },
  section: { marginTop: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 20, marginBottom: 10 },
  sectionTitle: { fontFamily: OF.display, fontSize: 17, color: OC.text },
  sectionMeta: { fontFamily: 'Urbanist-SemiBold', fontSize: 13, color: OC.textMuted },
  link: { fontFamily: 'Urbanist-Bold', fontSize: 13, color: OC.navy },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipDone: { backgroundColor: '#DDF5EA' },
  chipDue: { backgroundColor: '#FEF0D2' },
  chipText: { fontFamily: 'Urbanist-Bold', fontSize: 13 },
  logBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 20, marginTop: 12, backgroundColor: OC.navy, borderRadius: 16, paddingHorizontal: 16, height: 48 },
  logBarText: { fontFamily: 'Urbanist-Bold', fontSize: 15, color: '#FFFFFF' },
  list: { marginHorizontal: 20, backgroundColor: '#FFFFFF', borderRadius: 20, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingRight: 14, paddingLeft: 0 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E5E7EB' },
  rowBar: { width: 4, alignSelf: 'stretch', borderRadius: 2, marginRight: 12, marginLeft: 10 },
  rowTitle: { fontFamily: 'Urbanist-Bold', fontSize: 15, color: OC.text },
  rowSub: { fontFamily: 'Urbanist-Medium', fontSize: 12.5, color: OC.textMuted, marginTop: 2 },
  timePill: { backgroundColor: '#F1F5F9', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, marginLeft: 8 },
  timePillLate: { backgroundColor: '#FDECEC' },
  timeText: { fontFamily: 'Urbanist-Bold', fontSize: 12, color: OC.textMuted },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  emptyIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#DDF5EA', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontFamily: 'Urbanist-Bold', fontSize: 15, color: OC.text },
  emptySub: { fontFamily: 'Urbanist-Medium', fontSize: 13, color: OC.textMuted, marginTop: 1 },
});
