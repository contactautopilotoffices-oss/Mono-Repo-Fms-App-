'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  Modal,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/hooks/useAuth';
import SignOutModal from '../ui/SignOutModal';
import AnimatedLogo from '@/components/shared/AnimatedLogo';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  runOnJS,
  Easing,
} from 'react-native-reanimated';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';

import { useThemedPalette, createThemedStyles, type ThemedPalette } from '@/components/shared/themedPalette';
import { useShowTasksEntry } from '@/components/tasks/TasksEntryButton';
import { isCreditFreeBookingRole } from '@/services/meetingRoomService';
import { isRouteAllowedForRole } from '@/utils/roleNavFilter';
const DRAWER_WIDTH = 288;

interface GlobalNavigationDrawerProps {
  visible: boolean;
  onClose: () => void;
  propertyId: string;
}

interface MenuItem {
  label: string;
  route: string;
  icon: string;
  color?: string;
}

interface MenuSection {
  title: string;
  badge?: { text: string; color: string };
  items: MenuItem[];
  color?: string;
}

export default function GlobalNavigationDrawer({ visible, onClose, propertyId }: GlobalNavigationDrawerProps) {
  const tp = useThemedPalette();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { signOut, membership } = useAuth();
  const [showSignOut, setShowSignOut] = useState(false);

  // Animation
  const translateX = useSharedValue(-DRAWER_WIDTH);
  const backdropOpacity = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      translateX.value = withTiming(0, { duration: 280, easing: Easing.out(Easing.cubic) });
      backdropOpacity.value = withTiming(0.5, { duration: 280 });
    } else {
      translateX.value = withTiming(-DRAWER_WIDTH, { duration: 220, easing: Easing.in(Easing.cubic) });
      backdropOpacity.value = withTiming(0, { duration: 220 });
    }
  }, [visible]);

  const closeDrawer = () => {
    translateX.value = withTiming(-DRAWER_WIDTH, { duration: 220, easing: Easing.in(Easing.cubic) });
    backdropOpacity.value = withTiming(0, { duration: 220 });
    setTimeout(onClose, 230);
  };

  // Swipe gesture to close
  const panGesture = Gesture.Pan()
    .activeOffsetX([-10, 10])
    .onUpdate((e) => {
      // Only allow swiping left (negative translationX)
      if (e.translationX < 0) {
        translateX.value = Math.max(e.translationX, -DRAWER_WIDTH);
        backdropOpacity.value = Math.max(0, 0.5 * (1 + e.translationX / DRAWER_WIDTH));
      }
    })
    .onEnd((e) => {
      // Close if swiped more than 1/3 or velocity is fast enough
      if (e.translationX < -DRAWER_WIDTH / 3 || e.velocityX < -500) {
        translateX.value = withTiming(-DRAWER_WIDTH, { duration: 180 });
        backdropOpacity.value = withTiming(0, { duration: 180 });
        runOnJS(onClose)();
      } else {
        // Snap back open
        translateX.value = withTiming(0, { duration: 180 });
        backdropOpacity.value = withTiming(0.5, { duration: 180 });
      }
    });

  const drawerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  // Get user role from membership
  const userRole = useMemo(() => {
    // Role at the open property (falls back to the first property / org role), same order as the layout guard.
    const here = membership?.properties?.find((p: any) => p.id === propertyId);
    const role = here?.role || membership?.properties?.[0]?.role || membership?.org_role || 'tenant';
    return role.toLowerCase();
  }, [membership, propertyId]);

  const navigateTo = (route: string) => {
    closeDrawer();
    // Absolute routes (e.g. the org-wide /tasks) are not under the property.
    setTimeout(() => router.push((route.startsWith('/') ? route : `/property/${propertyId}/${route}`) as any), 250);
  };

  // Define menu sections based on role - matching web app
  const menuSections = useMemo((): MenuSection[] => {
    // TENANT - matches TenantDashboard.tsx
    if (userRole === 'tenant') {
      return [
        {
          title: 'CORE',
          badge: { text: 'CLIENT', color: '#10B981' },
          items: [
            { label: 'Dashboard', route: 'dashboard', icon: 'grid-outline' },
            { label: 'My Requests', route: 'tenant/requests', icon: 'ticket-outline' },
            { label: 'Visitor Management', route: 'visitors', icon: 'people-outline' },
            { label: 'Meeting Rooms', route: 'rooms', icon: 'calendar-outline' },
          ],
        },
        {
          title: 'ACCOUNT',
          items: [
            { label: 'Settings', route: 'settings', icon: 'settings-outline' },
            { label: 'Profile', route: 'profile', icon: 'person-outline' },
          ],
        },
      ];
    }

    // STAFF - matches StaffDashboard.tsx
    if (userRole === 'staff' || userRole === 'maintenance_staff' || userRole === 'mst') {
      return [
        {
          title: userRole === 'staff' ? 'STAFF PORTAL' : 'MAINTENANCE PORTAL',
          items: [
            { label: 'Overview', route: 'dashboard', icon: 'grid-outline' },
            { label: 'Requests', route: 'tickets', icon: 'ticket-outline' },
            { label: 'Visitors', route: 'visitors', icon: 'people-outline' },
            { label: 'Diesel Logger', route: 'diesel', icon: 'flame-outline' },
            { label: 'Electricity Logger', route: 'electricity', icon: 'flash-outline' },
            { label: 'Water Logger', route: 'water', icon: 'water-outline' },
            { label: 'Checklists', route: 'checklist', icon: 'clipboard-outline' },
            { label: 'Asset Register', route: 'assets', icon: 'hardware-chip-outline' },
            { label: 'Gamification Info', route: 'gamification', icon: 'star-outline' },
          ],
        },
        {
          title: 'ACCOUNT',
          items: [
            { label: 'Settings', route: 'settings', icon: 'settings-outline' },
            { label: 'Profile', route: 'profile', icon: 'person-outline' },
          ],
        },
      ];
    }

    // PROPERTY ADMIN - matches PropertyAdminDashboard.tsx
    if (userRole === 'property_admin' || userRole === 'org_admin' || userRole === 'org_super_admin') {
      return [
        {
          title: 'CORE',
          badge: { text: 'ADMIN', color: '#3B82F6' },
          items: [
            { label: 'Dashboard', route: 'dashboard', icon: 'grid-outline' },
            { label: 'Requests', route: 'tickets', icon: 'ticket-outline' },
            { label: 'Reports', route: 'reports', icon: 'stats-chart-outline' },
          ],
        },
        {
          title: 'MANAGEMENT',
          items: [
            { label: 'User Directory', route: 'users', icon: 'people-outline' },
            { label: 'Visitors', route: 'visitors', icon: 'walk-outline' },
            { label: 'Meeting Rooms', route: 'rooms', icon: 'calendar-outline' },
            { label: 'Diesel Logger', route: 'diesel', icon: 'flame-outline' },
            { label: 'Electricity', route: 'electricity', icon: 'flash-outline' },
            { label: 'Water', route: 'water', icon: 'water-outline' },
            { label: 'Cafeteria', route: 'cafeteria', icon: 'fast-food-outline' },
            { label: 'Stock', route: 'stock', icon: 'cube-outline' },
            { label: 'Procurement', route: 'procurement', icon: 'cart-outline' },
            { label: 'Checklists', route: 'checklist', icon: 'clipboard-outline' },
            { label: 'Asset Register', route: 'assets', icon: 'hardware-chip-outline' },
            { label: 'PPM', route: 'ppm', icon: 'calendar-clear-outline' },
            { label: 'Escalation', route: 'escalation', icon: 'git-branch-outline' },
          ],
        },
        {
          title: 'SYSTEM',
          items: [
            { label: 'Settings', route: 'settings', icon: 'settings-outline' },
            { label: 'Profile', route: 'profile', icon: 'person-outline' },
          ],
        },
      ];
    }

    // SECURITY - matches SecurityDashboard.tsx
    if (userRole === 'security' || userRole === 'security_guard') {
      return [
        {
          title: 'SECURITY',
          badge: { text: 'SECURITY', color: '#3B82F6' },
          items: [
            { label: 'Overview', route: 'security', icon: 'shield-outline', color: '#3B82F6' },
            { label: 'Requests', route: 'tickets', icon: 'ticket-outline' },
            { label: 'Check In / Out', route: 'visitors', icon: 'log-in-outline', color: '#10B981' },
            { label: 'Visitor Registry', route: 'visitors', icon: 'people-outline' },
            { label: 'Diesel Logger', route: 'diesel', icon: 'flame-outline' },
            { label: 'Water', route: 'water', icon: 'water-outline' },
            { label: 'Checklists', route: 'checklist', icon: 'clipboard-outline' },
          ],
        },
        {
          title: 'SYSTEM',
          items: [
            { label: 'Settings', route: 'settings', icon: 'settings-outline' },
            { label: 'Profile', route: 'profile', icon: 'person-outline' },
          ],
        },
      ];
    }

    // SUPER TENANT - matches SuperTenantDashboard.tsx
    if (userRole === 'super_tenant') {
      return [
        {
          title: 'CORE',
          badge: { text: 'SUPER CLIENT', color: '#8B5CF6' },
          items: [
            { label: 'Dashboard', route: 'dashboard', icon: 'grid-outline' },
            { label: 'My Requests', route: 'tenant/requests', icon: 'ticket-outline' },
          ],
        },
        {
          title: 'SERVICES',
          items: [
            { label: 'Visitor Management', route: 'visitors', icon: 'people-outline' },
            { label: 'Meeting Rooms', route: 'rooms', icon: 'calendar-outline' },
          ],
        },
        {
          title: 'ACCOUNT',
          items: [
            { label: 'Settings', route: 'settings', icon: 'settings-outline' },
            { label: 'Profile', route: 'profile', icon: 'person-outline' },
          ],
        },
      ];
    }

    // MASTER ADMIN
    if (userRole === 'master_admin') {
      return [
        {
          title: 'ADMIN',
          badge: { text: 'MASTER ADMIN', color: '#EF4444' },
          items: [
            { label: 'Dashboard', route: 'dashboard', icon: 'grid-outline' },
            { label: 'All Requests', route: 'tickets', icon: 'ticket-outline' },
          ],
        },
        {
          title: 'MANAGEMENT',
          items: [
            { label: 'User Directory', route: 'users', icon: 'people-outline' },
            { label: 'Visitors', route: 'visitors', icon: 'walk-outline' },
            { label: 'Diesel Logger', route: 'diesel', icon: 'flame-outline', color: '#F97316' },
            { label: 'Electricity', route: 'electricity', icon: 'flash-outline' },
            { label: 'Water', route: 'water', icon: 'water-outline' },
            { label: 'Cafeteria', route: 'cafeteria', icon: 'fast-food-outline' },
            { label: 'Stock', route: 'stock', icon: 'cube-outline' },
            { label: 'Procurement', route: 'procurement', icon: 'cart-outline' },
            { label: 'Asset Register', route: 'assets', icon: 'hardware-chip-outline' },
            { label: 'Escalation', route: 'escalation', icon: 'git-branch-outline' },
          ],
        },
        {
          title: 'SYSTEM',
          items: [
            { label: 'Settings', route: 'settings', icon: 'settings-outline' },
            { label: 'Profile', route: 'profile', icon: 'person-outline' },
          ],
        },
      ];
    }

    // DEFAULT - Fallback for unknown roles
    return [
      {
        title: 'NAVIGATION',
        items: [
          { label: 'Dashboard', route: 'dashboard', icon: 'grid-outline' },
          { label: 'Requests', route: 'tickets', icon: 'ticket-outline' },
          { label: 'Visitors', route: 'visitors', icon: 'walk-outline' },
          { label: 'Settings', route: 'settings', icon: 'settings-outline' },
        ],
      },
    ];
  }, [userRole]);

  // Task Manager & HR: inject org-wide items
  const showTasks = useShowTasksEntry();
  const withTasks = useMemo((): MenuSection[] => {
    if (menuSections.length === 0) return menuSections;
    const [first, ...rest] = menuSections;
    const items = [...first.items];
    const at = items.findIndex((i) => i.route === 'tickets' || i.route === 'tenant/requests');
    let injectIndex = at === -1 ? Math.min(1, items.length) : at + 1;

    if (showTasks && !items.some((i) => i.route === '/tasks')) {
      items.splice(injectIndex, 0, { label: 'Tasks', route: '/tasks', icon: 'checkbox-outline' });
      injectIndex += 1;
    }

    if (!items.some((i) => i.route === '/hr')) {
      items.splice(injectIndex, 0, { label: 'HR & Grievance', route: '/hr', icon: 'shield-checkmark-outline' });
      injectIndex += 1;
    }

    if (!items.some((i) => i.route === '/meetings')) {
      items.splice(injectIndex, 0, { label: 'Meeting Assistant', route: '/meetings', icon: 'mic-outline' });
      injectIndex += 1;
    }

    if (!items.some((i) => i.route === '/petty-cash')) {
      items.splice(injectIndex, 0, { label: 'Petty Cash Wallet', route: '/petty-cash', icon: 'wallet-outline' });
    }

    return [{ ...first, items }, ...rest];
  }, [menuSections, showTasks]);

  // HR and CRM teams book meeting rooms across the org's properties, without credits (web DashboardSidebar
  // "Book Meeting Room": same role test on the user's role or org role). Goes in the last (system) section.
  const showBookRoom = isCreditFreeBookingRole(userRole) || isCreditFreeBookingRole(membership?.org_role);
  const sections = useMemo((): MenuSection[] => {
    let base = withTasks;
    if (showBookRoom && base.length > 0 && !base.some((s) => s.items.some((i) => i.route === '/book-room'))) {
      const lastIndex = base.length - 1;
      const last = base[lastIndex];
      const items = [{ label: 'Book Meeting Room', route: '/book-room', icon: 'calendar-outline' }, ...last.items];
      base = [...base.slice(0, lastIndex), { ...last, items }];
    }
    // Hide screens the property layout guard would bounce for this role (utils/roleNavFilter).
    return base
      .map((s) => ({ ...s, items: s.items.filter((i) => isRouteAllowedForRole(i.route, userRole)) }))
      .filter((s) => s.items.length > 0);
  }, [withTasks, showBookRoom, userRole]);

  if (!visible) return null;

  return (
    <>
      <Modal visible={visible} transparent animationType="none" onRequestClose={closeDrawer} statusBarTranslucent>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <View style={styles.container}>
            {/* Backdrop - tap to close */}
            <Animated.View style={[StyleSheet.absoluteFillObject, { backgroundColor: '#000' }, backdropStyle]}>
              <Pressable style={StyleSheet.absoluteFillObject} onPress={closeDrawer} />
            </Animated.View>

            {/* Drawer Panel with swipe gesture */}
            <GestureDetector gesture={panGesture}>
              <Animated.View style={[styles.drawerPanel, { paddingTop: insets.top + 16 }, drawerStyle]}>
                {/* Header */}
                <View style={styles.drawerHeader}>
                  <View style={styles.drawerLogoContainer}>
                    <AnimatedLogo size="lg" />
                  </View>
                  <TouchableOpacity onPress={closeDrawer} style={styles.drawerCloseBtn}>
                    <Ionicons name="close" size={24} color={tp.text} />
                  </TouchableOpacity>
                </View>

                <ScrollView showsVerticalScrollIndicator={false}>
                  {sections.map((section, sectionIndex) => (
                    <View key={section.title} style={sectionIndex > 0 ? styles.sectionContainer : undefined}>
                      {/* Section Header */}
                      <View style={styles.sectionHeader}>
                        {section.badge && (
                          <View style={[styles.roleBadge, { backgroundColor: section.badge.color + '20' }]}>
                            <Text style={[styles.roleBadgeText, { color: section.badge.color }]}>
                              {section.badge.text}
                            </Text>
                          </View>
                        )}
                        <Text style={[styles.sectionTitle, section.color && { color: section.color }]}>
                          {section.title}
                        </Text>
                      </View>

                      {/* Section Items */}
                      {section.items.map((item) => (
                        <TouchableOpacity
                          key={item.route + item.label}
                          style={styles.menuItem}
                          onPress={() => navigateTo(item.route)}
                        >
                          <View style={styles.menuItemContent}>
                            <Ionicons
                              name={item.icon as any}
                              size={20}
                              color={item.color || tp.icon(0.6)}
                            />
                            <Text style={[styles.menuItemLabel, item.color && { color: item.color }]}>
                              {item.label}
                            </Text>
                          </View>
                          <Ionicons name="chevron-forward" size={16} color={tp.icon(0.3)} />
                        </TouchableOpacity>
                      ))}
                    </View>
                  ))}

                  {/* Sign Out */}
                  <TouchableOpacity
                    style={styles.signOutBtn}
                    onPress={() => setShowSignOut(true)}
                  >
                    <Ionicons name="log-out-outline" size={20} color="#EF4444" />
                    <Text style={styles.signOutText}>Sign Out</Text>
                  </TouchableOpacity>
                </ScrollView>
              </Animated.View>
            </GestureDetector>
          </View>
        </GestureHandlerRootView>
      </Modal>

      <SignOutModal
        visible={showSignOut}
        onClose={() => setShowSignOut(false)}
        onSignOut={async () => {
          setShowSignOut(false);
          onClose();
          await signOut();
        }}
      />
    </>
  );
}

const makeStyles = (tp: ThemedPalette) => StyleSheet.create({
  container: { flex: 1, flexDirection: 'row' },
  drawerPanel: {
    width: DRAWER_WIDTH,
    height: '100%',
    backgroundColor: tp.surface('#0B0B0F'),
    borderRightWidth: 1,
    borderRightColor: tp.line(0.08),
    paddingHorizontal: 14,
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
    marginTop: 8,
    paddingTop: 16,
    paddingBottom: 12,
  },
  drawerLogoContainer: {
    flex: 1,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  drawerLogo: {
    width: 130,
    height: 36,
    resizeMode: 'contain',
    // Bright appearance on dark background
    shadowColor: '#FFFFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 4,
  },
  drawerCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: tp.fill(0.05),
    justifyContent: 'center',
    alignItems: 'center'
  },
  sectionContainer: { marginTop: 24 },
  sectionHeader: { marginBottom: 8, paddingHorizontal: 8 },
  roleBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: 'flex-start',
    marginBottom: 8
  },
  roleBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.5
  },
  sectionTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: tp.ink(0.35),
    letterSpacing: 1.5
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: 12,
    marginBottom: 2,
  },
  menuItemContent: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  menuItemLabel: { fontSize: 15, fontWeight: '500', color: tp.text },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 32,
    marginBottom: 40,
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: tp.line(0.1),
  },
  signOutText: { color: '#EF4444', fontWeight: '600', fontSize: 15 },
});
const useStyles = createThemedStyles(makeStyles);
