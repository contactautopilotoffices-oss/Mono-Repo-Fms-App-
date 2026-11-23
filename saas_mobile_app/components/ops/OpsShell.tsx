/** Ops Super Admin app shell: Home · Tickets · Scan · Properties · More (Figma 00_05 / 02_01). */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { useStartupDone } from '@/lib/startup';
import { getUnreadCount } from '@/services/notificationService';
import { toast } from '@/lib/toast';
import OpsHome from './OpsHome';
import OpsBottomNav, { OpsTab } from './OpsBottomNav';
import { OpsPropertiesTab, OpsMoreTab } from './OpsTabs';
import OpsTicketsScreen from '@/app/ops/tickets';
import { OC } from './theme';
import { useOpsProperties, useOpsDashboard, useOpsScopeKind, isPropertyAdminHome } from '@/hooks/useOpsDashboard';
import type { Period } from './types';

const TABS: OpsTab[] = ['home', 'tickets', 'properties', 'more'];

export default function OpsShell() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string; at?: string; property?: string }>();
  const { user, membership } = useAuth();
  const startupReady = useStartupDone(1000);
  const [tab, setTab] = useState<OpsTab>('home');
  const [period, setPeriod] = useState<Period>('today');

  const properties = useOpsProperties();
  // Property admin (Figma 03): the server's scope decides; the membership is the fallback while it loads.
  const scopeKind = useOpsScopeKind();
  const propertyMode = scopeKind ? scopeKind === 'property' : isPropertyAdminHome(membership);
  // Pick the property on the first render (the list is already in the start-up cache), so the home
  // reads its cached numbers at once instead of after an extra full render (start-up audit 2026-11-22).
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(() =>
    propertyMode && properties.length ? properties[0].id : null,
  );
  // A property admin always works on one property (never "All").
  useEffect(() => {
    if (!propertyMode || !properties.length) return;
    if (!selectedPropertyId || !properties.some((p) => p.id === selectedPropertyId)) setSelectedPropertyId(properties[0].id);
  }, [propertyMode, properties, selectedPropertyId]);
  const dash = useOpsDashboard({ propertyId: selectedPropertyId, period, properties, waitForProperty: propertyMode });
  const targetPid = selectedPropertyId ?? properties[0]?.id;
  const isOrgSuperAdmin = String(membership?.org_role || '').toLowerCase().includes('org_super_admin');

  // Drill-down screens switch tabs by returning here with ?tab=<tab> (components/ops/OpsPage useOpsNav).
  useEffect(() => {
    const t = params.tab as OpsTab | undefined;
    if (t === 'scan') openScan();
    else if (t && TABS.includes(t)) setTab(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.tab, params.at]);

  // /property/<id>/dashboard sends admins here with ?property=<id> (owner 2026-11-22: the old
  // "Property Overview" screen is replaced by this home), so open Home on that property.
  const appliedPropertyParam = useRef<string | null>(null);
  useEffect(() => {
    const pid = params.property;
    const key = `${pid}|${params.at ?? ''}`;
    if (!pid || appliedPropertyParam.current === key || !properties.some((p) => p.id === pid)) return;
    appliedPropertyParam.current = key; // once per link, so it never pins the user to Home
    setSelectedPropertyId(pid);
    setTab('home');
  }, [params.property, params.at, properties]);

  const openProperty = (pid: string) => {
    setSelectedPropertyId(pid);
    setTab('home');
  };

  const { data: unread = 0 } = useQuery({
    queryKey: ['ops', 'unread', user?.id],
    // The bell count can wait until the home is showing (speed work 2026-11-23); a cached count shows meanwhile.
    enabled: !!user?.id && startupReady,
    staleTime: 60_000,
    queryFn: async () => (await getUnreadCount(user!.id)).count ?? 0,
  });

  function openScan() {
    // The app's scan flow (checklist QR → run the checklist) lives under a property.
    if (!targetPid) return toast.warning('No property', 'You need a property to scan a checklist.');
    router.push(`/property/${targetPid}/checklist/scan` as any);
  }

  // Android back on Tickets / Properties / More returns to Home first (it used to leave the app).
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (tab !== 'home') {
          setTab('home');
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [tab]),
  );

  const onTab = (t: OpsTab) => {
    if (t === 'scan') return openScan();
    // Owner 2026-11-20: a property admin's Tickets tab opens the ticket list itself
    // (the analytics overview stays one tap away from the home Tickets card → View all).
    if (t === 'tickets' && propertyMode && selectedPropertyId) return router.push(`/property/${selectedPropertyId}/tickets` as any);
    setTab(t);
  };

  return (
    <View style={{ flex: 1, backgroundColor: OC.bg }}>
      {tab === 'home' && (
        <OpsHome
          selectedPropertyId={selectedPropertyId}
          onSelectProperty={setSelectedPropertyId}
          onOpenNotifications={() => router.push('/ops/notifications' as any)}
          unread={unread}
          properties={properties}
          dash={dash}
          period={period}
          setPeriod={setPeriod}
          mode={propertyMode ? 'property' : 'org'}
        />
      )}
      {tab === 'tickets' && <OpsTicketsScreen embedded propertyIdOverride={propertyMode ? selectedPropertyId : null} />}
      {tab === 'properties' && <OpsPropertiesTab tickets={dash.data.tickets} properties={properties} onRefresh={dash.refetch} refreshing={dash.isRefetching} onOpenProperty={openProperty} />}
      {tab === 'more' && <OpsMoreTab propertyId={targetPid} isOrgSuperAdmin={isOrgSuperAdmin} propertyMode={propertyMode} />}

      <OpsBottomNav active={tab} onPress={onTab} />
    </View>
  );
}
