import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface TicketActionsSheetProps {
  visible: boolean;
  isDark: boolean;
  ticketNumber?: string | null;
  title?: string | null;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * Bottom sheet opened from a list card's overflow button or long-press.
 * Mobile counterpart of the Edit / Delete icons on web's ticket cards
 * (TicketsView → TicketCard onEdit / onDelete).
 */
export default function TicketActionsSheet({
  visible, isDark, ticketNumber, title, canEdit, canDelete,
  onClose, onView, onEdit, onDelete,
}: TicketActionsSheetProps) {
  const textPrimary = isDark ? '#F0F4F8' : '#1A2332';
  const textSecondary = isDark ? '#A0AEC0' : '#64748B';
  const divider = isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9';

  const Row = ({ icon, label, color, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; color: string; onPress: () => void }) => (
    <TouchableOpacity style={[styles.row, { borderBottomColor: divider }]} onPress={onPress} activeOpacity={0.7}>
      <View style={[styles.rowIcon, { backgroundColor: `${color}1F` }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <Text style={[styles.rowText, { color: color === '#EF4444' ? color : textPrimary }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={textSecondary} />
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: isDark ? '#1E2633' : '#FFF' }]}>
          <View style={[styles.handle, { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' }]} />
          {!!ticketNumber && <Text style={[styles.ticketNumber, { color: textSecondary }]}>{ticketNumber}</Text>}
          {!!title && <Text style={[styles.title, { color: textPrimary }]} numberOfLines={2}>{title}</Text>}

          <View style={{ marginTop: 12 }}>
            <Row icon="open-outline" label="View details" color="#7CB9A8" onPress={onView} />
            {canEdit && <Row icon="create-outline" label="Edit request" color="#3B82F6" onPress={onEdit} />}
            {canDelete && <Row icon="trash-outline" label="Delete request" color="#EF4444" onPress={onDelete} />}
          </View>

          <TouchableOpacity
            style={[styles.cancelBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9' }]}
            onPress={onClose}
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 34,
  },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  ticketNumber: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  title: { fontSize: 16, fontWeight: '800', marginTop: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  rowIcon: { width: 34, height: 34, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  rowText: { flex: 1, fontSize: 15, fontWeight: '700' },
  cancelBtn: { marginTop: 16, paddingVertical: 12, alignItems: 'center', borderRadius: 12 },
  cancelText: { color: '#64748B', fontWeight: '700', fontSize: 14 },
});
