/**
 * Ticket card in the Figma "Open / Overdue list" style (mst 04_04 / 04_05): priority pill + status pill,
 * title, place · number, time left (SLA), then who raised it and who has it. Same data as the old
 * TicketListItem; the SLA clock is shown only once someone has the ticket (web: SLA starts on assignment).
 */
import React, { memo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Image } from 'expo-image';
import { Lock, Package, ArrowUpRight, MoreHorizontal, ChevronRight, UserRound } from 'lucide-react-native';
import { OC, OF, shadowCard } from '@/components/ops/theme';
import { resolveStorageUrl } from '@/lib/storageUrl';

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

function TicketRowImpl(p: TicketRowProps) {
  const pr = PRIORITY[String(p.priority || 'medium').toLowerCase()] ?? PRIORITY.medium;
  const st = STATUS[p.status] ?? { label: String(p.status || '').replace(/_/g, ' ').toUpperCase(), bg: '#F1F5F9', fg: '#334155' };
  const done = DONE.includes(p.status);
  // SLA text: only when someone has the ticket and it is still active (web: the clock starts on assignment).
  let sla: { text: string; color: string } | null = null;
  if (!done && p.assignedTo && p.slaDeadline) {
    const ms = new Date(p.slaDeadline).getTime() - Date.now();
    if (ms < 0 || p.slaBreached) sla = { text: `SLA missed by ${span(Math.abs(ms))}`, color: '#BE123C' };
    else sla = { text: `${span(ms)} left`, color: ms < 3_600_000 ? '#BE123C' : ms < 3 * 3_600_000 ? '#C2410C' : '#047857' };
  } else if (done) {
    sla = { text: p.resolvedAt ? `Done ${ago(p.resolvedAt)}` : 'Done', color: OC.successText };
  } else if (!p.assignedTo) {
    sla = { text: 'Unassigned', color: OC.warningText };
  }
  const meta = [p.propertyName, p.place, p.ticketNumber].filter(Boolean).join(' · ');
  const photo = p.photoUrl ? resolveStorageUrl(p.photoUrl) : null;

  return (
    <Pressable onPress={p.onPress} style={({ pressed }) => [s.card, pressed && { transform: [{ scale: 0.99 }], opacity: 0.96 }]} accessibilityRole="button" accessibilityLabel={`${p.title}, ${st.label}`}>
      <View style={s.top}>
        <View style={[s.pill, { backgroundColor: pr.bg, borderColor: pr.border, borderWidth: 1 }]}>
          <Text style={[s.pillText, { color: pr.fg }]}>{pr.label}</Text>
        </View>
        {p.isInternal ? (
          <View style={[s.pill, s.pillRow, { backgroundColor: '#F1F5F9' }]}>
            <Lock size={11} color={OC.textMuted} />
            <Text style={[s.pillText, { color: OC.textMuted }]}>INTERNAL</Text>
          </View>
        ) : null}
        <View style={{ flex: 1 }} />
        <View style={[s.pill, { backgroundColor: st.bg }]}>
          <Text style={[s.pillText, { color: st.fg }]} numberOfLines={1}>
            {st.label}
          </Text>
        </View>
        {p.onMorePress ? (
          <Pressable onPress={p.onMorePress} hitSlop={10} style={{ marginLeft: 6 }} accessibilityLabel="Ticket actions">
            <MoreHorizontal size={18} color={OC.textSoft} />
          </Pressable>
        ) : null}
      </View>

      <View style={s.mid}>
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={2}>
            {p.title}
          </Text>
          <View style={s.metaRow}>
            <Text style={s.meta} numberOfLines={1}>
              {meta}
            </Text>
            {sla ? <Text style={[s.sla, { color: sla.color }]}>{sla.text}</Text> : null}
          </View>
        </View>
        {photo ? <Image source={{ uri: photo }} style={s.thumb} contentFit="cover" cachePolicy="memory-disk" transition={120} /> : null}
      </View>

      <View style={s.foot}>
        <View style={s.person}>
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
        </View>
        {p.escalated ? (
          <View style={[s.tag, { backgroundColor: '#FDECEC' }]}>
            <ArrowUpRight size={11} color="#BE123C" />
            <Text style={[s.tagText, { color: '#BE123C' }]}>Escalated</Text>
          </View>
        ) : null}
        {p.materialCount ? (
          <View style={[s.tag, { backgroundColor: '#F1ECFE' }]}>
            <Package size={11} color="#6D28D9" />
            <Text style={[s.tagText, { color: '#6D28D9' }]}>{p.materialCount}</Text>
          </View>
        ) : null}
        <Text style={s.ago}>{p.raisedBy ? `${p.raisedByTenant ? 'Client' : 'By'} ${p.raisedBy.split(' ')[0]} · ` : ''}{ago(p.createdAt)}</Text>
        <ChevronRight size={15} color={OC.textSoft} />
      </View>
    </Pressable>
  );
}

export default memo(TicketRowImpl);

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 22, padding: 16, marginBottom: 12, ...shadowCard },
  top: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 170 },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pillText: { fontFamily: OF.display, fontSize: 11, letterSpacing: 0.3 },
  mid: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 12 },
  title: { fontFamily: OF.display, fontSize: 16, lineHeight: 21, color: OC.text },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6 },
  meta: { flex: 1, fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.textSoft },
  sla: { fontFamily: OF.display, fontSize: 12.5 },
  thumb: { width: 56, height: 56, borderRadius: 14, backgroundColor: OC.hairline },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: OC.hairline },
  person: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  avatar: { width: 24, height: 24, borderRadius: 12, backgroundColor: OC.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: OF.display, fontSize: 9.5, color: '#fff' },
  footText: { flex: 1, fontFamily: OF.body, fontWeight: '700', fontSize: 12, color: OC.text },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  tagText: { fontFamily: OF.display, fontSize: 10.5 },
  ago: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textSoft },
});
