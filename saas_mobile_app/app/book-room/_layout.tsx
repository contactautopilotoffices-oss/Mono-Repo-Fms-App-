/**
 * Meeting room booking for HR and CRM users (web /[orgId]/book-room). Org-wide, so it lives outside
 * /property/[propertyId]: these users hold an org role and usually no property membership.
 */
import React, { useMemo } from 'react';
import { Redirect, Stack } from 'expo-router';
import { useTheme } from '@/context';
import { useAuth } from '@/hooks/useAuth';

export default function BookRoomLayout() {
  const { colors } = useTheme();
  const { user, isLoading } = useAuth();

  const screenOptions = useMemo(
    () => ({
      headerShown: false,
      animation: 'slide_from_right' as const,
      gestureEnabled: true,
      fullScreenGestureEnabled: false,
      contentStyle: { backgroundColor: colors.background },
    }),
    [colors.background],
  );

  if (!isLoading && !user) return <Redirect href="/login" />;

  return <Stack screenOptions={screenOptions} />;
}
