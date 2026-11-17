/**
 * Small shared pieces for the Petty Cash screens (theme-aware, light + dark).
 *
 *   <StatusPill status="paid" />
 *   <PcField label="Amount (₹)" value={v} onChangeText={setV} keyboardType="decimal-pad" />
 *   <ChipRow options={['Cash','UPI']} value={mode} onChange={setMode} />
 *   <PcButton label="Confirm" onPress={...} tone="primary" busy={saving} />
 *   <PcCard>…</PcCard>
 */
import React from 'react';
import { View, Text, TextInput, StyleSheet, ScrollView, ActivityIndicator, type TextInputProps, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import PressableScale from '@/components/ui/PressableScale';
import { PC_STATUS_META } from '@/services/pettyCashService';

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const meta = PC_STATUS_META[status] || { label: status, color: '#6B7280', bg: 'rgba(107,114,128,0.15)' };
  return (
    <View style={[styles.pill, { backgroundColor: meta.bg }]}>
      <Text style={[styles.pillText, { color: meta.color }]} numberOfLines={1}>
        {label || meta.label}
      </Text>
    </View>
  );
}

export function PcCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>{children}</View>;
}

export function PcLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  const { colors } = useTheme();
  return (
    <Text style={[styles.label, { color: colors.textSecondary }]}>
      {children}
      {required ? <Text style={{ color: colors.error }}> *</Text> : null}
    </Text>
  );
}

export function PcField({ label, required, hint, style, ...input }: TextInputProps & { label: string; required?: boolean; hint?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.fieldWrap}>
      <PcLabel required={required}>{label}</PcLabel>
      <TextInput
        placeholderTextColor={colors.textTertiary}
        {...input}
        style={[
          styles.input,
          { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.background },
          input.multiline ? { minHeight: 72, textAlignVertical: 'top' } : null,
          style,
        ]}
      />
      {hint ? <Text style={[styles.hint, { color: colors.textTertiary }]}>{hint}</Text> : null}
    </View>
  );
}

export function ChipRow<T extends string>({
  options,
  value,
  onChange,
  labels,
  disabled,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  labels?: Partial<Record<T, string>>;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
      {options.map((opt) => {
        const active = opt === value;
        return (
          <PressableScale
            key={opt}
            haptic="select"
            disabled={disabled}
            onPress={() => onChange(opt)}
            style={[
              styles.chip,
              active
                ? { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill }
                : { backgroundColor: colors.background, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.chipText, { color: active ? '#FFFFFF' : colors.textPrimary }]}>{labels?.[opt] || opt}</Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

type Tone = 'primary' | 'secondary' | 'danger' | 'warning';

export function PcButton({
  label,
  onPress,
  tone = 'primary',
  disabled,
  busy,
  icon,
  style,
  compact,
}: {
  label: string;
  onPress: () => void;
  tone?: Tone;
  disabled?: boolean;
  busy?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}) {
  const { colors } = useTheme();
  const filled = tone === 'primary';
  const fg = filled ? '#FFFFFF' : tone === 'danger' ? colors.error : tone === 'warning' ? colors.warning : colors.primary;
  const bg = filled ? colors.primaryFill : colors.surface;
  const border = filled ? colors.primaryFill : tone === 'danger' ? colors.error : tone === 'warning' ? colors.warning : colors.border;
  return (
    <PressableScale
      haptic="tap"
      disabled={disabled || busy}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.button,
        compact && styles.buttonCompact,
        { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.45 : 1 },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <Ionicons name={icon} size={compact ? 15 : 17} color={fg} />
      ) : null}
      <Text style={[styles.buttonText, compact && { fontSize: 12 }, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

export function PcNotice({ text, tone = 'info' }: { text: string; tone?: 'info' | 'warning' | 'error' | 'success' }) {
  const { colors } = useTheme();
  const c = tone === 'error' ? colors.error : tone === 'warning' ? colors.warning : tone === 'success' ? colors.success : colors.info;
  const icon = tone === 'error' ? 'alert-circle' : tone === 'warning' ? 'warning' : tone === 'success' ? 'checkmark-circle' : 'information-circle';
  return (
    <View style={[styles.notice, { borderColor: c, backgroundColor: `${c}14` }]} accessibilityRole={tone === 'error' ? 'alert' : undefined}>
      <Ionicons name={icon as any} size={16} color={c} />
      <Text style={[styles.noticeText, { color: colors.textPrimary }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start', maxWidth: 200 },
  pillText: { fontSize: 11, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 18, padding: 14, marginBottom: 12 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', marginBottom: 6 },
  fieldWrap: { marginBottom: 12 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  hint: { fontSize: 11, marginTop: 4 },
  chipRow: { gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  chipText: { fontSize: 13, fontWeight: '600' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 16,
    minHeight: 46,
  },
  buttonCompact: { minHeight: 36, paddingHorizontal: 10, borderRadius: 10 },
  buttonText: { fontSize: 14, fontWeight: '700' },
  notice: { flexDirection: 'row', gap: 8, borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 12, alignItems: 'flex-start' },
  noticeText: { flex: 1, fontSize: 13, lineHeight: 18 },
});
