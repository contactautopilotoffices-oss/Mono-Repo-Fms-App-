import React, { useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import { Stack, useGlobalSearchParams } from 'expo-router';
import { useTheme, useAuth } from '@/context';
import { Colors } from '@/constants/Colors';
import { useServerQuery } from '@/hooks/useServerQuery';
import { queryKeys } from '@/utils/queryKeys';
import { dieselService } from '@/services/dieselService';
import DieselRegisterView from '@/components/diesel/DieselRegisterView';
import DieselScreenHeader from '@/components/diesel/DieselScreenHeader';

// Same role set the diesel logger uses for edit/delete (the server re-checks every write).
const MANAGE_ROLES = ['property_admin', 'staff', 'mst', 'org_super_admin', 'org_admin', 'master_admin', 'owner'];

/** DG register (web DieselRegisterView): Energy / Run Hours / Fuel month registers per generator. */
export default function DieselRegisterScreen() {
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const { theme } = useTheme();
  const colors = Colors[theme];
  const { membership } = useAuth();
  const role = membership?.properties?.find((p: any) => p.id === propertyId)?.role || membership?.org_role || 'view_only';
  const canManage = MANAGE_ROLES.includes(role);

  const fetchAll = useCallback(async () => {
    const res = await dieselService.fetchAll(propertyId as string);
    if (!res.success) throw new Error(String(res.error || 'Failed to load diesel data'));
    return res.data;
  }, [propertyId]);
  const { data, refetch } = useServerQuery(queryKeys.property.diesel(propertyId as string), fetchAll, { staleTime: 1000 * 60 * 5 });

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <DieselScreenHeader title="DG Register" subtitle="Energy · Run Hours · Fuel" colors={colors} />
      <DieselRegisterView
        propertyId={propertyId as string}
        generators={data?.generators ?? []}
        averages={data?.averages ?? {}}
        colors={colors}
        canManage={canManage}
        onDataChange={() => { refetch(); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({ container: { flex: 1 } });
