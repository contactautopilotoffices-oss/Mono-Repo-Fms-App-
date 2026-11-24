/**
 * RouteLoading — the one "still deciding where to go" screen (owner 2026-11-24: "when click on sign in a
 * pink screen comes for loading … remove those type of screen").
 *
 * Replaces the old dashboard placeholder (time-of-day WeatherBackground gradient — pink in the afternoon —
 * plus the lovable grey skeleton) on app start, the property route, the property access check and the
 * dashboard. Plain app background (same colour as the sign-in loader and the homes) with a small spinner
 * that only appears if the wait is long, so a quick hand-over looks like nothing happened.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View, StyleSheet } from 'react-native';
import { OC } from '@/components/ops/theme';
import { useTheme } from '@/context/ThemeContext';

const SPINNER_AFTER_MS = 600;

export default function RouteLoading({ children }: { children?: React.ReactNode }) {
  const { isDark } = useTheme();
  const [showSpinner, setShowSpinner] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShowSpinner(true), SPINNER_AFTER_MS);
    return () => clearTimeout(t);
  }, []);

  return (
    <View style={[s.root, { backgroundColor: isDark ? '#0F1419' : OC.bg }]} accessibilityLabel="Loading" accessibilityRole="progressbar">
      <View style={s.center}>{showSpinner ? <ActivityIndicator size="small" color={isDark ? '#9FB4B9' : OC.navy} /> : null}</View>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
