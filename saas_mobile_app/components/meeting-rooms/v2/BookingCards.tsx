/**
 * Mobile-style cards for the client's "My bookings" and "Refills" lists (owner 2026-12-08: "still looks web like").
 * Calendar date tile on the left, one strong time line, a small status pill, and a full-width Cancel action in a
 * footer instead of a bare trash icon. Rules (past, cancellable, refund note) stay with the caller.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { MapPin, Mail, MessageSquareText, Zap, UserRound, XCircle } from 'lucide-react-native';
import { OC, OF, shadowCard } from '@/components/ops/theme';
import { time12, hoursBetween, hoursLabel } from './slotRules';

type Tone = { fg: string; bg: string };
/** Skip filler like "..", "-" or blank notes. */
const said = (t?: string | null) => (t && /[A-Za-z0-9]/.test(t) ? t.trim() : '');
const TONES: Record<string, Tone> = {
  confirmed: { fg: '#047857', bg: '#E7F8F1' },
  past: { fg: '#64748B', bg: '#EEF2F4' },
  cancelled: { fg: '#DC2626', bg: '#FDECEC' },
  pending: { fg: '#B45309', bg: '#FEF6E4' },
  approved: { fg: '#047857', bg: '#E7F8F1' },
  rejected: { fg: '#BE123C', bg: '#FDECEC' },
};

function StatusPill({ label, tone }: { label: string; tone: Tone }) {
  return (
    <View style={[c.pill, { backgroundColor: tone.bg }]}>
      <View style={[c.pillDot, { backgroundColor: tone.fg }]} />
      <Text style={[c.pillText, { color: tone.fg }]}>{label}</Text>
    </View>
  );
}

function parts(dateStr: string) {
  const [y, m, d] = String(dateStr || '').split('T')[0].split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const ok = !isNaN(dt.getTime());
  return {
    day: ok ? String(dt.getDate()) : '–',
    month: ok ? dt.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase() : '',
    weekday: ok ? dt.toLocaleDateString('en-GB', { weekday: 'long' }) : '',
  };
}

export function MyBookingCard({
  item,
  isPast,
  showBooker,
  canCancel,
  onCancel,
}: {
  item: any;
  isPast: boolean;
  showBooker?: boolean;
  canCancel: boolean;
  onCancel: () => void;
}) {
  const cancelled = item.status === 'cancelled';
  const key = cancelled ? 'cancelled' : isPast ? 'past' : String(item.status || 'confirmed');
  const tone = TONES[key] ?? TONES.pending;
  const label = cancelled ? 'Cancelled' : isPast ? 'Done' : key === 'confirmed' ? 'Confirmed' : key[0].toUpperCase() + key.slice(1);
  const d = parts(item.booking_date);
  const len = item.start_time && item.end_time ? hoursLabel(hoursBetween(item.start_time, item.end_time)) : '';
  const faded = cancelled || isPast;
  const comment = said(item.comment);

  return (
    <View style={[c.card, faded && { opacity: 0.82 }]}>
      <View style={c.top}>
        <View style={[c.dateTile, faded && c.dateTileFaded]}>
          <Text style={[c.dateMonth, faded && { color: OC.textSoft }]}>{d.month}</Text>
          <Text style={[c.dateDay, faded && { color: OC.text }]}>{d.day}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={c.headRow}>
            <Text style={c.weekday} numberOfLines={1}>
              {d.weekday}
            </Text>
            <StatusPill label={label} tone={tone} />
          </View>
          <Text style={[c.room, cancelled && { textDecorationLine: 'line-through', color: OC.textSoft }]} numberOfLines={1}>
            {item.meeting_room?.name || 'Room'}
          </Text>
          <Text style={c.time} numberOfLines={1}>
            {time12(item.start_time, false)} – {time12(item.end_time)}
            {len ? <Text style={c.len}>{`  ·  ${len}`}</Text> : null}
          </Text>
        </View>
      </View>

      {item.meeting_room?.location || (showBooker && item.tenant?.full_name) || item.attendee_email || comment ? (
        <View style={c.details}>
          {item.meeting_room?.location ? <Line icon={MapPin} text={item.meeting_room.location} /> : null}
          {showBooker && item.tenant?.full_name ? <Line icon={UserRound} text={item.tenant.full_name} /> : null}
          {item.attendee_email ? <Line icon={Mail} text={`Guest: ${item.attendee_email}`} /> : null}
          {comment ? <Line icon={MessageSquareText} text={comment} lines={2} /> : null}
        </View>
      ) : null}

      <View style={c.foot}>
        <Text style={c.footText} numberOfLines={1}>
          {item.created_at
            ? `Booked ${new Date(item.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`
            : ' '}
        </Text>
        {canCancel ? (
          <Pressable
            onPress={onCancel}
            hitSlop={6}
            style={({ pressed }) => [c.cancelBtn, pressed && { backgroundColor: '#FBD9D9' }]}
            accessibilityRole="button"
            accessibilityLabel="Cancel booking"
          >
            <XCircle size={15} color={OC.errorText} />
            <Text style={c.cancelText}>Cancel</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Line({ icon: Icon, text, lines = 1 }: { icon: typeof MapPin; text: string; lines?: number }) {
  return (
    <View style={c.line}>
      <Icon size={14} color={OC.primary} style={{ marginTop: 2 }} />
      <Text style={c.lineText} numberOfLines={lines}>
        {text}
      </Text>
    </View>
  );
}

export function RefillCard({ req }: { req: any }) {
  const key = String(req.status || 'pending').toLowerCase();
  const tone = TONES[key] ?? TONES.pending;
  const label = key[0].toUpperCase() + key.slice(1);
  const hours = Number(req.requested_hours) || 0;
  const when = req.created_at ? new Date(req.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const reason = said(req.reason);
  const note = said(req.admin_note);
  const reviewed = req.reviewed_at ? new Date(req.reviewed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';

  return (
    <View style={c.card}>
      <View style={c.top}>
        <View style={[c.iconTile, { backgroundColor: tone.bg }]}>
          <Zap size={22} color={tone.fg} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={c.headRow}>
            <Text style={c.weekday} numberOfLines={1}>
              {when}
            </Text>
            <StatusPill label={label} tone={tone} />
          </View>
          <Text style={c.room} numberOfLines={1}>
            {hours > 0 ? `${hoursLabel(hours)} credit refill` : 'Credit refill'}
          </Text>
          <Text style={c.sub} numberOfLines={1}>
            {key === 'pending' ? 'Waiting for the property admin' : reviewed ? `${label} on ${reviewed}${req.reviewer?.full_name ? ` by ${req.reviewer.full_name}` : ''}` : label}
          </Text>
        </View>
      </View>
      {reason || note ? (
        <View style={c.details}>
          {reason ? <Line icon={MessageSquareText} text={reason} lines={3} /> : null}
          {note ? (
            <View style={c.noteBox}>
              <Text style={c.noteLabel}>Admin note</Text>
              <Text style={c.noteText}>{note}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const c = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 24, marginBottom: 12, overflow: 'hidden', ...shadowCard },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  dateTile: { width: 58, height: 64, borderRadius: 18, backgroundColor: OC.navy, alignItems: 'center', justifyContent: 'center' },
  dateTileFaded: { backgroundColor: '#EEF2F4' },
  dateMonth: { fontFamily: OF.body, fontSize: 11, letterSpacing: 1, color: 'rgba(255,255,255,0.75)' },
  dateDay: { fontFamily: OF.display, fontSize: 24, lineHeight: 28, color: '#fff' },
  iconTile: { width: 58, height: 58, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  weekday: { flex: 1, fontFamily: OF.body, fontSize: 12, color: OC.textSoft },
  room: { fontFamily: OF.display, fontSize: 16, color: OC.text, marginTop: 2 },
  time: { fontFamily: OF.display, fontSize: 14, color: OC.primaryDark, marginTop: 2 },
  len: { fontFamily: OF.body, fontSize: 13, color: OC.textSoft },
  sub: { fontFamily: OF.body, fontSize: 13, color: OC.textSoft, marginTop: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontFamily: OF.body, fontSize: 11 },
  details: { paddingHorizontal: 16, paddingBottom: 14, marginTop: -4, gap: 6 },
  line: { flexDirection: 'row', gap: 8 },
  lineText: { flex: 1, fontFamily: OF.body, fontSize: 13, color: OC.textMuted, lineHeight: 18 },
  noteBox: { backgroundColor: '#F4F7F8', borderRadius: 14, padding: 12, marginTop: 2 },
  noteLabel: { fontFamily: OF.body, fontSize: 11, color: OC.textSoft, textTransform: 'uppercase', letterSpacing: 0.6 },
  noteText: { fontFamily: OF.body, fontSize: 13, color: OC.text, marginTop: 3, lineHeight: 18 },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: OC.hairline,
    backgroundColor: '#FAFBFC',
  },
  footText: { flex: 1, fontFamily: OF.body, fontSize: 12, color: OC.textSoft },
  cancelBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#FDECEC' },
  cancelText: { fontFamily: OF.display, fontSize: 13, color: OC.errorText },
});
