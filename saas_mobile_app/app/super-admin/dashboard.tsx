// @ts-nocheck
import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/hooks/useAuth';
import LovableSuperAdminDashboard from '@/components/dashboard/LovableSuperAdminDashboard';
import SkeletonLoader from '@/components/ui/SkeletonLoader';
import { useTheme } from '@/context/ThemeContext';

export default function SuperAdminDashboardScreen() {
  const { user, isLoading } = useAuth();
  const { colors, isDark } = useTheme();

  if (isLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: isDark ? '#1E1E1E' : colors.background }}>
        <SkeletonLoader type="dashboard" count={3} />
      </SafeAreaView>
    );
  }

  // Guard: ensure only master admin can access this screen
  if (!user?.user_metadata?.is_master_admin) {
    return (
      <SafeAreaView style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FFFFFF' }}>
        <Text style={{ color: '#ff4444', fontSize: 16 }}>Access denied: Super Admin required.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <LovableSuperAdminDashboard />
    </SafeAreaView>
  );
}
