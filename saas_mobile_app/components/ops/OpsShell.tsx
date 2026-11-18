/** Ops Super Admin app shell: Home · Tickets · Scan · Properties · More (Figma 00_05 / 02_01). */
import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import NotificationModal from '@/components/notifications/NotificationModal';
import { getUnreadCount } from '@/services/notificationService';
import { toast } from '@/lib/toast';
import OpsHome from './OpsHome';
import OpsBottomNav, { OpsTab } from './OpsBottomNav';
import { OpsTicketsTab, OpsPropertiesTab, OpsMoreTab } from './OpsTabs';
import { OC } from './theme';
import { useOpsProperties, useOpsDashboard } from '@/hooks/useOpsDashboard';
import type { Period } from './types';

export default function OpsShell() {
  const router = useRouter();
  const { user, membership } = useAuth();
  const [tab, setTab] = useState<OpsTab>('home');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>('today');
  const [notifOpen, setNotifOpen] = useState(false);

  const properties = useOpsProperties();
  const dash = useOpsDashboard({ propertyId: selectedPropertyId, period, properties });
  const targetPid = selectedPropertyId ?? properties[0]?.id;
  const isOrgSuperAdmin = String(membership?.org_role || '').toLowerCase().includes('org_super_admin');

  const { data: unread = 0, refetch: refetchUnread } = useQuery({
    queryKey: ['ops', 'unread', user?.id],
    enabled: !!user?.id,
    staleTime: 60_000,
    queryFn: async () => (await getUnreadCount(user!.id)).count ?? 0,
  });

  const onTab = (t: OpsTab) => {
    if (t === 'scan') {
      // The app's scan flow (checklist QR → run the checklist) lives under a property.
      if (!targetPid) return toast.warning('No property', 'You need a property to scan a checklist.');
      router.push(`/property/${targetPid}/checklist/scan` as any);
      return;
    }
    setTab(t);
  };

  return (
    <View style={{ flex: 1, backgroundColor: OC.bg }}>
      {tab === 'home' && (
        <OpsHome
          selectedPropertyId={selectedPropertyId}
          onSelectProperty={setSelectedPropertyId}
          onOpenNotifications={() => setNotifOpen(true)}
          unread={unread}
          properties={properties}
          dash={dash}
          period={period}
          setPeriod={setPeriod}
        />
      )}
      {tab === 'tickets' && <OpsTicketsTab tickets={dash.data.tickets} properties={properties} onRefresh={dash.refetch} refreshing={dash.isRefetching} />}
      {tab === 'properties' && <OpsPropertiesTab tickets={dash.data.tickets} properties={properties} onRefresh={dash.refetch} refreshing={dash.isRefetching} />}
      {tab === 'more' && <OpsMoreTab propertyId={targetPid} isOrgSuperAdmin={isOrgSuperAdmin} />}

      <OpsBottomNav active={tab} onPress={onTab} />

      {targetPid ? (
        <NotificationModal
          visible={notifOpen}
          onClose={() => {
            setNotifOpen(false);
            refetchUnread();
          }}
          propertyId={targetPid}
          role={membership?.org_role ?? undefined}
        />
      ) : null}
    </View>
  );
}
