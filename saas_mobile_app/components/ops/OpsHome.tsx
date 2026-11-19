/**
 * Ops Super Admin home — Figma "2 · Roles" › "02 · Ops Super Admin" › Home dashboard (02_01–02_04)
 * plus header actions (02_05 Switch property, 02_06 Create new).
 */
import React, { useMemo, useState } from 'react';
import { View, ScrollView, RefreshControl, StyleSheet, StatusBar, Text, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Building2, AlertCircle } from 'lucide-react-native';
import { useAuth } from '@/hooks/useAuth';
import { useUserProfile } from '@/hooks/useUserProfile';
import { OC, OF } from './theme';
import { FilterChip } from './primitives';
import OpsHeader from './OpsHeader';
import HeroCarousel, { HeroKey } from './HeroCarousel';
import { ChecklistsWidget, PettyCashWidget, PpmWidget, AttendanceWidget, MaterialWidget, VisitorsWidget, StockWidget, RoomsWidget, GrievancesWidget, WidgetGrid } from './Widgets';
import PropertyBar from './PropertyBar';
import { useServerQuery } from '@/hooks/useServerQuery';
import { hrService } from '@/services/hrService';
import { useHrOrg, isGrievance, isPendingStatus } from './hrDesk';
import { EMPTY_STOCK, EMPTY_ROOMS, EMPTY_VENDOR } from '@/hooks/useOpsDashboard';
import { SwitchPropertySheet, CreateSheet, CreateAction } from './Sheets';
import RaiseRequest from './RaiseRequest';
import { roleLabel, useOpsMe, type OpsDashboardState } from '@/hooks/useOpsDashboard';
import type { OpsProperty, Period } from './types';
import { OPS_NAV_HEIGHT } from './OpsBottomNav';

export default function OpsHome({
  selectedPropertyId,
  onSelectProperty,
  onOpenNotifications,
  unread,
  properties,
  dash,
  period,
  setPeriod,
  mode = 'org',
}: {
  /** 'property' = property admin (Figma 03_01): one property at a time, property bar + Switch, vendor revenue, stock, rooms, grievances. */
  mode?: 'org' | 'property';
  selectedPropertyId: string | null;
  onSelectProperty: (id: string | null) => void;
  onOpenNotifications: () => void;
  unread: number;
  properties: OpsProperty[];
  dash: OpsDashboardState;
  period: Period;
  setPeriod: (p: Period) => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, membership } = useAuth();
  const [switchOpen, setSwitchOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);

  const { data, isLoading, isRefetching, refetch, error } = dash;
  const propertyMode = mode === 'property';

  // Grievances tile: open grievances the viewer can see, with the HR desk's own rules (server-scoped list).
  useHrOrg();
  const hr = useServerQuery(['hr', 'tickets'], () => hrService.getTickets(), { staleTime: 60_000, enabled: propertyMode });
  const openGrievances = hr.data ? hr.data.tickets.filter((t) => isGrievance(t) && isPendingStatus(t)).length : null;

  const selected = useMemo(() => properties.find((p) => p.id === selectedPropertyId) ?? null, [properties, selectedPropertyId]);
  // Module screens live under a property; "All" uses the selected one or the first.
  const targetPid = selected?.id ?? properties[0]?.id;

  // users.full_name / user_photo_url; designation = employee_profiles.designation via ops-home, auth metadata as fallback.
  const { profile } = useUserProfile() as any;
  const opsMe = useOpsMe();
  const name = profile?.full_name || user?.full_name || user?.name || user?.email?.split('@')[0] || 'there';
  const photo = profile?.user_photo_url || user?.avatar || null;
  const designation = opsMe.designation || roleLabel(membership);

  const go = (path: string) => {
    if (!targetPid && !path.startsWith('/')) return;
    router.push((path.startsWith('/') ? path : `/property/${targetPid}/${path}`) as any);
  };

  /** Org-wide drill-down (Figma 02_09 – 02_19), scoped to the chosen property when there is one. */
  const drill = (screen: string) =>
    router.push((selectedPropertyId ? `/ops/${screen}?propertyId=${selectedPropertyId}` : `/ops/${screen}`) as any);

  const openHero = (key: HeroKey) => drill(key);
  const refreshAll = () => {
    refetch();
    if (propertyMode) hr.refetch();
  };

  const onCreate = (a: CreateAction) => {
    switch (a) {
      case 'ticket':
        // Raise request in the Ops design (components/ops/RaiseRequest) with the web form's flow:
        // property, description + @mention, photo/video, Internal / Critical; the AI picks the category.
        return setTicketOpen(true);
      case 'visitor':
        return go('visitors');
      case 'petty_cash':
        return go('/petty-cash/new');
      case 'material':
        return go('procurement');
      case 'task':
        return go('/tasks');
      case 'room':
        return go('/book-room');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: OC.bg }}>
      <StatusBar barStyle="dark-content" />
      <LinearGradient colors={[OC.bgTop, OC.bg]} style={StyleSheet.absoluteFill} />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: insets.bottom + OPS_NAV_HEIGHT + 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refreshAll} tintColor={OC.primary} />}
      >
        <View style={{ paddingHorizontal: 20 }}>
          <OpsHeader
            name={name}
            role={designation}
            photoUrl={photo}
            unread={unread}
            onBell={onOpenNotifications}
            onCreate={() => setCreateOpen(true)}
            onAvatar={() => go('profile')}
          />
        </View>

        {propertyMode ? (
          <View style={{ paddingHorizontal: 20, paddingVertical: 16 }}>
            <PropertyBar name={selected?.name ?? 'Your property'} details={selected?.details} canSwitch={properties.length > 1} onSwitch={() => setSwitchOpen(true)} />
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16 }}>
            <FilterChip icon={Building2} label={`All · ${properties.length}`} active={!selectedPropertyId} onPress={() => onSelectProperty(null)} />
            {properties.map((p) => (
              <FilterChip key={p.id} label={p.shortName} active={p.id === selectedPropertyId} onPress={() => onSelectProperty(p.id)} />
            ))}
            {properties.length > 4 ? <FilterChip label="More" onPress={() => setSwitchOpen(true)} /> : null}
          </ScrollView>
        )}

        {error ? (
          <Pressable onPress={() => refetch()} style={s.error}>
            <AlertCircle size={16} color={OC.warningText} />
            <Text style={s.errorText}>Some numbers could not load. Tap to retry.</Text>
          </Pressable>
        ) : null}

        <HeroCarousel
          propertyName={selected?.shortName ?? null}
          tickets={data.tickets}
          electricity={data.electricity}
          diesel={data.diesel}
          water={data.water}
          purchases={data.purchases}
          ticketPeriod={period}
          onTicketPeriod={setPeriod}
          onOpen={openHero}
          loading={isLoading}
          vendor={propertyMode ? data.vendor ?? EMPTY_VENDOR : undefined}
        />

        <View style={{ paddingHorizontal: 20, marginTop: 18, gap: 12 }}>
          <ChecklistsWidget c={data.checklists} onPress={() => drill('checklists')} />
          <WidgetGrid>
            <PettyCashWidget p={data.pettyCash} onPress={() => drill('petty-cash')} />
            <PpmWidget p={data.ppm} onPress={() => drill('ppm')} />
          </WidgetGrid>
          <WidgetGrid>
            <AttendanceWidget a={data.attendance} onPress={() => drill('attendance')} />
            {propertyMode ? (
              <StockWidget st={data.stock ?? EMPTY_STOCK} onPress={() => drill('stock')} />
            ) : (
              <MaterialWidget m={data.material} onPress={() => drill('material')} />
            )}
          </WidgetGrid>
          <VisitorsWidget v={data.visitors} onPress={() => drill('visitors')} />
          {propertyMode ? (
            <WidgetGrid>
              <RoomsWidget r={data.rooms ?? EMPTY_ROOMS} onPress={() => go('rooms')} />
              <GrievancesWidget open={openGrievances} loading={hr.isLoading} onPress={() => router.push('/ops/hr' as any)} />
            </WidgetGrid>
          ) : null}
        </View>
      </ScrollView>

      <SwitchPropertySheet
        visible={switchOpen}
        onClose={() => setSwitchOpen(false)}
        properties={properties}
        ticketsByProperty={data.tickets.byProperty}
        totalToday={data.tickets.raised}
        selectedId={selectedPropertyId}
        onSelect={onSelectProperty}
        allowAll={!propertyMode}
      />
      <CreateSheet visible={createOpen} onClose={() => setCreateOpen(false)} onPick={onCreate} />
      <RaiseRequest
        visible={ticketOpen}
        onClose={() => setTicketOpen(false)}
        organizationId={membership?.org_id ?? ''}
        properties={properties.map((p) => ({ id: p.id, name: p.name }))}
        initialPropertyId={selectedPropertyId}
        onCreated={() => refetch()}
      />
    </View>
  );
}

const s = StyleSheet.create({
  error: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginBottom: 12, padding: 10, borderRadius: 12, backgroundColor: '#FEF6E4' },
  errorText: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.warningText },
});
