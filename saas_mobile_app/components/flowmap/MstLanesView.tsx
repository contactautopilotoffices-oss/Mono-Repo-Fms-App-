import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context';
import { Colors } from '@/constants/Colors';
import { CustomDatePicker } from '@/components/shared/CustomDatePicker';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { queryClient } from '@/utils/queryClient';
import { queryKeys } from '@/utils/queryKeys';
import flowMapService, {
  flowLanesKey,
  istToday,
  type FlowData,
  type FlowMstGroup,
  type FlowTicket,
} from '@/services/flowMapService';
import FlowTicketNode from './FlowTicketNode';
import MstLaneCard from './MstLaneCard';
import FlowTicketDetailSheet from './FlowTicketDetailSheet';
import MstHistorySheet from './MstHistorySheet';
import AssignTargetSheet from './AssignTargetSheet';
import { TEAM_CONFIG, ZONE_COLORS, applyPendingAssignments, countZones, teamLaneOf } from './flowUtils';

interface Props {
  propertyId: string;
  /** Lets the screen header show the property name. */
  onPropertyName?: (name: string) => void;
}

// iOS cannot present a Modal while another is still dismissing.
const SHEET_SWAP_DELAY_MS = 350;

function formatDateLabel(date: string): string {
  if (date === istToday()) return 'Today';
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function matchesTicket(t: FlowTicket, q: string): boolean {
  return (
    t.id.toLowerCase().includes(q) ||
    String(t.ticket_number || '').toLowerCase().includes(q) ||
    (t.title || '').toLowerCase().includes(q)
  );
}

/**
 * Web Flow Map layout (components/ops/TicketFlowMap.tsx) for mobile: waitlist lane,
 * then one lane per MST grouped by team, with search, a "completed on" date (IST),
 * A/W/C counts, on-shift / online stats, realtime refresh, the MST history sheet and
 * an in-place ticket detail sheet. Web's drag-to-assign is a long press (or the
 * detail sheet's button) that opens a target picker; it calls the same
 * batch-assign route. Requester roles get no move actions.
 */
export function MstLanesView({ propertyId, onPropertyName }: Props) {
  const { colors } = useTheme();
  const router = useRouter();

  const [selectedDate, setSelectedDate] = useState(istToday());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingAssignments, setPendingAssignments] = useState<Record<string, string | null>>({});
  const [savingTicketIds, setSavingTicketIds] = useState<Set<string>>(new Set());

  const [detailTicketId, setDetailTicketId] = useState<string | null>(null);
  const [historyMstId, setHistoryMstId] = useState<string | null>(null);
  const [moveTicketId, setMoveTicketId] = useState<string | null>(null);
  const swapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (swapTimer.current) clearTimeout(swapTimer.current); }, []);

  const { data, isLoading, error, refetch, isFetching } = useServerQuery<FlowData>(
    flowLanesKey(propertyId, selectedDate),
    () => flowMapService.fetchFlow(propertyId, selectedDate),
    { staleTime: 1000 * 30, enabled: !!propertyId }
  );
  const { refreshing, onRefresh } = usePullToRefresh(refetch);

  useEffect(() => {
    if (data?.propertyName && onPropertyName) onPropertyName(data.propertyName);
  }, [data?.propertyName, onPropertyName]);

  const canAssign = data?.viewer?.canAssign === true;

  // Server data + optimistic moves (web pendingAssignments)
  const derived = useMemo(() => {
    if (!data) return null;
    return applyPendingAssignments(data.waitlist, data.mstGroups, pendingAssignments);
  }, [data, pendingAssignments]);

  const allTickets = useMemo(() => {
    if (!derived) return [] as FlowTicket[];
    const seen = new Set<string>();
    const out: FlowTicket[] = [];
    [...derived.waitlist, ...derived.mstGroups.flatMap((g) => g.tickets)].forEach((t) => {
      if (seen.has(t.id)) return;
      seen.add(t.id);
      out.push(t);
    });
    return out;
  }, [derived]);

  const totalCounts = useMemo(() => countZones(allTickets), [allTickets]);

  const q = searchQuery.trim().toLowerCase();
  const filteredGroups = useMemo(() => {
    const groups = derived?.mstGroups ?? [];
    if (!q) return groups;
    return groups.filter(
      (g) => (g.mst.full_name || '').toLowerCase().includes(q) || g.tickets.some((t) => matchesTicket(t, q))
    );
  }, [derived, q]);

  const filteredWaitlist = useMemo(() => {
    const list = derived?.waitlist ?? [];
    if (!q) return list;
    return list.filter((t) => matchesTicket(t, q));
  }, [derived, q]);

  const lanes = useMemo(
    () =>
      TEAM_CONFIG.map((team) => {
        const groups = filteredGroups.filter((g) => teamLaneOf(g.mst.team) === team.id);
        return { team, groups, counts: countZones(groups.flatMap((g) => g.tickets)) };
      }).filter((l) => l.team.id !== 'other' || l.groups.length > 0),
    [filteredGroups]
  );

  const findTicket = useCallback(
    (id: string | null) => (id ? allTickets.find((t) => t.id === id) ?? null : null),
    [allTickets]
  );
  const detailTicket = findTicket(detailTicketId);
  const moveTicket = findTicket(moveTicketId);
  const historyGroup: FlowMstGroup | null =
    (historyMstId && derived?.mstGroups.find((g) => g.mst.id === historyMstId)) || null;

  const swapSheet = (open: () => void) => {
    if (swapTimer.current) clearTimeout(swapTimer.current);
    swapTimer.current = setTimeout(open, SHEET_SWAP_DELAY_MS);
  };

  const openDetail = useCallback((t: FlowTicket) => setDetailTicketId(t.id), []);
  const openMove = useCallback((t: FlowTicket) => setMoveTicketId(t.id), []);
  const openHistory = useCallback((mstId: string) => setHistoryMstId(mstId), []);

  const assign = useCallback(
    async (ticket: FlowTicket, mstId: string | null) => {
      setMoveTicketId(null);
      if (!canAssign) return;
      if ((ticket.assigned_to ?? null) === mstId) return;
      const ticketId = ticket.id;

      setPendingAssignments((prev) => ({ ...prev, [ticketId]: mstId }));
      setSavingTicketIds((prev) => new Set(prev).add(ticketId));

      const clear = () => {
        setPendingAssignments((prev) => {
          const next = { ...prev };
          delete next[ticketId];
          return next;
        });
        setSavingTicketIds((prev) => {
          const next = new Set(prev);
          next.delete(ticketId);
          return next;
        });
      };

      try {
        await flowMapService.assign(ticketId, mstId);
        const mstName = mstId ? data?.mstGroups.find((g) => g.mst.id === mstId)?.mst.full_name : null;
        Toast.show({
          type: 'success',
          text1: mstId ? 'Ticket assigned' : 'Moved to waitlist',
          text2: mstId ? `Assigned to ${mstName || 'MST'}.` : 'The ticket is back in the incoming feed.',
        });
        // Keep the optimistic position until the fresh board lands.
        await refetch();
        clear();
        queryClient.invalidateQueries({ queryKey: queryKeys.property.flowMap(propertyId) });
        queryClient.invalidateQueries({ queryKey: queryKeys.property.tickets(propertyId) });
        queryClient.invalidateQueries({ queryKey: queryKeys.property.ticketDetail(ticketId) });
      } catch (err) {
        clear();
        Toast.show({
          type: 'error',
          text1: 'Failed to save assignment',
          text2: err instanceof Error ? err.message : 'Reverted.',
        });
      }
    },
    [canAssign, data, refetch, propertyId]
  );

  if (isLoading && !data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error && !data) {
    const message = error.message || 'Could not load the flow map.';
    return (
      <View style={styles.center}>
        <Ionicons name="alert-circle-outline" size={40} color={colors.error} />
        <Text style={[styles.errorText, { color: colors.textSecondary }]}>{message}</Text>
        <TouchableOpacity style={[styles.retry, { backgroundColor: colors.primary }]} onPress={() => refetch()}>
          <Ionicons name="refresh" size={16} color={colors.textInverse} />
          <Text style={[styles.retryText, { color: colors.textInverse }]}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const stats = data?.stats;
  const dateLabel = formatDateLabel(selectedDate);

  return (
    <View style={{ flex: 1 }}>
      {/* Toolbar: search, date, summary */}
      <View style={[styles.toolbar, { borderBottomColor: colors.border }]}>
        <View style={styles.toolbarRow}>
          <View style={[styles.search, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <Ionicons name="search" size={16} color={colors.textTertiary} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search MST, ticket # or title"
              placeholderTextColor={colors.textTertiary}
              style={[styles.searchInput, { color: colors.textPrimary }]}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
            />
            {!!searchQuery && (
              <TouchableOpacity onPress={() => setSearchQuery('')} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            onPress={() => setShowDatePicker(true)}
            style={[styles.dateBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
            accessibilityLabel="Completed on date"
          >
            <Ionicons name="calendar-outline" size={16} color={colors.primary} />
            <Text style={[styles.dateText, { color: colors.textPrimary }]}>{dateLabel}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Text style={[styles.statLabel, { color: colors.textTertiary }]}>SUMMARY</Text>
            <Text style={[styles.statValue, { color: colors.textSecondary }]}>
              {totalCounts.A}A {totalCounts.W}W {totalCounts.C}C
            </Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
          <View style={styles.statItem}>
            <Text style={[styles.statLabel, { color: colors.textTertiary }]}>ON SHIFT</Text>
            <Text style={[styles.statValue, { color: colors.success }]}>{stats?.checkedInMsts ?? 0}</Text>
          </View>
          <View style={styles.statItem}>
            <Text style={[styles.statLabel, { color: colors.textTertiary }]}>ONLINE</Text>
            <Text style={[styles.statValue, { color: colors.info }]}>{stats?.onlineMsts ?? 0}</Text>
          </View>
          {isFetching && <ActivityIndicator size="small" color={colors.primary} style={{ marginLeft: 'auto' }} />}
        </View>
        <Text style={[styles.hint, { color: colors.textTertiary }]}>
          {canAssign
            ? 'Long-press a ticket to assign it or send it back to the waitlist. Done = completed on the selected day (IST).'
            : 'View only. Done = completed on the selected day (IST).'}
        </Text>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        keyboardShouldPersistTaps="handled"
      >
        {/* Waitlist lane */}
        <View style={[styles.waitlist, { borderBottomColor: colors.border, backgroundColor: colors.warning + '0D' }]}>
          <View style={styles.laneHeader}>
            <Ionicons name="time-outline" size={16} color={colors.warning} />
            <Text style={[styles.waitlistTitle, { color: colors.warning }]}>WAITLIST LANE</Text>
            <Text style={[styles.waitlistCount, { color: colors.textTertiary }]}>
              W:{filteredWaitlist.length} (Incoming Feed)
            </Text>
          </View>
          {filteredWaitlist.length > 0 ? (
            <View style={styles.nodeWrap}>
              {filteredWaitlist.map((t) => (
                <FlowTicketNode
                  key={t.id}
                  ticket={t}
                  isSaving={savingTicketIds.has(t.id)}
                  onPress={openDetail}
                  onLongPress={canAssign ? openMove : undefined}
                />
              ))}
            </View>
          ) : (
            <View style={[styles.clearFeed, { borderColor: colors.border }]}>
              <Ionicons name="checkmark-circle-outline" size={26} color={colors.success} />
              <Text style={[styles.clearFeedText, { color: colors.textTertiary }]}>
                {q ? 'NO MATCHES' : 'CLEAR FEED'}
              </Text>
            </View>
          )}
        </View>

        {/* Team lanes */}
        {lanes.map(({ team, groups, counts }) => (
          <View key={team.id} style={[styles.team, { borderBottomColor: colors.border }]}>
            <View style={[styles.teamHeader, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
              <View>
                <Text style={[styles.teamLabel, { color: team.color }]}>{team.label.toUpperCase()}</Text>
                <View style={styles.teamMeta}>
                  <Ionicons name="people-outline" size={12} color={colors.textTertiary} />
                  <Text style={[styles.teamMetaText, { color: colors.textTertiary }]}>{groups.length} Active</Text>
                </View>
              </View>
              <View style={styles.chips}>
                {(['A', 'W', 'C'] as const).map((z) => (
                  <View key={z} style={[styles.chip, { borderColor: ZONE_COLORS[z].bg + '55', backgroundColor: ZONE_COLORS[z].bg + '14' }]}>
                    <Text style={[styles.chipText, { color: ZONE_COLORS[z].bg }]}>
                      {counts[z]}
                      {z}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {groups.map((g) => (
              <MstLaneCard
                key={g.mst.id}
                group={g}
                savingTicketIds={savingTicketIds}
                onTicketPress={openDetail}
                onTicketLongPress={canAssign ? openMove : undefined}
                onMstPress={openHistory}
              />
            ))}

            {groups.length === 0 && (
              <View style={styles.noPersonnel}>
                <Ionicons name="alert-circle-outline" size={24} color={colors.textTertiary} />
                <Text style={[styles.noPersonnelText, { color: colors.textTertiary }]}>
                  {q ? 'NO MATCHES' : 'NO PERSONNEL'}
                </Text>
              </View>
            )}
          </View>
        ))}
      </ScrollView>

      {/* Date picker ("completed on" day) */}
      <Modal visible={showDatePicker} transparent animationType="fade" onRequestClose={() => setShowDatePicker(false)}>
        <View style={styles.dateModalRoot}>
          <Pressable style={styles.dateBackdrop} onPress={() => setShowDatePicker(false)} />
          <View style={styles.dateModalBody}>
            <CustomDatePicker
              visible={showDatePicker}
              selectedDate={selectedDate}
              onSelect={(d) => {
                setSelectedDate(d);
                setPendingAssignments({});
                setShowDatePicker(false);
              }}
              onClose={() => setShowDatePicker(false)}
              colors={Colors.dark as typeof Colors.light}
            />
            {selectedDate !== istToday() && (
              <TouchableOpacity
                style={[styles.todayBtn, { backgroundColor: colors.primary }]}
                onPress={() => {
                  setSelectedDate(istToday());
                  setShowDatePicker(false);
                }}
              >
                <Text style={[styles.retryText, { color: colors.textInverse }]}>Back to today</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      <FlowTicketDetailSheet
        visible={!!detailTicket}
        ticket={detailTicket}
        isSaving={detailTicket ? savingTicketIds.has(detailTicket.id) : false}
        onClose={() => setDetailTicketId(null)}
        onOpenFull={(id) => {
          setDetailTicketId(null);
          router.push(`/property/${propertyId}/tickets/${id}` as any);
        }}
        onMove={
          canAssign
            ? (t) => {
                setDetailTicketId(null);
                swapSheet(() => setMoveTicketId(t.id));
              }
            : undefined
        }
      />

      <MstHistorySheet
        visible={!!historyGroup}
        mst={historyGroup?.mst ?? null}
        tickets={historyGroup?.tickets ?? []}
        dateLabel={dateLabel.toUpperCase()}
        onClose={() => setHistoryMstId(null)}
        onTicketPress={(t) => {
          setHistoryMstId(null);
          swapSheet(() => setDetailTicketId(t.id));
        }}
      />

      {canAssign && (
        <AssignTargetSheet
          visible={!!moveTicket}
          ticket={moveTicket}
          mstGroups={derived?.mstGroups ?? []}
          onClose={() => setMoveTicketId(null)}
          onSelect={(t, mstId) => {
            void assign(t, mstId);
          }}
        />
      )}
    </View>
  );
}

export default MstLanesView;

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  errorText: { fontSize: 14, textAlign: 'center' },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  retryText: { fontSize: 14, fontWeight: '800' },
  toolbar: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, borderBottomWidth: 1, gap: 8 },
  toolbarRow: { flexDirection: 'row', gap: 8 },
  search: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 40,
  },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
  dateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 40,
  },
  dateText: { fontSize: 13, fontWeight: '700' },
  statsRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  statItem: {},
  statLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  statValue: { fontSize: 14, fontWeight: '900' },
  statDivider: { width: 1, height: 24 },
  hint: { fontSize: 10 },
  waitlist: { padding: 16, borderBottomWidth: 1 },
  laneHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  waitlistTitle: { fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
  waitlistCount: { fontSize: 10, fontWeight: '700', marginLeft: 4 },
  nodeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  clearFeed: {
    height: 90,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    opacity: 0.7,
  },
  clearFeedText: { fontSize: 10, fontWeight: '900', letterSpacing: 1.5 },
  team: { borderBottomWidth: 1 },
  teamHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  teamLabel: { fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
  teamMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  teamMetaText: { fontSize: 10, fontWeight: '700' },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2, minWidth: 32, alignItems: 'center' },
  chipText: { fontSize: 10, fontWeight: '900' },
  noPersonnel: { alignItems: 'center', paddingVertical: 24, gap: 4, opacity: 0.6 },
  noPersonnelText: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  dateModalRoot: { flex: 1, justifyContent: 'center', padding: 16 },
  dateBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)' },
  dateModalBody: { gap: 10 },
  todayBtn: { alignItems: 'center', paddingVertical: 12, borderRadius: 12 },
});
