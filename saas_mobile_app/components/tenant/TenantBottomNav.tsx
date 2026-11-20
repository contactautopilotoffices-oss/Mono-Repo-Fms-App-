'use client';

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { OC, OF, shadowFloat } from '@/components/ops/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, usePathname } from 'expo-router';
import SafeBlurView from '@/components/ui/SafeBlurView';
import { useTenantGlass, type TenantGlass } from './tenantGlass';

type NavId = 'home' | 'tickets' | 'rooms' | 'communities';

interface NavItemDef {
  id: NavId;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  label: string;
}

const navItems: NavItemDef[] = [
  { id: 'home', icon: 'grid-outline', activeIcon: 'grid', label: 'Dashboard' },
  { id: 'tickets', icon: 'ticket-outline', activeIcon: 'ticket', label: 'Requests' },
  { id: 'rooms', icon: 'business-outline', activeIcon: 'business', label: 'Rooms' },
  { id: 'communities', icon: 'chatbubbles-outline', activeIcon: 'chatbubbles', label: 'Community' },
];

export default function TenantBottomNav() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const g = useTenantGlass();
  const styles = React.useMemo(() => makeStyles(g), [g]);
  const pathname = usePathname();
  const { propertyId } = useLocalSearchParams<{ propertyId: string }>();

  const activeId: NavId = (() => {
    if (!pathname) return 'home';
    const parts = pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1] ?? '';
    const secondLast = parts[parts.length - 2] ?? '';

    if (last === 'requests') return 'tickets';
    if (last === 'rooms') return 'rooms';
    if (last === 'communities') return 'communities';
    if (last === 'tenant' || (secondLast === 'tenant' && last === propertyId)) return 'home';
    return 'home';
  })();

  const handlePress = (id: NavId) => {
    if (!propertyId) return;
    switch (id) {
      case 'home':
        router.navigate(`/property/${propertyId}/tenant` as any);
        break;
      case 'tickets':
        router.navigate(`/property/${propertyId}/tenant/requests` as any);
        break;
      case 'rooms':
        router.navigate(`/property/${propertyId}/rooms` as any);
        break;
      case 'communities':
        router.navigate(`/property/${propertyId}/tenant/communities` as any);
        break;
    }
  };

  // Figma 00_05 floating bar (same look as the Ops / property bar): white pill, active tab in a navy box.
  return (
    <View pointerEvents="box-none" style={[fb.container, { bottom: Math.max(insets.bottom, 10) + 6 }]}>
      <View style={fb.bar}>
        {navItems.map((item) => {
          const isActive = activeId === item.id;
          return (
            <TouchableOpacity
              key={item.id}
              style={fb.item}
              onPress={() => handlePress(item.id)}
              activeOpacity={0.75}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={item.label}
            >
              <View style={[fb.iconBox, isActive && fb.iconBoxOn]}>
                <Ionicons name={isActive ? item.activeIcon : item.icon} size={20} color={isActive ? '#FFFFFF' : OC.text} />
              </View>
              <Text style={[fb.label, isActive && fb.labelOn]} numberOfLines={1}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const fb = StyleSheet.create({
  container: { position: 'absolute', left: 16, right: 16, zIndex: 1000 },
  bar: { flexDirection: 'row', backgroundColor: '#fff', borderRadius: 30, paddingVertical: 8, paddingHorizontal: 6, ...shadowFloat },
  item: { flex: 1, alignItems: 'center', minHeight: 44 },
  iconBox: { width: 46, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  iconBoxOn: { backgroundColor: OC.navy },
  label: { fontFamily: OF.body, fontWeight: '600', fontSize: 11, color: OC.textMuted, marginTop: 3 },
  labelOn: { color: OC.text, fontFamily: OF.display, fontWeight: '600' },
});

const makeStyles = (g: TenantGlass) => StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
    borderTopWidth: 1,
    borderTopColor: g.line(0.08),
    backgroundColor: g.pick('rgba(14, 14, 22, 0.94)', 'rgba(255,255,255,0.96)'),
    ...(g.isDark ? {} : { shadowColor: '#0F172A', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: -2 }, elevation: 8 }),
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 10,
    paddingBottom: 6,
    paddingHorizontal: 16,
  },
  navItem: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    gap: 3,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  navItemActive: {
    opacity: 1,
  },
  navLabel: {
    color: g.ink(0.45),
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
    letterSpacing: -0.1,
  },
  navLabelActive: {
    color: g.pick('#FFFFFF', '#5A737A'),
    fontWeight: '700',
  },
});
