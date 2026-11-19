// @ts-nocheck
'use client';

import React from 'react';
import LovableSuperAdminDashboard from '@/components/dashboard/LovableSuperAdminDashboard';
import OpsShell from '@/components/ops/OpsShell';
import { useAuth } from '@/hooks/useAuth';
import { isOpsHomeRole, isPropertyAdminHome } from '@/hooks/useOpsDashboard';

export default function SuperAdminRoute() {
  const { membership } = useAuth();
  // Org / ops super admins get the Figma Ops home (components/ops); property admins get the same shell in
  // property mode (Figma 03). Master admins keep the existing selector.
  if (isOpsHomeRole(membership) || isPropertyAdminHome(membership)) return <OpsShell />;
  return <LovableSuperAdminDashboard />;
}
