import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Stack } from 'expo-router';
import { useTheme, useAuth } from '@/context';
import { Colors } from '@/constants/Colors';
import DieselScreenHeader from '@/components/diesel/DieselScreenHeader';
import { EmptyState } from '@/components/ui/StateViews';
import ElectricityBillTracker from '@/components/electricity/ElectricityBillTracker';
import { canSeeElectricityBills } from '@/components/electricity/billAccess';

/**
 * Electricity bill tracker (web: the bill tabs of ElectricityAnalyticsDashboard and the
 * procurement Electricity tab). Org-scoped: the org comes from the membership, as web recovers
 * it on a property mount; the server re-resolves and re-authorises it (resolveElectricityAccess).
 */
export default function ElectricityBillsScreen() {
  const { theme } = useTheme();
  const colors = Colors[theme];
  const { membership } = useAuth();
  const orgId = membership?.org_id || '';
  const allowed = canSeeElectricityBills(membership);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <DieselScreenHeader title="Electricity Bills" subtitle="Deadlines · Register · Payments · Discount · Reconciliation" colors={colors} />
      {allowed ? (
        <ElectricityBillTracker orgId={orgId} />
      ) : (
        <EmptyState title="Bill tracker not available" message="The electricity bill tracker is restricted to super admins, accounts and procurement." />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ container: { flex: 1 } });
