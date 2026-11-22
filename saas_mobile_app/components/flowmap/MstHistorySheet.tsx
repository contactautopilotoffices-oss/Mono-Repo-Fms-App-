import React, { useRef } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import type { FlowMst, FlowTicket } from '@/services/flowMapService';
import FlowSheet from './FlowSheet';
import { durationBetween, formatTime, shortTicketId, zoneOf } from './flowUtils';

interface Props {
  visible: boolean;
  mst: FlowMst | null;
  tickets: FlowTicket[];
  dateLabel: string;
  onClose: () => void;
  onTicketPress: (ticket: FlowTicket) => void;
}

/**
 * MST history, like web MstHistoryDrawer: profile with online / last seen, Active and
 * Done counts, and that MST's tickets for the selected day. Web shows a random
 * "Processed in" figure; this shows the real assigned → resolved time when known.
 */
export function MstHistorySheet({ visible, mst: mstProp, tickets: ticketsProp, dateLabel, onClose, onTicketPress }: Props) {
  const { colors } = useTheme();
  // Keep the last MST so the sheet can slide out with its content.
  const last = useRef({ mst: mstProp, tickets: ticketsProp });
  if (mstProp) last.current = { mst: mstProp, tickets: ticketsProp };
  const mst = mstProp ?? last.current.mst;
  const tickets = mstProp ? ticketsProp : last.current.tickets;
  if (!mst) return null;

  const done = tickets.filter((t) => zoneOf(t.status) === 'C');
  const active = tickets.filter((t) => zoneOf(t.status) !== 'C');
  const isOnline = mst.online_status === 'online';
  const lastSeen = mst.last_seen_at ? new Date(mst.last_seen_at) : null;
  const lastSeenText =
    lastSeen && !Number.isNaN(lastSeen.getTime())
      ? `Last seen: ${lastSeen.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })}`
      : 'Offline';

  return (
    <FlowSheet visible={visible} onClose={onClose} subtitle="MST HISTORY" title={mst.full_name || 'MST'}>
      <View style={styles.profile}>
        <View>
          {mst.user_photo_url ? (
            <Image source={{ uri: mst.user_photo_url }} style={styles.avatar} cachePolicy="memory-disk" transition={150} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.primary + '22' }]}>
              <Ionicons name="person" size={32} color={colors.primary} />
            </View>
          )}
          <View
            style={[
              styles.dot,
              { borderColor: colors.surface, backgroundColor: isOnline ? '#34C759' : '#6B7280' },
            ]}
          />
        </View>
        <View style={styles.metaRow}>
          <Ionicons name="shield-outline" size={12} color={colors.primary} />
          <Text style={[styles.team, { color: colors.textTertiary }]}>
            {(mst.skill_group_name || mst.team || 'Field Ops').toUpperCase()}
          </Text>
          <Text style={{ color: colors.textTertiary }}>•</Text>
          <Text style={[styles.online, { color: isOnline ? colors.success : colors.textTertiary }]}>
            {isOnline ? 'ONLINE NOW' : lastSeenText.toUpperCase()}
          </Text>
        </View>
        {mst.is_checked_in === false && (
          <Text style={[styles.offShift, { color: colors.textTertiary }]}>OFF SHIFT</Text>
        )}
      </View>

      <View style={styles.statsRow}>
        <View style={[styles.stat, { borderColor: colors.border, backgroundColor: colors.surfaceElevated }]}>
          <Text style={[styles.statValue, { color: colors.textPrimary }]}>{active.length}</Text>
          <Text style={[styles.statLabel, { color: colors.textTertiary }]}>ACTIVE</Text>
        </View>
        <View style={[styles.stat, { borderColor: colors.border, backgroundColor: colors.surfaceElevated }]}>
          <Text style={[styles.statValue, { color: '#A855F7' }]}>{done.length}</Text>
          <Text style={[styles.statLabel, { color: colors.textTertiary }]}>DONE · {dateLabel}</Text>
        </View>
      </View>

      <View>
        <View style={styles.feedHeader}>
          <Ionicons name="time-outline" size={15} color={colors.primary} />
          <Text style={[styles.feedTitle, { color: colors.textPrimary }]}>Activity History</Text>
        </View>
        {tickets.length === 0 && (
          <Text style={[styles.empty, { color: colors.textTertiary }]}>No recorded activity for this period.</Text>
        )}
        {tickets.map((t) => {
          const isDone = zoneOf(t.status) === 'C';
          const took = isDone ? durationBetween(t.assigned_at || t.created_at, t.resolved_at) : null;
          return (
            <TouchableOpacity
              key={t.id}
              activeOpacity={0.7}
              onPress={() => onTicketPress(t)}
              style={[
                styles.item,
                {
                  borderColor: colors.border,
                  backgroundColor: isDone ? colors.success + '10' : colors.surfaceElevated,
                },
              ]}
            >
              <View style={styles.itemTop}>
                <Text style={[styles.itemId, { color: colors.textTertiary }]}>T-{shortTicketId(t)}</Text>
                <Text style={[styles.itemStatus, { color: isDone ? colors.success : colors.warning }]}>
                  {isDone ? 'RESOLVED' : (t.status || 'active').replace(/_/g, ' ').toUpperCase()}
                </Text>
              </View>
              <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                {t.title}
              </Text>
              <View style={styles.itemMeta}>
                <Ionicons name="time-outline" size={11} color={colors.textTertiary} />
                <Text style={[styles.itemMetaText, { color: colors.textTertiary }]}>{formatTime(t.created_at)}</Text>
                {took && (
                  <Text style={[styles.itemMetaText, { color: colors.textTertiary }]}>• Processed in {took}</Text>
                )}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </FlowSheet>
  );
}

export default MstHistorySheet;

const styles = StyleSheet.create({
  profile: { alignItems: 'center', gap: 8 },
  avatar: { width: 80, height: 80, borderRadius: 40 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', right: 4, bottom: 4, width: 16, height: 16, borderRadius: 8, borderWidth: 3 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  team: { fontFamily: 'Urbanist-Bold', fontSize: 11, letterSpacing: 0.5 },
  online: { fontFamily: 'Urbanist-Bold', fontSize: 10 },
  offShift: { fontFamily: 'Urbanist-Bold', fontSize: 10 },
  statsRow: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1, borderWidth: 1, borderRadius: 16, padding: 14, alignItems: 'center' },
  statValue: { fontFamily: 'Poppins-SemiBold', fontSize: 24 },
  statLabel: { fontFamily: 'Urbanist-Bold', fontSize: 10, letterSpacing: 1, marginTop: 2 },
  feedHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  feedTitle: { fontFamily: 'Urbanist-Bold', fontSize: 13 },
  empty: { textAlign: 'center', paddingVertical: 30, fontFamily: 'Urbanist-Regular', fontSize: 13 },
  item: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 10 },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  itemId: { fontFamily: 'Urbanist-Bold', fontSize: 10 },
  itemStatus: { fontFamily: 'Urbanist-Bold', fontSize: 10 },
  itemTitle: { fontFamily: 'Urbanist-Bold', fontSize: 14 },
  itemMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  itemMetaText: { fontFamily: 'Urbanist-Regular', fontSize: 10 },
});
