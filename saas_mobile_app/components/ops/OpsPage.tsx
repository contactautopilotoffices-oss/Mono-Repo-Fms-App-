/**
 * Drill-down page frame (Figma 02_09 – 02_20): round back button, title + "All properties · Today"
 * subtitle, optional round action on the right, scrolling content, and the Ops bottom nav with Home active.
 */
import React from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, RefreshControl, ActivityIndicator, StatusBar } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronLeft, CloudOff } from 'lucide-react-native';
import { OC, OF, shadowCard } from './theme';
import OpsBottomNav, { OpsTab, OPS_NAV_HEIGHT } from './OpsBottomNav';
import { EmptyState } from './primitives';

export function useOpsNav() {
  const router = useRouter();
  return (t: OpsTab) => {
    // Scan opens the shell's scan flow; every other tab is a tab of the shell.
    router.dismissTo({ pathname: '/super-admin', params: { tab: t, at: String(Date.now()) } } as any);
  };
}

export default function OpsPage({
  title,
  subtitle,
  right,
  onRight,
  rightLabel,
  rightText,
  children,
  refreshing,
  onRefresh,
  loading,
  error,
  empty,
  showNav = true,
  showBack = true,
  banner,
}: {
  title: string;
  subtitle?: string;
  right?: React.ComponentType<{ size?: number; color?: string }>;
  onRight?: () => void;
  rightLabel?: string;
  /** Text action instead of a round icon button (02_07 "Mark all read"). */
  rightText?: string;
  children?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  loading?: boolean;
  error?: unknown;
  empty?: { title: string; sub?: string; icon: any } | null;
  showNav?: boolean;
  /** false when the page is a tab of the Ops shell (no back button). */
  showBack?: boolean;
  banner?: React.ReactNode;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const nav = useOpsNav();
  const RightIcon = right;

  return (
    <View style={{ flex: 1, backgroundColor: OC.bg }}>
      <StatusBar barStyle="dark-content" />
      <LinearGradient colors={[OC.bgTop, OC.bg]} style={StyleSheet.absoluteFill} />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + (showNav ? OPS_NAV_HEIGHT : 0) + 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={OC.primary} /> : undefined}
      >
        {banner}
        <View style={s.head}>
          {showBack ? (
            <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/super-admin' as any))} style={s.round} accessibilityLabel="Back">
              <ChevronLeft size={22} color={OC.text} />
            </Pressable>
          ) : null}
          <View style={{ flex: 1, marginLeft: showBack ? 12 : 0 }}>
            <Text style={s.title} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={s.sub} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {rightText ? (
            <Pressable onPress={onRight} hitSlop={8} accessibilityRole="button">
              <Text style={s.rightText}>{rightText}</Text>
            </Pressable>
          ) : null}
          {RightIcon ? (
            <Pressable onPress={onRight} style={s.round} accessibilityLabel={rightLabel ?? 'More options'}>
              <RightIcon size={20} color={OC.text} />
            </Pressable>
          ) : null}
        </View>

        {loading ? (
          <View style={{ paddingVertical: 80, alignItems: 'center' }}>
            <ActivityIndicator color={OC.primary} />
          </View>
        ) : error ? (
          <Pressable onPress={onRefresh}>
            <EmptyState icon={CloudOff} title="Couldn't load this" sub="Check your connection and tap to try again." />
          </Pressable>
        ) : empty ? (
          <EmptyState icon={empty.icon} title={empty.title} sub={empty.sub} />
        ) : (
          <View style={{ gap: 16 }}>{children}</View>
        )}
      </ScrollView>
      {showNav ? <OpsBottomNav active="home" onPress={nav} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 18 },
  round: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadowCard },
  title: { fontFamily: OF.display, fontSize: 21, color: OC.text, lineHeight: 27 },
  sub: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.textMuted },
  rightText: { fontFamily: OF.body, fontWeight: '600', fontSize: 13.5, color: OC.primaryDark },
});
