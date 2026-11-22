import React, { memo } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { FlowTicket } from '@/services/flowMapService';
import { ZONE_COLORS, initialsOf, shortTicketId, zoneOf } from './flowUtils';

interface Props {
  ticket: FlowTicket;
  assignedToName?: string | null;
  isSaving?: boolean;
  /** Tap: open the detail sheet. */
  onPress: (ticket: FlowTicket) => void;
  /** Long press: move / assign (only passed when the viewer may assign). */
  onLongPress?: (ticket: FlowTicket) => void;
}

/**
 * Status-coloured ticket box, like web TicketNode: zone letter (A/W/C), assignee
 * initials and the short ticket number. Long press replaces web's drag.
 */
function FlowTicketNodeImpl({ ticket, assignedToName, isSaving, onPress, onLongPress }: Props) {
  const zone = zoneOf(ticket.status) ?? 'W';
  const palette = ZONE_COLORS[zone];
  const initials = initialsOf(assignedToName);

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      disabled={isSaving}
      onPress={() => onPress(ticket)}
      onLongPress={onLongPress ? () => onLongPress(ticket) : undefined}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityLabel={`Ticket ${shortTicketId(ticket)}: ${ticket.title}`}
      style={[styles.node, { backgroundColor: palette.bg, opacity: isSaving ? 0.6 : 1 }]}
    >
      {isSaving ? (
        <ActivityIndicator size="small" color={palette.text} />
      ) : (
        <View style={styles.row}>
          <Text style={[styles.symbol, { color: palette.text }]}>{zone}</Text>
          {!!initials && (
            <Text style={[styles.initials, { color: palette.text }]}>{initials}</Text>
          )}
        </View>
      )}
      <Text style={[styles.shortId, { color: palette.text }]}>#{shortTicketId(ticket)}</Text>
    </TouchableOpacity>
  );
}

export const FlowTicketNode = memo(FlowTicketNodeImpl);
export default FlowTicketNode;

const styles = StyleSheet.create({
  node: {
    width: 72,
    height: 44,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  symbol: {
    fontFamily: 'Urbanist-Bold', fontSize: 14,
  },
  initials: {
    fontFamily: 'Urbanist-Bold', fontSize: 10,
    backgroundColor: 'rgba(0,0,0,0.12)',
    paddingHorizontal: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  shortId: {
    fontFamily: 'Urbanist-Bold', fontSize: 10,
    opacity: 0.85,
    marginTop: 1,
  },
});
