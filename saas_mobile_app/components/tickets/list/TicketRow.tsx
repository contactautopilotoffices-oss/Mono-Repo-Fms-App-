/**
 * Ticket card in the Figma "Open / Overdue list" style (mst 04_04 / 04_05): priority pill + status pill,
 * title, place · number, time left (SLA), then who raised it and who has it. Same data as the old
 * TicketListItem; the SLA clock is shown only once someone has the ticket (web: SLA starts on assignment).
 */
import React, { memo } from 'react';
import SafeImage from '@/components/ui/SafeImage';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Image } from 'expo-image';
import { Lock, Package, ArrowUpRight, MoreHorizontal, UserRound, Flag, Clock3, AlarmClock, CircleCheck } from 'lucide-react-native';
import { OC, OF, shadowCard } from '@/components/ops/theme';
import { resolveStorageUrl } from '@/lib/storageUrl';
import Tap from '@/components/ui/Tap';

const PRIORITY: Record<string, { label: string; bg: string; fg: string; border: string }> = {
  critical: { label: 'CRITICAL', bg: '#FDECEC', fg: '#BE123C', border: '#FBCFD4' },
  urgent: { label: 'URGENT', bg: '#FDECEC', fg: '#BE123C', border: '#FBCFD4' },
  high: { label: 'HIGH', bg: '#FFF4E8', fg: '#C2410C', border: '#FED7AA' },
  medium: { label: 'MEDIUM', bg: '#FEF9E7', fg: '#B45309', border: '#FDE68A' },
  low: { label: 'LOW', bg: '#EFF6FF', fg: '#1D4ED8', border: '#BFDBFE' },
};
const STATUS: Record<string, { label: string; bg: string; fg: string }> = {
  open: { label: 'OPEN', bg: '#F1F5F9', fg: '#334155' },
  waitlist: { label: 'WAITLIST', bg: '#F1F5F9', fg: '#334155' },
  blocked: { label: 'BLOCKED', bg: '#FDECEC', fg: '#B91C1C' },
  assigned: { label: 'ASSIGNED', bg: '#DBEAFE', fg: '#1D4ED8' },
  in_progress: { label: 'IN PROGRESS', bg: '#FEF3C7', fg: '#92400E' },
  paused: { label: 'PAUSED', bg: '#E2E8F0', fg: '#334155' },
  pending_validation: { label: 'WAITING FOR CHECK', bg: '#EDE9FE', fg: '#6D28D9' },
  resolved: { label: 'RESOLVED', bg: '#D1FAE5', fg: '#047857' },
  completed: { label: 'COMPLETED', bg: '#D1FAE5', fg: '#047857' },
  closed: { label: 'CLOSED', bg: '#D1FAE5', fg: '#047857' },
};
const DONE = ['resolved', 'completed', 'closed'];

function span(ms: number) {
  const m = Math.max(1, Math.floor(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
function ago(iso?: string | null) {
  if (!iso) return '';
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (m < 60) return `${Math.max(1, m)}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return d < 30 ? `${d}d ago` : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
const initials = (n?: string | null) => (n || '?').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export interface TicketRowProps {
  title: string;
  status: string;
  priority: string;
  ticketNumber: string;
  createdAt?: string | null;
  resolvedAt?: string | null;
  assignedTo?: string | null;
  assignedAt?: string | null;
  raisedBy?: string | null;
  photoUrl?: string | null;
  slaDeadline?: string | null;
  slaBreached?: boolean | null;
  isInternal?: boolean;
  raisedByTenant?: boolean;
  materialCount?: number;
  escalated?: boolean;
  place?: string | null;
  propertyName?: string | null;
  onPress: () => void;
  onMorePress?: () => void;
}

/** Only priorities that need attention get a flag (medium / low are the normal case). */
const FLAG: Record<string, { label: string; fg: string; bg: string }> = {
  critical: { label: 'Critical', fg: '#BE123C', bg: '#FDECEC' },
  urgent: { label: 'Urgent', fg: '#BE123C', bg: '#FDECEC' },
  high: { label: 'High', fg: '#C2410C', bg: '#FFF1E6' },
};
const sentence = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();

function TicketRowImpl(p: TicketRowProps) {
  const prKey = String(p.priority || 'medium').toLowerCase();
  const flag = FLAG[prKey] ?? null;
  const st = STATUS[p.status] ?? { label: String(p.status || '').replace(/_/g, ' ').toUpperCase(), bg: '#F1F5F9', fg: '#334155' };
  const done = DONE.includes(p.status);
  // SLA: only once someone has the ticket and it is still active (web: the clock starts on assignment).
  let sla: { text: string; fg: string; bg: string; icon: any } | null = null;
  if (!done && p.assignedTo && p.slaDeadline) {
    const ms = new Date(p.slaDeadline).getTime() - Date.now();
    if (ms < 0 || p.slaBreached) sla = { text: `${span(Math.abs(ms))} over`, fg: '#BE123C', bg: '#FDECEC', icon: AlarmClock };
    else if (ms < 3 * 3_600_000) sla = { text: `${span(ms)} left`, fg: ms < 3_600_000 ? '#BE123C' : '#C2410C', bg: ms < 3_600_000 ? '#FDECEC' : '#FFF1E6', icon: Clock3 };
    else sla = { text: `${span(ms)} left`, fg: '#047857', bg: '#E7F8F1', icon: Clock3 };
  } else if (done) {
    sla = { text: p.resolvedAt ? `Done ${ago(p.resolvedAt)}` : 'Done', fg: OC.successText, bg: '#E7F8F1', icon: CircleCheck };
  } else if (!p.assignedTo) {
    sla = { text: 'Unassigned', fg: OC.warningText, bg: '#FEF6E4', icon: UserRound };
  }
  const meta = [p.ticketNumber, p.place, p.propertyName].filter(Boolean).join(' · ');
  const by = p.raisedBy ? `${p.raisedByTenant ? 'Client' : 'By'} ${p.raisedBy.split(' ')[0]} · ${ago(p.createdAt)}` : ago(p.createdAt);
  const photo = p.photoUrl ? resolveStorageUrl(p.photoUrl) : null;
  const accent = flag ? flag.fg : null;
  const SlaIcon = sla?.icon;

  return (
    <Tap
      scaleTo={0.985}
      onPress={p.onPress}
      style={({ pressed }) => [s.card, accent ? { borderLeftWidth: 4, borderLeftColor: accent, paddingLeft: 14 } : null, pressed && { transform: [{ scale: 0.985 }], opacity: 0.96 }]}
      accessibilityRole="button"
      accessibilityLabel={`${p.title}, ${sentence(st.label)}${flag ? `, ${flag.label} priority` : ''}`}
    >
      <View style={s.top}>
        <View style={[s.status, { backgroundColor: st.bg }]}>
          <View style={[s.dot, { backgroundColor: st.fg }]} />
          <Text style={[s.statusText, { color: st.fg }]} numberOfLines={1}>
            {sentence(st.label)}
          </Text>
        </View>
        {flag ? (
          <View style={[s.status, { backgroundColor: flag.bg }]}>
            <Flag size={11} color={flag.fg} strokeWidth={2.4} />
            <Text style={[s.statusText, { color: flag.fg }]}>{flag.label}</Text>
          </View>
        ) : null}
        {p.isInternal ? (
          <View style={s.iconChip} accessibilityLabel="Internal">
            <Lock size={11} color={OC.textMuted} strokeWidth={2.4} />
          </View>
        ) : null}
        <View style={{ flex: 1 }} />
        {sla && SlaIcon ? (
          <View style={[s.status, { backgroundColor: sla.bg }]}>
            <SlaIcon size={11} color={sla.fg} strokeWidth={2.4} />
            <Text style={[s.statusText, { color: sla.fg }]} numberOfLines={1}>
              {sla.text}
            </Text>
          </View>
        ) : null}
        {p.onMorePress ? (
          <Tap onPress={p.onMorePress} hitSlop={10} style={s.more} accessibilityLabel="Ticket actions">
            <MoreHorizontal size={18} color={OC.textSoft} />
          </Tap>
        ) : null}
      </View>

      <View style={s.mid}>
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={2}>
            {p.title}
          </Text>
          <Text style={s.meta} numberOfLines={1}>
            {meta}
          </Text>
        </View>
        {photo ? <SafeImage source={{ uri: photo }} style={s.thumb} contentFit="cover" cachePolicy="memory-disk" transition={120} /> : null}
      </View>

      <View style={s.foot}>
        {p.assignedTo ? (
          <View style={s.avatar}>
            <Text style={s.avatarText}>{initials(p.assignedTo)}</Text>
          </View>
        ) : (
          <View style={[s.avatar, { backgroundColor: OC.hairline }]}>
            <UserRound size={12} color={OC.textSoft} />
          </View>
        )}
        <Text style={s.footText} numberOfLines={1}>
          {p.assignedTo || 'Not assigned'}
        </Text>
        {p.escalated ? (
          <View style={[s.tag, { backgroundColor: '#FDECEC' }]} accessibilityLabel="Escalated">
            <ArrowUpRight size={11} color="#BE123C" strokeWidth={2.4} />
            <Text style={[s.tagText, { color: '#BE123C' }]}>Escalated</Text>
          </View>
        ) : null}
        {p.materialCount ? (
          <View style={[s.tag, { backgroundColor: '#F1ECFE' }]} accessibilityLabel={`${p.materialCount} material requests`}>
            <Package size={11} color="#6D28D9" />
            <Text style={[s.tagText, { color: '#6D28D9' }]}>{p.materialCount}</Text>
          </View>
        ) : null}
        <Text style={s.ago} numberOfLines={1}>
          {by}
        </Text>
      </View>
    </Tap>
  );
}

export default memo(TicketRowImpl);

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 24, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, marginBottom: 10, overflow: 'hidden', ...shadowCard },
  top: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 9, height: 24, maxWidth: 160 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontFamily: OF.display, fontSize: 11.5 },
  iconChip: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  more: { width: 28, height: 24, alignItems: 'flex-end', justifyContent: 'center' },
  mid: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 10 },
  title: { fontFamily: OF.display, fontSize: 15.5, lineHeight: 21, color: OC.text },
  meta: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.textSoft, marginTop: 4 },
  thumb: { width: 52, height: 52, borderRadius: 14, backgroundColor: OC.hairline },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 12 },
  avatar: { width: 24, height: 24, borderRadius: 12, backgroundColor: OC.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: OF.display, fontSize: 9.5, color: '#fff' },
  footText: { flexShrink: 1, fontFamily: OF.body, fontWeight: '700', fontSize: 12.5, color: OC.text, marginRight: 'auto' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, paddingHorizontal: 8, height: 22 },
  tagText: { fontFamily: OF.display, fontSize: 10.5 },
  ago: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textSoft, maxWidth: 130 },
});
