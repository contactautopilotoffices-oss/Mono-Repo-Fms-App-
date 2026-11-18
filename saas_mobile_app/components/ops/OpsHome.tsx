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
import { OC, OF } from './theme';
import { FilterChip } from './primitives';
import OpsHeader from './OpsHeader';
import HeroCarousel, { HeroKey } from './HeroCarousel';
import { ChecklistsWidget, PettyCashWidget, PpmWidget, AttendanceWidget, MaterialWidget, VisitorsWidget, WidgetGrid } from './Widgets';
import { SwitchPropertySheet, CreateSheet, CreateAction } from './Sheets';
import { roleLabel, type OpsDashboardState } from '@/hooks/useOpsDashboard';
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
}: {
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

  const { data, isLoading, isRefetching, refetch, error } = dash;

  const selected = useMemo(() => properties.find((p) => p.id === selectedPropertyId) ?? null, [properties, selectedPropertyId]);
  // Module screens live under a property; "All" uses the selected one or the first.
  const targetPid = selected?.id ?? properties[0]?.id;

  const name = user?.full_name || user?.name || user?.email?.split('@')[0] || 'there';
  const photo = user?.avatar || null;

  const go = (path: string) => {
    if (!targetPid && !path.startsWith('/')) return;
    router.push((path.startsWith('/') ? path : `/property/${targetPid}/${path}`) as any);
  };

  const openHero = (key: HeroKey) => {
    switch (key) {
      case 'tickets':
        return go('tickets');
      case 'electricity':
        return go('electricity');
      case 'diesel':
        return go('diesel');
      case 'water':
        return go('water');
      case 'purchases':
        return go('/po-approvals');
    }
  };

  const onCreate = (a: CreateAction) => {
    switch (a) {
      case 'ticket':
        // Same target as the app's speed dial "Raise Ticket" (QuickActionSpeedDial): the tickets screen.
        return go('tickets');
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
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={OC.primary} />}
      >
        <View style={{ paddingHorizontal: 20 }}>
          <OpsHeader
            name={name}
            role={roleLabel(membership)}
            photoUrl={photo}
            unread={unread}
            onBell={onOpenNotifications}
            onCreate={() => setCreateOpen(true)}
            onAvatar={() => go('profile')}
          />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16 }}>
          <FilterChip icon={Building2} label={`All · ${properties.length}`} active={!selectedPropertyId} onPress={() => onSelectProperty(null)} />
          {properties.map((p) => (
            <FilterChip key={p.id} label={p.shortName} active={p.id === selectedPropertyId} onPress={() => onSelectProperty(p.id)} />
          ))}
          {properties.length > 4 ? <FilterChip label="More" onPress={() => setSwitchOpen(true)} /> : null}
        </ScrollView>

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
        />

        <View style={{ paddingHorizontal: 20, marginTop: 18, gap: 12 }}>
          <ChecklistsWidget c={data.checklists} onPress={() => go('checklist')} />
          <WidgetGrid>
            <PettyCashWidget p={data.pettyCash} onPress={() => go('/petty-cash')} />
            <PpmWidget p={data.ppm} onPress={() => go('ppm')} />
          </WidgetGrid>
          <WidgetGrid>
            <AttendanceWidget a={data.attendance} onPress={() => go('users')} />
            <MaterialWidget m={data.material} onPress={() => go('procurement')} />
          </WidgetGrid>
          <VisitorsWidget v={data.visitors} onPress={() => go('visitors')} />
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
      />
      <CreateSheet visible={createOpen} onClose={() => setCreateOpen(false)} onPick={onCreate} />
    </View>
  );
}

const s = StyleSheet.create({
  error: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginBottom: 12, padding: 10, borderRadius: 12, backgroundColor: '#FEF6E4' },
  errorText: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.warningText },
});
