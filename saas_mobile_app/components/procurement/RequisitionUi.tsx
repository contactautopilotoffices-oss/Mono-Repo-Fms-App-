// @ts-nocheck
/**
 * Shared UI bits for the Monthly Requisitions tab and its modals.
 * Colours follow app/property/[propertyId]/procurement/index.tsx (accent #7CB9A8).
 */
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, ActivityIndicator, Platform, KeyboardAvoidingView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import { Alert } from 'react-native';

export const ACCENT = '#7CB9A8';

export function usePalette(isDark: boolean) {
  return {
    isDark,
    text: isDark ? '#F1F5F9' : '#0F172A',
    subtext: isDark ? '#94A3B8' : '#64748B',
    card: isDark ? 'rgba(30,41,59,0.5)' : '#FFFFFF',
    border: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)',
    bg: isDark ? '#0A0D14' : '#F8FAFC',
    sheet: isDark ? '#111827' : '#FFFFFF',
    input: isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9',
    muted: isDark ? '#475569' : '#E2E8F0',
  };
}

export const formatINR = (n: number | string | null | undefined) =>
  `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function statusLabel(status: string) {
  if (status === 'ordered') return 'PO Issued';
  if (status === 'pending_approval') return 'Pending Approval';
  return String(status || '').replace(/_/g, ' ');
}

export function statusColor(status: string): string {
  switch (status) {
    case 'approved': return '#10B981';
    case 'ordered': return '#64748B';
    case 'rejected': return '#F43F5E';
    case 'pending_approval': return '#0EA5E9';
    default: return '#F59E0B';
  }
}

export function StatusBadge({ status }: { status: string }) {
  const c = statusColor(status);
  return (
    <View style={[ui.badge, { backgroundColor: c + '22', borderColor: c + '55' }]}>
      <View style={[ui.dot, { backgroundColor: c }]} />
      <Text style={[ui.badgeText, { color: c }]}>{statusLabel(status)}</Text>
    </View>
  );
}

/** Same as web requisition-approval.mjs siteEstimatedAmount, but never throws in the UI. */
export function siteEstimate(req: any): number {
  let notes: any = {};
  try {
    notes = typeof req?.notes === 'string' && req.notes.trim().startsWith('{') ? JSON.parse(req.notes) : (req?.notes && typeof req.notes === 'object' ? req.notes : {});
  } catch {
    notes = {};
  }
  const amount = Number(notes.total_estimated_amount ?? req?.total_estimated_amount ?? 0);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) / 100 : 0;
}

export function Btn({ label, icon, onPress, color = ACCENT, outline, disabled, loading, small, style }: any) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
      style={[
        ui.btn,
        small && ui.btnSmall,
        outline ? { borderWidth: 1, borderColor: color, backgroundColor: 'transparent' } : { backgroundColor: color },
        (disabled || loading) && { opacity: 0.5 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={outline ? color : '#FFF'} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={small ? 14 : 16} color={outline ? color : '#FFF'} style={{ marginRight: label ? 6 : 0 }} /> : null}
          {label ? <Text style={[ui.btnText, small && { fontSize: 12 }, { color: outline ? color : '#FFF' }]}>{label}</Text> : null}
        </>
      )}
    </TouchableOpacity>
  );
}

export function Chip({ label, active, onPress, palette }: any) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[ui.chip, { borderColor: active ? ACCENT : palette.border, backgroundColor: active ? ACCENT + '22' : 'transparent' }]}
    >
      <Text style={[ui.chipText, { color: active ? ACCENT : palette.subtext }]}>{label}</Text>
    </TouchableOpacity>
  );
}

/** Full-height bottom sheet modal with a header and close button. */
export function SheetModal({ visible, title, subtitle, onClose, palette, children, footer }: any) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={ui.overlay}>
        <View style={[ui.sheet, { backgroundColor: palette.sheet, borderColor: palette.border }]}>
          <View style={[ui.sheetHeader, { borderBottomColor: palette.border }]}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[ui.sheetTitle, { color: palette.text }]} numberOfLines={2}>{title}</Text>
              {subtitle ? <Text style={[ui.sheetSub, { color: palette.subtext }]} numberOfLines={2}>{subtitle}</Text> : null}
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={24} color={palette.subtext} />
            </TouchableOpacity>
          </View>
          <View style={{ flex: 1 }}>{children}</View>
          {footer ? <View style={[ui.sheetFooter, { borderTopColor: palette.border }]}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export async function shareFile(uri: string, mimeType: string, title: string) {
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType,
      dialogTitle: title,
      UTI: mimeType.includes('spreadsheet') ? 'org.openxmlformats.spreadsheetml.sheet' : undefined,
    });
  } else {
    Alert.alert('Saved', `Saved as ${title}`);
  }
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const ui = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, alignSelf: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  badgeText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10 },
  btnSmall: { paddingVertical: 7, paddingHorizontal: 10, borderRadius: 8 },
  btnText: { fontWeight: '700', fontSize: 13 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, marginRight: 8 },
  chipText: { fontSize: 12, fontWeight: '700' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { height: '92%', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, overflow: 'hidden' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', padding: 18, borderBottomWidth: 1 },
  sheetTitle: { fontSize: 17, fontWeight: '800' },
  sheetSub: { fontSize: 12, marginTop: 2 },
  sheetFooter: { padding: 14, borderTopWidth: 1, flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 6, marginTop: 12 },
  input: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  card: { padding: 14, borderRadius: 16, borderWidth: 1, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center' },
  errorBox: { padding: 12, borderRadius: 10, backgroundColor: 'rgba(244,63,94,0.12)', marginBottom: 10 },
  errorText: { color: '#F43F5E', fontSize: 13, fontWeight: '600' },
});
