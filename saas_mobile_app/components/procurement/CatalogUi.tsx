// @ts-nocheck
/**
 * Small shared UI pieces for the procurement Manage Items / Monthly Feedback / Settings tabs.
 * Colours follow app/property/[propertyId]/procurement/index.tsx (accent #7CB9A8).
 */
import React from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';

export const ACCENT = '#7CB9A8';
export const DANGER = '#F43F5E';
export const WARN = '#F59E0B';
export const SUCCESS = '#10B981';
export const INFO = '#3B82F6';

export function usePalette() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  return {
    isDark,
    text: isDark ? '#FFFFFF' : '#0F172A',
    subtext: isDark ? '#94A3B8' : '#64748B',
    muted: isDark ? '#64748B' : '#94A3B8',
    card: isDark ? 'rgba(30,41,59,0.5)' : '#FFFFFF',
    border: isDark ? 'rgba(255,255,255,0.1)' : '#E2E8F0',
    input: isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9',
    sheet: isDark ? '#0F172A' : '#FFFFFF',
    backdrop: 'rgba(0,0,0,0.55)',
  };
}

export function Chip({ label, active, onPress, color = ACCENT, disabled, icon, small }: any) {
  const p = usePalette();
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
      style={[
        ui.chip,
        small && { paddingVertical: 5, paddingHorizontal: 10 },
        {
          backgroundColor: active ? color : p.input,
          borderColor: active ? color : p.border,
          opacity: disabled ? 0.6 : 1,
        },
      ]}
    >
      {icon ? <Ionicons name={icon} size={12} color={active ? '#FFF' : p.subtext} style={{ marginRight: 4 }} /> : null}
      <Text style={[ui.chipText, { color: active ? '#FFF' : p.subtext }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Field({ label, hint, style, multiline, ...props }: any) {
  const p = usePalette();
  return (
    <View style={[{ marginBottom: 12 }, style]}>
      {label ? <Text style={[ui.label, { color: p.subtext }]}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={p.muted}
        multiline={multiline}
        style={[
          ui.input,
          { backgroundColor: p.input, borderColor: p.border, color: p.text },
          multiline && { minHeight: 80, textAlignVertical: 'top' },
        ]}
        {...props}
      />
      {hint ? <Text style={[ui.hint, { color: p.muted }]}>{hint}</Text> : null}
    </View>
  );
}

export function Btn({ label, onPress, color = ACCENT, outline, disabled, loading, icon, style }: any) {
  const p = usePalette();
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.85}
      style={[
        ui.btn,
        outline
          ? { backgroundColor: 'transparent', borderWidth: 1, borderColor: color }
          : { backgroundColor: color },
        (disabled || loading) && { opacity: 0.55 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={outline ? color : '#FFF'} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={15} color={outline ? color : '#FFF'} style={{ marginRight: 6 }} /> : null}
          <Text style={[ui.btnText, { color: outline ? color : '#FFF' }]}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

/** Bottom-sheet style modal with a title bar and scrollable body. */
export function Sheet({ visible, title, subtitle, onClose, children, footer, scroll = true }: any) {
  const p = usePalette();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={[ui.backdrop, { backgroundColor: p.backdrop }]}>
          <View style={[ui.sheet, { backgroundColor: p.sheet, borderColor: p.border }]}>
            <View style={[ui.sheetHeader, { borderBottomColor: p.border }]}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={[ui.sheetTitle, { color: p.text }]} numberOfLines={2}>{title}</Text>
                {subtitle ? <Text style={[ui.hint, { color: p.subtext, marginTop: 2 }]}>{subtitle}</Text> : null}
              </View>
              <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={24} color={p.subtext} />
              </TouchableOpacity>
            </View>
            {scroll ? (
              <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
                {children}
              </ScrollView>
            ) : (
              <View style={{ flex: 1 }}>{children}</View>
            )}
            {footer ? <View style={[ui.sheetFooter, { borderTopColor: p.border }]}>{footer}</View> : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Banner({ text, kind = 'error', onClose }: any) {
  if (!text) return null;
  const color = kind === 'success' ? SUCCESS : kind === 'warn' ? WARN : DANGER;
  return (
    <View style={[ui.banner, { borderColor: color, backgroundColor: color + '1A' }]}>
      <Ionicons
        name={kind === 'success' ? 'checkmark-circle' : 'alert-circle'}
        size={16}
        color={color}
        style={{ marginRight: 8 }}
      />
      <Text style={{ color, flex: 1, fontSize: 12, fontWeight: '600' }}>{text}</Text>
      {onClose ? (
        <TouchableOpacity onPress={onClose}>
          <Ionicons name="close" size={16} color={color} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export const ui = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    marginRight: 8,
    marginBottom: 8,
  },
  chipText: { fontSize: 11, fontWeight: '700' },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginBottom: 6, textTransform: 'uppercase' },
  hint: { fontSize: 11, marginTop: 4 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  btnText: { fontSize: 13, fontWeight: '800' },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '92%', minHeight: '40%', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  sheetTitle: { fontSize: 17, fontWeight: '800' },
  sheetFooter: { padding: 16, borderTopWidth: 1, flexDirection: 'row', gap: 10 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  sectionTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
});
