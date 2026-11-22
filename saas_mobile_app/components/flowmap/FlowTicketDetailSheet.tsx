import React, { useRef } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import type { FlowTicket } from '@/services/flowMapService';
import FlowSheet from './FlowSheet';
import { formatDateTime, shortTicketId } from './flowUtils';

interface Props {
  visible: boolean;
  ticket: FlowTicket | null;
  onClose: () => void;
  onOpenFull: (ticketId: string) => void;
  /** Only passed when the viewer may assign. */
  onMove?: (ticket: FlowTicket) => void;
  isSaving?: boolean;
}

/**
 * In-place ticket detail, like web TicketDetailPanel: status, priority, issue info,
 * ownership and the Created / Assigned / Accepted / Resolved timeline. Adds a link to
 * the full ticket screen and, for assigners, the move action.
 */
export function FlowTicketDetailSheet({ visible, ticket: ticketProp, onClose, onOpenFull, onMove, isSaving }: Props) {
  const { colors } = useTheme();
  // Keep the last ticket so the sheet can slide out with its content.
  const lastTicket = useRef(ticketProp);
  if (ticketProp) lastTicket.current = ticketProp;
  const ticket = ticketProp ?? lastTicket.current;
  if (!ticket) return null;

  const timeline: { label: string; time?: string | null; icon: keyof typeof Ionicons.glyphMap; color: string }[] = [
    { label: 'Created', time: ticket.created_at, icon: 'calendar-outline', color: colors.info },
    { label: 'Assigned', time: ticket.assigned_at, icon: 'person-outline', color: colors.warning },
    { label: 'Accepted', time: ticket.accepted_at, icon: 'shield-checkmark-outline', color: colors.success },
    { label: 'Resolved', time: ticket.resolved_at, icon: 'checkmark-done-outline', color: colors.secondary },
  ];

  const status = (ticket.status || '').replace(/_/g, ' ');

  return (
    <FlowSheet
      visible={visible}
      onClose={onClose}
      subtitle={`T-${shortTicketId(ticket)}`}
      title="Ticket Details"
      footer={
        <>
          {onMove && (
            <TouchableOpacity
              style={[styles.btn, { borderColor: colors.primary }]}
              disabled={isSaving}
              onPress={() => onMove(ticket)}
            >
              <Ionicons name="swap-horizontal" size={16} color={colors.primary} />
              <Text style={[styles.btnText, { color: colors.primary }]}>
                {ticket.assigned_to ? 'Reassign / move to waitlist' : 'Assign to MST'}
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: colors.primary, borderColor: colors.primary }]}
            onPress={() => onOpenFull(ticket.id)}
          >
            <Ionicons name="open-outline" size={16} color={colors.textInverse} />
            <Text style={[styles.btnText, { color: colors.textInverse }]}>Open full ticket</Text>
          </TouchableOpacity>
        </>
      }
    >
      <View style={styles.row}>
        <View style={[styles.box, { borderColor: colors.border, backgroundColor: colors.surfaceElevated }]}>
          <Text style={[styles.boxLabel, { color: colors.textTertiary }]}>STATUS</Text>
          <Text style={[styles.boxValue, { color: colors.textPrimary }]}>{status || '—'}</Text>
        </View>
        <View style={[styles.box, { borderColor: colors.border, backgroundColor: colors.surfaceElevated }]}>
          <Text style={[styles.boxLabel, { color: colors.textTertiary }]}>PRIORITY</Text>
          <Text style={[styles.boxValue, { color: colors.textPrimary }]}>{ticket.priority || '—'}</Text>
        </View>
      </View>

      <View>
        <Text style={[styles.section, { color: colors.textPrimary }]}>Issue Info</Text>
        <View style={[styles.panel, { borderColor: colors.border, backgroundColor: colors.surfaceElevated }]}>
          <Text style={[styles.issueTitle, { color: colors.textPrimary }]}>{ticket.title}</Text>
          {!!ticket.description && (
            <Text style={[styles.issueDesc, { color: colors.textSecondary }]}>{ticket.description}</Text>
          )}
        </View>
      </View>

      {ticket.mst && (
        <View>
          <Text style={[styles.section, { color: colors.textPrimary }]}>Ownership</Text>
          <View style={[styles.panel, styles.owner, { borderColor: colors.border, backgroundColor: colors.surfaceElevated }]}>
            {ticket.mst.user_photo_url ? (
              <Image source={{ uri: ticket.mst.user_photo_url }} style={styles.ownerAvatar} cachePolicy="memory-disk" transition={150} />
            ) : (
              <View style={[styles.ownerAvatar, styles.ownerFallback, { backgroundColor: colors.primary + '22' }]}>
                <Ionicons name="person" size={20} color={colors.primary} />
              </View>
            )}
            <View>
              <Text style={[styles.ownerName, { color: colors.textPrimary }]}>{ticket.mst.full_name || '—'}</Text>
              {!!ticket.mst.team && (
                <Text style={[styles.ownerTeam, { color: colors.textTertiary }]}>{ticket.mst.team.toUpperCase()}</Text>
              )}
            </View>
          </View>
        </View>
      )}

      <View>
        <Text style={[styles.section, { color: colors.textPrimary }]}>Process Timeline</Text>
        {timeline.map((step) => (
          <View key={step.label} style={styles.step}>
            <View style={[styles.stepIcon, { borderColor: colors.border }]}>
              <Ionicons name={step.icon} size={15} color={step.color} />
            </View>
            <View>
              <Text style={[styles.stepLabel, { color: colors.textPrimary }]}>{step.label}</Text>
              <Text style={[styles.stepTime, { color: colors.textTertiary }]}>{formatDateTime(step.time)}</Text>
            </View>
          </View>
        ))}
      </View>
    </FlowSheet>
  );
}

export default FlowTicketDetailSheet;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  box: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 12 },
  boxLabel: { fontFamily: 'Urbanist-Bold', fontSize: 10, letterSpacing: 1, marginBottom: 4 },
  boxValue: { fontFamily: 'Urbanist-Bold', fontSize: 14, textTransform: 'capitalize' },
  section: { fontFamily: 'Urbanist-Bold', fontSize: 13, marginBottom: 8 },
  panel: { borderWidth: 1, borderRadius: 12, padding: 14 },
  issueTitle: { fontFamily: 'Urbanist-Bold', fontSize: 15, marginBottom: 6 },
  issueDesc: { fontFamily: 'Urbanist-Regular', fontSize: 13, lineHeight: 19 },
  owner: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ownerAvatar: { width: 44, height: 44, borderRadius: 22 },
  ownerFallback: { alignItems: 'center', justifyContent: 'center' },
  ownerName: { fontFamily: 'Urbanist-Bold', fontSize: 15 },
  ownerTeam: { fontFamily: 'Urbanist-Bold', fontSize: 10, letterSpacing: 0.5, marginTop: 2 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  stepIcon: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  stepLabel: { fontFamily: 'Urbanist-Bold', fontSize: 12 },
  stepTime: { fontFamily: 'Urbanist-Regular', fontSize: 11, marginTop: 1 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
  },
  btnText: { fontFamily: 'Urbanist-Bold', fontSize: 14 },
});
