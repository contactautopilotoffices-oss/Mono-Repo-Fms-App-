'use client';

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname, useRouter, useGlobalSearchParams, useNavigationContainerRef } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import SafeBlurView from '@/components/ui/SafeBlurView';
import GlobalNavigationDrawer from '@/components/shared/GlobalNavigationDrawer';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/context';
import { haptics } from '@/lib/haptics';
import { isRouteAllowedForRole } from '@/utils/roleNavFilter';

/**
 * Tab-like navigation inside the property Stack, so history never grows from
 * tab taps:
 *  - target already in the stack  -> pop back to it (router.dismiss(n))
 *  - target not in the stack      -> push from a home screen (so Back returns
 *                                    home), otherwise replace the current screen
 *  - target is the current screen -> no-op
 * Route names are the property Stack's: 'index', 'dashboard/index', 'tickets/index', ...
 */
const HOME_ROUTE_NAMES = ['index', 'dashboard/index', 'security/index'];

function findPropertyStack(rootState: any, propertyId: string): { routes: { name: string }[]; index: number } | null {
  let state = rootState;
  // Walk the focused branch until we reach the property/[propertyId] route's nested stack.
  for (let depth = 0; state && depth < 6; depth++) {
    const focused = state.routes?.[state.index ?? state.routes.length - 1];
    if (!focused) return null;
    if (focused.name === 'property/[propertyId]') {
      if (focused.params?.propertyId && focused.params.propertyId !== propertyId) return null;
      const nested = focused.state;
      if (!nested?.routes?.length || nested.type !== 'stack') return null;
      return { routes: nested.routes, index: nested.index ?? nested.routes.length - 1 };
    }
    state = focused.state;
  }
  return null;
}

export default function GlobalBottomNav() {
  const router = useRouter();
  const pathname = usePathname();
  const { propertyId: localPropId } = useGlobalSearchParams<{ propertyId: string }>();
  const insets = useSafeAreaInsets();
  const { membership } = useAuth();
  const { isDark } = useTheme();
  const navigationRef = useNavigationContainerRef();
  const [showDrawer, setShowDrawer] = useState(false);

  const palette = isDark
    ? { active: '#FFFFFF', inactive: 'rgba(255,255,255,0.45)', bg: 'rgba(14, 14, 22, 0.94)', border: 'rgba(255,255,255,0.08)' }
    : { active: '#1A2332', inactive: 'rgba(26,35,50,0.45)', bg: 'rgba(255,255,255,0.94)', border: 'rgba(15,23,42,0.08)' };

  // Safely extract propertyId from pathname to prevent stale layout bugs in Expo Router
  const propertyId = useMemo(() => {
    if (!pathname) return localPropId;
    const parts = pathname.split('/');
    const propIdx = parts.indexOf('property');
    if (propIdx !== -1 && parts.length > propIdx + 1) {
      return parts[propIdx + 1];
    }
    return localPropId;
  }, [pathname, localPropId]);

  const propRole = useMemo(() => {
    const prop = membership?.properties?.find((p: any) => p.id === propertyId);
    return (prop?.role || membership?.org_role || 'staff').toLowerCase().replace(/\s+/g, '_');
  }, [membership, propertyId]);

  const isManager = propRole.includes('manager') || propRole.includes('supervisor') || propRole.includes('admin');
  const isSoftServicesStaff = (propRole.includes('soft_service') || propRole.includes('housekeeping')) && !isManager;
  const isSecurity = propRole.includes('security');
  // Third slot: soft services get Checklists; others get Stock if their role may open it (utils/roleNavFilter),
  // else Checklists if allowed, else nothing — so the bar never shows a tab that bounces.
  const thirdTab: 'checklist' | 'stock' | null = isSoftServicesStaff
    ? 'checklist'
    : isRouteAllowedForRole('stock', propRole)
      ? 'stock'
      : isRouteAllowedForRole('checklist', propRole)
        ? 'checklist'
        : null;

  // Detect active tab from current pathname
  const activeTab = useMemo(() => {
    if (!pathname) return 'more';
    const p = pathname.toLowerCase();
    if (p.endsWith('/dashboard') || p.endsWith('/security') || p.endsWith('/property/' + propertyId?.toLowerCase()) || p.match(/\/property\/[^\/]+$/)) return 'dashboard';
    if (p.includes('/tickets')) return 'tickets';
    if (p.includes('/checklist')) return 'checklist';
    if (p.includes('/stock')) return 'stock';
    return 'more';
  }, [pathname, propertyId]);

  const navigate = (route: string) => {
    const validPropId = (propertyId && propertyId !== 'undefined' && propertyId !== 'null')
      ? propertyId
      : (membership?.properties?.[0]?.id ?? 'all');
    const href = `/property/${validPropId}/${route}`;
    haptics.select();

    try {
      const stack = findPropertyStack(navigationRef?.getRootState?.(), validPropId);
      if (stack) {
        const names = stack.routes.map((r) => r.name);
        const isHomeTarget = route === 'dashboard' || route === 'security';
        const matches = (n: string) =>
          n === `${route}/index` || n === route || (isHomeTarget && n === 'index');
        const top = stack.routes.length - 1;
        let idx = -1;
        for (let i = top; i >= 0; i--) {
          if (matches(names[i])) { idx = i; break; }
        }
        if (idx === top) return; // already there
        if (idx !== -1) {
          router.dismiss(top - idx); // pop back to the existing tab screen
          return;
        }
        if (HOME_ROUTE_NAMES.includes(names[top])) {
          router.push(href as any); // from home: Back returns home
        } else {
          router.replace(href as any); // sibling tab: swap, don't stack
        }
        return;
      }
    } catch {
      // fall through to a plain navigate
    }
    router.navigate(href as any);
  };

  return (
    <>
      <View style={styles.container}>
        <SafeBlurView intensity={80} style={[styles.navPill, { paddingBottom: insets.bottom > 0 ? insets.bottom + 6 : 14, backgroundColor: palette.bg, borderTopColor: palette.border }]} tint={isDark ? 'dark' : 'light'}>
          {/* 1. Dashboard / Overview */}
          <TouchableOpacity
            style={[styles.navItem, activeTab === 'dashboard' && styles.navItemActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'dashboard' }}
            onPress={() => navigate(isSecurity ? 'security' : 'dashboard')}
            activeOpacity={0.7}
          >
            <Ionicons
              name={activeTab === 'dashboard' ? (isSecurity ? 'shield' : 'grid') : (isSecurity ? 'shield-outline' : 'grid-outline')}
              size={22}
              color={activeTab === 'dashboard' ? palette.active : palette.inactive}
            />
            <Text style={[styles.navLabel, { color: palette.inactive }, activeTab === 'dashboard' && [styles.navLabelActive, { color: palette.active }]]}>
              {isSecurity ? 'Overview' : 'Dashboard'}
            </Text>
          </TouchableOpacity>

          {/* 2. Tickets */}
          <TouchableOpacity
            style={[styles.navItem, activeTab === 'tickets' && styles.navItemActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'tickets' }}
            onPress={() => navigate('tickets')}
            activeOpacity={0.7}
          >
            <Ionicons
              name={activeTab === 'tickets' ? 'ticket' : 'ticket-outline'}
              size={22}
              color={activeTab === 'tickets' ? palette.active : palette.inactive}
            />
            <Text style={[styles.navLabel, { color: palette.inactive }, activeTab === 'tickets' && [styles.navLabelActive, { color: palette.active }]]}>
              Tickets
            </Text>
          </TouchableOpacity>

          {/* 3. Checklists (for soft services) or Stock, only when the role may open it */}
          {thirdTab === 'checklist' ? (
            <TouchableOpacity
              style={[styles.navItem, activeTab === 'checklist' && styles.navItemActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'checklist' }}
              onPress={() => navigate('checklist')}
              activeOpacity={0.7}
            >
              <Ionicons
                name={activeTab === 'checklist' ? 'checkbox' : 'checkbox-outline'}
                size={22}
                color={activeTab === 'checklist' ? palette.active : palette.inactive}
              />
              <Text style={[styles.navLabel, { color: palette.inactive }, activeTab === 'checklist' && [styles.navLabelActive, { color: palette.active }]]}>
                Checklists
              </Text>
            </TouchableOpacity>
          ) : thirdTab === 'stock' ? (
            <TouchableOpacity
              style={[styles.navItem, activeTab === 'stock' && styles.navItemActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'stock' }}
              onPress={() => navigate('stock')}
              activeOpacity={0.7}
            >
              <Ionicons
                name={activeTab === 'stock' ? 'cube' : 'cube-outline'}
                size={22}
                color={activeTab === 'stock' ? palette.active : palette.inactive}
              />
              <Text style={[styles.navLabel, { color: palette.inactive }, activeTab === 'stock' && [styles.navLabelActive, { color: palette.active }]]}>
                Stock
              </Text>
            </TouchableOpacity>
          ) : null}

          {/* 4. More */}
          <TouchableOpacity
            style={[styles.navItem, activeTab === 'more' && styles.navItemActive]}
            accessibilityRole="button"
            accessibilityLabel="More"
            onPress={() => { haptics.tap(); setShowDrawer(true); }}
            activeOpacity={0.7}
          >
            <Ionicons
              name="ellipsis-horizontal"
              size={22}
              color={activeTab === 'more' ? palette.active : palette.inactive}
            />
            <Text style={[styles.navLabel, { color: palette.inactive }, activeTab === 'more' && [styles.navLabelActive, { color: palette.active }]]}>
              More
            </Text>
          </TouchableOpacity>
        </SafeBlurView>
      </View>

      <GlobalNavigationDrawer
        visible={showDrawer}
        onClose={() => setShowDrawer(false)}
        propertyId={propertyId ?? ''}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    zIndex: 100,
  },
  navPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    paddingTop: 10,
    paddingBottom: 6,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    backgroundColor: 'rgba(14, 14, 22, 0.94)',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  navItem: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    gap: 3,
    minHeight: 44,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  navItemActive: {
    opacity: 1,
  },
  navLabel: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
    letterSpacing: -0.1,
  },
  navLabelActive: {
    color: '#FFF',
    fontWeight: '700',
  },
});
