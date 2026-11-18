/**
 * Book Meeting Room (port of web app/(dashboard)/[orgId]/book-room/page.tsx) for HR and CRM users.
 *
 *  Step 1: choose a property from GET /api/meeting-rooms/bookable-properties (org properties with an
 *          active room; 403 for anyone who is not an HR/CRM org member, shown as web's message).
 *  Step 2: Rooms (date, room, slot, comment, attendee email: the shared RoomBookingTab, no credits)
 *          and My Bookings (own bookings at that property, with cancel).
 *  The user always chooses the property (the last one used is listed first and marked); a single property
 *  opens directly. Inside, the property bar opens a switcher to change property without going back.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import { useAuth } from '@/hooks/useAuth';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import * as haptics from '@/lib/haptics';
import IconButton from '@/components/ui/IconButton';
import PressableScale from '@/components/ui/PressableScale';
import PageTransition from '@/components/ui/PageTransition';
import { rowEntering } from '@/components/ui/FadeInView';
import Animated from 'react-native-reanimated';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
import AppSheet from '@/components/ui/AppSheet';
import { RoomBookingTab } from '@/components/tenant/tabs/RoomBookingTab';
import MyRoomBookings, { myRoomBookingsKey } from '@/components/book-room/MyRoomBookings';
import { getBookablePropertiesApi, type BookableProperty } from '@/services/meetingRoomService';
import { mmkvAsyncStorage } from '@/utils/storage';

const LAST_PROPERTY_KEY = 'book_room_last_property';
const FORBIDDEN_MESSAGE = 'Meeting room booking is available for HR, CRM, IT, Design and Tech teams only.';

type Tab = 'rooms' | 'bookings';

export default function BookRoomScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const { membership, user } = useAuth();
  const orgId = membership?.org_id || '';

  const propsQ = useServerQuery<{ properties: BookableProperty[]; forbidden: boolean }>(
    ['meeting-rooms', 'bookable-properties', orgId],
    async () => {
      const res = await getBookablePropertiesApi(orgId);
      if (res.error) throw new Error(res.error);
      return { properties: res.properties ?? [], forbidden: !!res.forbidden };
    },
    { enabled: !!orgId, staleTime: 60 * 1000 }
  );
  const { refreshing, onRefresh } = usePullToRefresh(propsQ.refetch);
  const properties = propsQ.data?.properties ?? [];

  const [propertyId, setPropertyId] = useState('');
  const [lastId, setLastId] = useState('');
  const [restored, setRestored] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('rooms');

  // The user always picks the property; the last one used is only highlighted. A single property opens directly.
  useEffect(() => {
    if (restored || !propsQ.data) return;
    let cancelled = false;
    (async () => {
      let last = '';
      try {
        last = (await mmkvAsyncStorage.getItem(LAST_PROPERTY_KEY)) || '';
      } catch {
        // storage unavailable
      }
      if (cancelled) return;
      const list = propsQ.data?.properties ?? [];
      if (last && list.some((p) => p.id === last)) setLastId(last);
      if (list.length === 1) setPropertyId(list[0].id);
      setRestored(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [propsQ.data, restored]);

  // A property that lost its rooms (after a refresh) drops back to the picker.
  useEffect(() => {
    if (propertyId && propsQ.data && !properties.some((p) => p.id === propertyId)) setPropertyId('');
  }, [propertyId, propsQ.data, properties]);

  const selectProperty = (id: string) => {
    haptics.select();
    setPropertyId(id);
    if (id) setLastId(id);
    setSwitcherOpen(false);
    setTab('rooms');
    (id ? mmkvAsyncStorage.setItem(LAST_PROPERTY_KEY, id) : mmkvAsyncStorage.removeItem(LAST_PROPERTY_KEY)).catch(() => {});
  };

  const switchTab = (next: Tab) => {
    if (next !== tab) haptics.select();
    setTab(next);
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/' as never);
  };

  // After a booking from the Rooms tab, My Bookings refetches when opened.
  const onBooked = useCallback(() => {
    if (propertyId) queryClient.invalidateQueries({ queryKey: myRoomBookingsKey(propertyId) });
  }, [propertyId, queryClient]);

  const selected = properties.find((p) => p.id === propertyId);
  // Last used first, then the rest in server order.
  const orderedProperties = useMemo(
    () => (lastId ? [...properties.filter((p) => p.id === lastId), ...properties.filter((p) => p.id !== lastId)] : properties),
    [properties, lastId]
  );

  let subtitle = 'Choose a property to see its meeting rooms.';
  if (selected) subtitle = 'Pick a room and a time slot. No credits needed.';

  let body: React.ReactNode;
  if (!orgId) {
    body = <EmptyState icon="lock-closed-outline" title="Not available" message={FORBIDDEN_MESSAGE} />;
  } else if (propsQ.isLoading && !propsQ.data) {
    body = <LoadingState variant="list" count={4} style={{ padding: 16 }} />;
  } else if (propsQ.isError && !propsQ.data) {
    body = (
      <ErrorState
        error={propsQ.error}
        fallback="We couldn't load the properties."
        onRetry={() => propsQ.refetch()}
        retrying={propsQ.isFetching}
      />
    );
  } else if (propsQ.data?.forbidden) {
    body = <EmptyState icon="lock-closed-outline" title="Not available" message={FORBIDDEN_MESSAGE} />;
  } else if (selected) {
    body = (
      <View style={{ flex: 1 }}>
        {/* Chosen property; tap to switch to another property */}
        <PressableScale
          onPress={() => properties.length > 1 && setSwitcherOpen(true)}
          disabled={properties.length <= 1}
          accessibilityRole="button"
          accessibilityLabel={`Property: ${selected.name}${properties.length > 1 ? '. Tap to change' : ''}`}
          haptic={properties.length > 1 ? 'tap' : false}
          style={styles.propertyBar}
        >
          <Ionicons name="business-outline" size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.propertyBarLabel}>Property</Text>
            <Text style={styles.propertyBarText} numberOfLines={1}>{selected.name}</Text>
          </View>
          {properties.length > 1 && (
            <View style={styles.changeBtn}>
              <Ionicons name="swap-horizontal" size={14} color={colors.textPrimary} />
              <Text style={styles.changeText}>Change</Text>
            </View>
          )}
        </PressableScale>

        <View style={styles.tabBar} accessibilityRole="tablist">
          {(['rooms', 'bookings'] as Tab[]).map((t) => {
            const active = tab === t;
            return (
              <PressableScale
                key={t}
                onPress={() => switchTab(t)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[styles.tab, active && styles.tabActive]}
                haptic={false}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t === 'rooms' ? 'Rooms' : 'My Bookings'}</Text>
              </PressableScale>
            );
          })}
        </View>

        <PageTransition key={`${selected.id}-${tab}`}>
          {tab === 'rooms' ? (
            <View style={{ flex: 1, paddingTop: 8 }}>
              <RoomBookingTab key={selected.id} propertyId={selected.id} userId={user?.id || ''} onRefresh={onBooked} />
            </View>
          ) : (
            <MyRoomBookings key={selected.id} propertyId={selected.id} userId={user?.id || ''} />
          )}
        </PageTransition>
      </View>
    );
  } else {
    body = (
      <FlatList
        data={orderedProperties}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 12) + 40, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}
        renderItem={({ item: p, index }) => (
          <Animated.View entering={rowEntering(index)}>
            <PressableScale
              onPress={() => selectProperty(p.id)}
              accessibilityRole="button"
              accessibilityLabel={`${p.name}, ${p.room_count} meeting room${p.room_count === 1 ? '' : 's'}`}
              haptic={false}
              style={styles.propertyCard}
            >
              <View style={styles.propertyIcon}>
                <Ionicons name="business-outline" size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.nameRow}>
                  <Text style={[styles.propertyName, { flexShrink: 1 }]} numberOfLines={1}>{p.name}</Text>
                  {p.id === lastId && <Text style={styles.lastBadge}>Last used</Text>}
                </View>
                <View style={styles.metaRow}>
                  <Ionicons name="easel-outline" size={12} color={colors.textSecondary} />
                  <Text style={styles.meta}>{p.room_count} meeting room{p.room_count === 1 ? '' : 's'}</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
            </PressableScale>
          </Animated.View>
        )}
        ListEmptyComponent={<EmptyState icon="business-outline" title="No properties with meeting rooms yet." />}
      />
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" accessibilityLabel="Back" onPress={goBack} variant="tinted" />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Book Meeting Room</Text>
          <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text>
        </View>
      </View>
      {body}

      {/* Property switcher (from the property bar) */}
      <AppSheet visible={switcherOpen} onClose={() => setSwitcherOpen(false)} title="Choose property">
        {orderedProperties.map((p) => {
          const active = p.id === propertyId;
          return (
            <PressableScale
              key={p.id}
              onPress={() => selectProperty(p.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${p.name}, ${p.room_count} meeting room${p.room_count === 1 ? '' : 's'}`}
              haptic={false}
              style={[styles.propertyCard, active && styles.propertyCardActive]}
            >
              <View style={styles.propertyIcon}>
                <Ionicons name="business-outline" size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.propertyName} numberOfLines={1}>{p.name}</Text>
                <Text style={styles.meta}>{p.room_count} meeting room{p.room_count === 1 ? '' : 's'}</Text>
              </View>
              {active && <Ionicons name="checkmark-circle" size={22} color={colors.primary} />}
            </PressableScale>
          );
        })}
      </AppSheet>
    </View>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors'], isDark: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingBottom: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    title: { fontSize: 20, fontFamily: 'Poppins-Bold', color: c.textPrimary },
    subtitle: { fontSize: 12.5, fontFamily: 'Urbanist-Medium', color: c.textSecondary, marginTop: 1 },
    propertyBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginHorizontal: 16,
      marginTop: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : c.surface,
    },
    propertyBarLabel: { fontSize: 11, fontFamily: 'Urbanist-SemiBold', color: c.textSecondary },
    propertyBarText: { fontSize: 15, fontFamily: 'Urbanist-Bold', color: c.textPrimary },
    changeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      minHeight: 34,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.border,
    },
    changeText: { fontSize: 12.5, fontFamily: 'Urbanist-Bold', color: c.textPrimary },
    tabBar: {
      flexDirection: 'row',
      marginHorizontal: 16,
      marginTop: 12,
      padding: 4,
      borderRadius: 12,
      backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)',
    },
    tab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
    tabActive: { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : c.surface },
    tabText: { fontSize: 14, fontFamily: 'Urbanist-SemiBold', color: c.textSecondary },
    tabTextActive: { color: c.textPrimary, fontFamily: 'Urbanist-Bold' },
    propertyCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 14,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : c.surface,
      marginBottom: 10,
    },
    propertyIcon: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(112,143,150,0.18)',
    },
    propertyName: { fontSize: 16, fontFamily: 'Poppins-Bold', color: c.textPrimary },
    propertyCardActive: { borderColor: c.primary, borderWidth: 1.5 },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    lastBadge: {
      fontSize: 11,
      fontFamily: 'Urbanist-Bold',
      color: c.textPrimary,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 999,
      overflow: 'hidden',
      backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.06)',
    },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
    meta: { fontSize: 12.5, fontFamily: 'Urbanist-Medium', color: c.textSecondary },
  });
