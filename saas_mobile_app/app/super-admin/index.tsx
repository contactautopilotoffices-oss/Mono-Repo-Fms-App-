// @ts-nocheck
'use client';

import React from 'react';
import LovableSuperAdminDashboard from '@/components/dashboard/LovableSuperAdminDashboard';
import OpsShell from '@/components/ops/OpsShell';
import { useAuth } from '@/hooks/useAuth';
import { isOpsHomeRole } from '@/hooks/useOpsDashboard';

export default function SuperAdminRoute() {
  const { membership } = useAuth();
  // Org / ops super admins get the Figma Ops home (components/ops). Master admins and
  // multi-property admins keep the existing property selector.
  if (isOpsHomeRole(membership)) return <OpsShell />;
  return <LovableSuperAdminDashboard />;
}
