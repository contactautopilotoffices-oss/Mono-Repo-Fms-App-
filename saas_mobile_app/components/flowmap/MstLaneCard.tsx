import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import type { FlowMstGroup, FlowTicket } from '@/services/flowMapService';
import FlowTicketNode from './FlowTicketNode';
import { ZONE_COLORS, loadStateOf, zoneOf, type Zone } from './flowUtils';

interface Props {
  group: FlowMstGroup;
  savingTicketIds: Set<string>;
  onTicketPress: (ticket: FlowTicket) => void;
  onTicketLongPress?: (ticket: FlowTicket) => void;
  onMstPress: (mstId: string) => void;
}

const ZONES: { key: Zone; label: string }[] = [
  { key: 'A', label: 'Assigned' },
  { key: 'W', label: 'Waitlist' },
  { key: 'C', label: 'Done' },
];

/**
 * One MST lane, like web MstGroup: avatar with online dot, load badge, A/W/C counts,
 * team, off-shift greyed out, and the three ticket zones. Tapping the header opens
 * the MST history sheet.
 */
function MstLaneCardImpl({ group, savingTicketIds, onTicketPress, onTicketLongPress, onMstPress }: Props) {
  const { colors } = useTheme();
  const { mst, tickets } = group;
  const isOnline = mst.online_status === 'online';
  // Web: default to on-shift when not specified
  const isOnShift = mst.is_checked_in !== false;
  const load = loadStateOf(tickets.length);

  const byZone = useMemo(() => {
    const out: Record<Zone, FlowTicket[]> = { A: [], W: [], C: [] };
    tickets.forEach((t) => {
      const z = zoneOf(t.status);
      if (z) out[z].push(t);
    });
    return out;
  }, [tickets]);

  const photo = mst.user_photo_url || null;

  return (
    <View style={[styles.card, { borderColor: colors.border, opacity: isOnShift ? 1 : 0.45 }]}>
      <TouchableOpacity
        style={styles.header}
        activeOpacity={0.7}
        onPress={() => onMstPress(mst.id)}
        accessibilityRole="button"
        accessibilityLabel={`${mst.full_name || 'MST'} history`}
      >
        <View style={styles.avatarWrap}>
          {photo ? (
            <ExpoImage source={{ uri: photo }} style={[styles.avatar, { backgroundColor: 'rgba(148,163,184,0.15)' }]} contentFit="cover" cachePolicy="memory-disk" transition={150} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.primary + '22' }]}>
              <Ionicons name="person" size={18} color={colors.primary} />
            </View>
          )}
          <View
            style={[
              styles.onlineDot,
              { borderColor: colors.surface, backgroundColor: isOnShift && isOnline ? '#34C759' : '#6B7280' },
            ]}
          />
        </View>

        <View style={styles.headerText}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
              {mst.full_name || 'Unassigned'}
            </Text>
            <View style={[styles.loadBadge, { backgroundColor: load.color + '22' }]}>
              <Text style={[styles.loadText, { color: load.color }]}>{load.label}</Text>
            </View>
          </View>
          <View style={styles.metaRow}>
            <Ionicons name="shield-outline" size={11} color={colors.primary} />
            <Text style={[styles.team, { color: colors.textTertiary }]} numberOfLines={1}>
              {mst.skill_group_name || mst.team || 'Field Ops'}
            </Text>
            {!isOnShift && <Text style={[styles.offShift, { color: colors.textTertiary }]}>OFF SHIFT</Text>}
          </View>
        </View>

        <View style={styles.counts}>
          {ZONES.map((z) => (
            <Text
              key={z.key}
              style={[
                styles.countText,
                { color: byZone[z.key].length > 0 ? ZONE_COLORS[z.key].bg : colors.textTertiary },
              ]}
            >
              {z.key}:{byZone[z.key].length}
            </Text>
          ))}
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
      </TouchableOpacity>

      <View style={styles.zones}>
        {ZONES.map((z) => {
          const list = byZone[z.key];
          return (
            <View
              key={z.key}
              style={[
                styles.zone,
                { borderColor: colors.border, opacity: list.length === 0 ? 0.4 : 1 },
              ]}
            >
              <Text style={[styles.zoneLabel, { color: colors.textTertiary }]}>{z.label.toUpperCase()}</Text>
              <View style={styles.zoneTickets}>
                {list.map((t) => (
                  <FlowTicketNode
                    key={t.id}
                    ticket={t}
                    assignedToName={mst.full_name}
                    isSaving={savingTicketIds.has(t.id)}
                    onPress={onTicketPress}
                    onLongPress={onTicketLongPress}
                  />
                ))}
                {list.length === 0 && <Text style={[styles.zoneEmpty, { color: colors.textTertiary }]}>—</Text>}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export const MstLaneCard = memo(MstLaneCardImpl);
export default MstLaneCard;

const styles = StyleSheet.create({
  card: {
    borderBottomWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatarWrap: {
    width: 40,
    height: 40,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  onlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    fontFamily: 'Urbanist-Bold', fontSize: 15,
    flexShrink: 1,
  },
  loadBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  loadText: {
    fontFamily: 'Urbanist-Bold', fontSize: 10,
    textTransform: 'uppercase',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  team: {
    fontFamily: 'Urbanist-Bold', fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  offShift: {
    fontFamily: 'Urbanist-Bold', fontSize: 10,
    marginLeft: 6,
  },
  counts: {
    flexDirection: 'row',
    gap: 6,
  },
  countText: {
    fontFamily: 'Urbanist-Bold', fontSize: 10,
  },
  zones: {
    marginTop: 12,
    gap: 10,
  },
  zone: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingTop: 14,
    paddingBottom: 8,
    minHeight: 44,
  },
  zoneLabel: {
    position: 'absolute',
    top: 3,
    left: 8,
    fontFamily: 'Urbanist-Bold', fontSize: 10,
    letterSpacing: 0.5,
  },
  zoneTickets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  zoneEmpty: {
    fontFamily: 'Urbanist-Regular', fontSize: 12,
  },
});
