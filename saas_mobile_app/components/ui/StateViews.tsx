/**
 * StateViews — themed empty / error / loading states for lists and screens.
 * (Promoted from components/ppm/mobile/ui.tsx EmptyState/Loading, now themed.)
 *
 * EmptyState   { icon?, title, message?, actionLabel?, onAction?, style?, compact? }
 *   icon: Ionicons name or a ReactNode. Use when the request SUCCEEDED with no rows.
 * ErrorState   { error?, message?, fallback?, onRetry?, retrying?, title?, style?, compact? }
 *   Shows friendlyError(error, fallback) (or `message`) + a Retry button.
 *   Use when the request FAILED — never show an EmptyState for a failed load.
 * LoadingState { variant? ('list'|'cards'|'detail'), count? (5), style? }
 *   Skeleton rows; use for a first load (no cached data). Keep cached data
 *   on screen during background refetch instead of swapping to this.
 *
 * Usage:
 *   import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
 *   if (q.isLoading && !q.data) return <LoadingState />;
 *   if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={q.refetch} retrying={q.isFetching} />;
 *   ListEmptyComponent={<EmptyState icon="ticket-outline" title="No open tickets" message="New requests show up here." />}
 * Note: ui/index.tsx already exports a different (web-compat) EmptyState/ErrorState —
 * import these from '@/components/ui/StateViews' explicitly.
 */
import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import { friendlyError } from '@/lib/errors';
import PressableScale from './PressableScale';
import Skeleton, { useSkeletonColors } from './Skeleton';

type IconProp = keyof typeof Ionicons.glyphMap | React.ReactNode;

function renderIcon(icon: IconProp | undefined, color: string, bg: string) {
  if (!icon) return null;
  if (typeof icon === 'string') {
    return (
      <View style={[styles.iconCircle, { backgroundColor: bg }]}>
        <Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={26} color={color} />
      </View>
    );
  }
  return icon;
}

function ActionButton({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      disabled={busy}
      accessibilityLabel={label}
      style={[styles.button, { backgroundColor: colors.primaryFill }]}
    >
      {busy ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        <Text style={styles.buttonText}>{label}</Text>
      )}
    </PressableScale>
  );
}

export interface EmptyStateProps {
  icon?: IconProp;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}

export function EmptyState({ icon, title, message, actionLabel, onAction, style, compact }: EmptyStateProps) {
  const { colors, isDark } = useTheme();
  return (
    <View style={[styles.wrap, compact && styles.compact, style]} accessibilityRole="summary">
      {renderIcon(icon, colors.textTertiary, isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)')}
      <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
      {message ? <Text style={[styles.message, { color: colors.textSecondary }]}>{message}</Text> : null}
      {actionLabel && onAction ? <ActionButton label={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

export interface ErrorStateProps {
  error?: unknown;
  message?: string;
  fallback?: string;
  title?: string;
  onRetry?: () => void;
  retrying?: boolean;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}

export function ErrorState({
  error,
  message,
  fallback = "We couldn't load this. Please try again.",
  title = "Couldn't load",
  onRetry,
  retrying,
  style,
  compact,
}: ErrorStateProps) {
  const { colors } = useTheme();
  const text = message ?? friendlyError(error, fallback);
  return (
    <View style={[styles.wrap, compact && styles.compact, style]} accessibilityRole="alert">
      {renderIcon('cloud-offline-outline', colors.error, colors.error + '1A')}
      <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.message, { color: colors.textSecondary }]}>{text}</Text>
      {onRetry ? <ActionButton label="Retry" onPress={onRetry} busy={retrying} /> : null}
    </View>
  );
}

export interface LoadingStateProps {
  variant?: 'list' | 'cards' | 'detail';
  count?: number;
  style?: StyleProp<ViewStyle>;
}

export function LoadingState({ variant = 'list', count = 5, style }: LoadingStateProps) {
  const { card } = useSkeletonColors();
  const rows = Array.from({ length: count });

  if (variant === 'detail') {
    return (
      <View style={[styles.loadingWrap, style]} accessibilityLabel="Loading" accessibilityRole="progressbar">
        <Skeleton height={180} borderRadius={16} />
        <Skeleton height={22} width="60%" style={{ marginTop: 16 }} />
        <Skeleton height={14} width="40%" style={{ marginTop: 8 }} />
        <Skeleton height={14} width="92%" style={{ marginTop: 24 }} />
        <Skeleton height={14} width="86%" style={{ marginTop: 8 }} />
        <Skeleton height={14} width="90%" style={{ marginTop: 8 }} />
      </View>
    );
  }

  return (
    <View style={[styles.loadingWrap, style]} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {rows.map((_, i) =>
        variant === 'cards' ? (
          <View key={i} style={[styles.cardRow, { backgroundColor: card }]}>
            <Skeleton height={16} width="55%" />
            <Skeleton height={12} width="85%" style={{ marginTop: 10 }} />
            <View style={styles.inline}>
              <Skeleton height={22} width={70} borderRadius={11} />
              <Skeleton height={22} width={90} borderRadius={11} />
            </View>
          </View>
        ) : (
          <View key={i} style={[styles.listRow, { backgroundColor: card }]}>
            <Skeleton width={44} height={44} borderRadius={12} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Skeleton height={15} width="70%" />
              <Skeleton height={12} width="40%" style={{ marginTop: 8 }} />
            </View>
          </View>
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48, paddingHorizontal: 24, gap: 8 },
  compact: { paddingVertical: 24 },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: { fontSize: 15, fontFamily: 'Urbanist-Bold', textAlign: 'center' },
  message: { fontSize: 13, fontFamily: 'Urbanist-Medium', textAlign: 'center', lineHeight: 19, maxWidth: 320 },
  button: {
    marginTop: 12,
    minHeight: 44,
    minWidth: 120,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#FFFFFF', fontSize: 14, fontFamily: 'Urbanist-Bold' },
  loadingWrap: { padding: 16, gap: 12 },
  listRow: { flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 14 },
  cardRow: { padding: 16, borderRadius: 16 },
  inline: { flexDirection: 'row', gap: 8, marginTop: 14 },
});
