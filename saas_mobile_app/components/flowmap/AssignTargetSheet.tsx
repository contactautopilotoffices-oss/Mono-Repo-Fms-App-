import React, { useMemo, useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import type { FlowMstGroup, FlowTicket } from '@/services/flowMapService';
import FlowSheet from './FlowSheet';
import { TEAM_CONFIG, shortTicketId, teamLaneOf } from './flowUtils';

interface Props {
  visible: boolean;
  ticket: FlowTicket | null;
  mstGroups: FlowMstGroup[];
  onClose: () => void;
  /** null = back to the waitlist (web: drop on the Waitlist lane). */
  onSelect: (ticket: FlowTicket, mstId: string | null) => void;
}

/**
 * Tap-to-move target picker: the mobile stand-in for web's drag onto an MST lane or
 * the Waitlist lane. MSTs are grouped by the same team lanes, with shift / online
 * state and current load.
 */
export function AssignTargetSheet({ visible, ticket: ticketProp, mstGroups, onClose, onSelect }: Props) {
  const { colors } = useTheme();
  // Keep the last ticket so the sheet can slide out with its content.
  const lastTicket = useRef(ticketProp);
  if (ticketProp) lastTicket.current = ticketProp;
  const ticket = ticketProp ?? lastTicket.current;

  const lanes = useMemo(
    () =>
      TEAM_CONFIG.map((team) => ({
        team,
        groups: mstGroups.filter((g) => teamLaneOf(g.mst.team) === team.id),
      })).filter((l) => l.groups.length > 0),
    [mstGroups]
  );

  if (!ticket) return null;
  const currentMstId = ticket.assigned_to ?? null;

  return (
    <FlowSheet visible={visible} onClose={onClose} subtitle={`MOVE T-${shortTicketId(ticket)}`} title={ticket.title}>
      <TouchableOpacity
        disabled={currentMstId === null}
        onPress={() => onSelect(ticket, null)}
        style={[
          styles.row,
          { borderColor: colors.warning + '55', opacity: currentMstId === null ? 0.4 : 1 },
        ]}
      >
        <Ionicons name="time-outline" size={18} color={colors.warning} />
        <View style={styles.rowText}>
          <Text style={[styles.name, { color: colors.textPrimary }]}>Waitlist lane</Text>
          <Text style={[styles.meta, { color: colors.textTertiary }]}>
            {currentMstId === null ? 'Already in the waitlist' : 'Unassign and return to the incoming feed'}
          </Text>
        </View>
      </TouchableOpacity>

      {lanes.length === 0 && (
        <Text style={[styles.empty, { color: colors.textTertiary }]}>No MSTs are set up for this property.</Text>
      )}

      {lanes.map(({ team, groups }) => (
        <View key={team.id}>
          <Text style={[styles.teamLabel, { color: team.color }]}>{team.label.toUpperCase()}</Text>
          {groups.map((g) => {
            const isCurrent = g.mst.id === currentMstId;
            const onShift = g.mst.is_checked_in !== false;
            const online = g.mst.online_status === 'online';
            const active = g.tickets.filter((t) => ['assigned', 'in_progress'].includes((t.status || '').toLowerCase())).length;
            return (
              <TouchableOpacity
                key={g.mst.id}
                disabled={isCurrent}
                onPress={() => onSelect(ticket, g.mst.id)}
                style={[styles.row, { borderColor: colors.border, opacity: isCurrent ? 0.4 : onShift ? 1 : 0.65 }]}
              >
                <View style={[styles.dot, { backgroundColor: onShift && online ? '#34C759' : '#6B7280' }]} />
                <View style={styles.rowText}>
                  <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
                    {g.mst.full_name || 'MST'}
                    {isCurrent ? '  (current)' : ''}
                  </Text>
                  <Text style={[styles.meta, { color: colors.textTertiary }]}>
                    {onShift ? (online ? 'On shift · online' : 'On shift · offline') : 'Off shift'} · {active} active
                  </Text>
                </View>
                {!isCurrent && <Ionicons name="arrow-forward" size={16} color={colors.textTertiary} />}
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </FlowSheet>
  );
}

export default AssignTargetSheet;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  rowText: { flex: 1, minWidth: 0 },
  name: { fontFamily: 'Urbanist-Bold', fontSize: 14 },
  meta: { fontFamily: 'Urbanist-Regular', fontSize: 11, marginTop: 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  teamLabel: { fontFamily: 'Urbanist-Bold', fontSize: 11, letterSpacing: 1, marginBottom: 8, marginTop: 4 },
  empty: { fontFamily: 'Urbanist-Regular', fontSize: 13, textAlign: 'center', paddingVertical: 12 },
});
