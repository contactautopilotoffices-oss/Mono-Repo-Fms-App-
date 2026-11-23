// @ts-nocheck
'use client';

import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { OC } from '@/components/ops/theme';
import LovableSuperAdminDashboard from '@/components/dashboard/LovableSuperAdminDashboard';
import OpsShell from '@/components/ops/OpsShell';
import { useAuth } from '@/hooks/useAuth';
import { isOpsHomeRole, isPropertyAdminHome } from '@/hooks/useOpsDashboard';

export default function SuperAdminRoute() {
  const { membership, isMembershipLoading } = useAuth();
  // Access not known yet (just signed in): a spinner, never a flash of the old master-admin dashboard.
  if (!membership && isMembershipLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: OC.bg }}>
        <ActivityIndicator color={OC.primaryDark} />
      </View>
    );
  }
  // Org / ops super admins get the Figma Ops home (components/ops); property admins get the same shell in
  // property mode (Figma 03). Master admins keep the existing selector.
  if (isOpsHomeRole(membership) || isPropertyAdminHome(membership)) return <OpsShell />;
  return <LovableSuperAdminDashboard />;
}
