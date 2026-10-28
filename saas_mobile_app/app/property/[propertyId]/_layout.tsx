// @ts-nocheck
'use client';
import React, { useState, useEffect, useMemo } from 'react';
import { useGlobalSearchParams, usePathname, useRouter, Slot } from 'expo-router';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/hooks/useAuth';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/utils/queryKeys';
import { isAwaitingApproval } from '@/types/membership';
import { Colors } from '@/constants/Colors';
import { useTheme } from '@/context';
import {
  checkPropertyAccess,
  getRoleAllowedPaths,
  getRoleDefaultPath,
} from '@/utils/api/mobileApi';
import { CAPABILITY_MATRIX } from '@/constants/capabilities';
import { CapabilityDomain } from '@/types/rbac';
import {
  LayoutDashboard,
  Ticket,
  Users,
  UserCheck,
  DoorOpen,
  Fuel,
  Zap,
  Droplets,
  Package,
  ArrowUpCircle,
  FileText,
  Settings,
  LogOut,
  ClipboardList,
  Wrench,
  Shield,
  ShoppingBag,
  UtensilsCrossed,
} from 'lucide-react-native';
import SkeletonLoader from '@/components/ui/SkeletonLoader';
import DashboardSkeleton from '@/components/dashboard/lovable/SkeletonLoader';
import ContentSkeletonLoader from '@/components/dashboard/lovable/ContentSkeletonLoader';
import WeatherBackground from '@/components/dashboard/WeatherBackground';
import TicketListItemSkeleton from '@/components/tickets/TicketListItemSkeleton';
import ChecklistSkeleton from '@/components/checklist/ChecklistSkeleton';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { Ionicons } from '@expo/vector-icons';
import { TicketCreateModal } from '../../../components/tickets/TicketCreateModal';
import AnimatedLogo from '@/components/shared/AnimatedLogo';

import SafeBlurView from '@/components/ui/SafeBlurView';
import GlobalBottomNav from '@/components/shared/GlobalBottomNav';
import TenantBottomNav from '@/components/tenant/TenantBottomNav';

// ---- Layout Constants ----
const SIDEBAR_WIDTH = 288;

// ---- Mobile-only roles (full-screen, no sidebar) ----
// DEPRECATED: All roles now use the unified sidebar layout with capability-based filtering.
const MOBILE_ROLES: string[] = [];

// ---- Roles that render their own full-screen dashboard with internal sidebar ----
// DEPRECATED: All roles now use the unified sidebar layout with capability-based filtering.
const FULL_DASHBOARD_ROLES: string[] = [];

// ---- Full-screen routes for full-dashboard roles (no sidebar) ----
const FULL_SCREEN_ROUTES = [
  'staff', 'soft_service_manager',
  'property_admin', 'lovable-admin', 'lovable-super-admin', 'settings', 'profile', 'tickets', 'index', 'stock',
  'tenant', 'rooms', 'visitors', 'requests', 'checklist', 'checklist/scan',
];

// Sidebar context so child screens can toggle the layout sidebar
export const SidebarToggleContext = React.createContext<(() => void) | null>(null);
export function useSidebarToggle() {
  return React.useContext(SidebarToggleContext);
}

// ---- Property Context ----
export const PropertyContext = React.createContext<{
  propertyName: string;
  propertyRole: string | null;
  propertyCode?: string;
} | null>(null);

export function usePropertyContext() {
  const ctx = React.useContext(PropertyContext);
  if (!ctx) throw new Error('usePropertyContext must be used within PropertyLayout');
  return ctx;
}

// ---- Nav Item Types ----
type NavItem = {
  label: string;
  route: string;
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
  domain?: CapabilityDomain;
};

// ---- Navigation Structure (matches web sidebar) ----
// Each item maps to a capability domain so we can filter by role permissions.
const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard',         route: 'dashboard',    icon: LayoutDashboard, domain: 'dashboards' },
  { label: 'Tickets',           route: 'tickets',      icon: Ticket,          domain: 'tickets' },
  { label: 'Flow Map',          route: 'flow-map',     icon: ArrowUpCircle,   domain: 'tickets' },
  { label: 'User Directory',    route: 'users',        icon: Users,           domain: 'users' },
  { label: 'Visitors',          route: 'visitors',     icon: UserCheck,       domain: 'visitors' },
  { label: 'Security',          route: 'security',     icon: Shield,          domain: 'security' },
  { label: 'Meeting Rooms',     route: 'rooms',        icon: DoorOpen,        domain: 'properties' },
  { label: 'Diesel',           route: 'diesel',       icon: Fuel,            domain: 'assets' },
  { label: 'Electricity',       route: 'electricity',  icon: Zap,             domain: 'assets' },
  { label: 'Water',             route: 'water',        icon: Droplets,        domain: 'water' },
  { label: 'Cafeteria',         route: 'cafeteria',    icon: UtensilsCrossed, domain: 'cafeteria' },
  { label: 'Stock / Inventory', route: 'stock',        icon: Package,         domain: 'stock' },
  { label: 'Procurement',       route: 'procurement',  icon: ShoppingBag,     domain: 'procurement' },
  { label: 'SOPs & Checklists', route: 'checklist',    icon: ClipboardList,   domain: 'sop' },
  { label: 'PPM',               route: 'ppm',          icon: Wrench,          domain: 'reports' },
  { label: 'Reports',           route: 'reports',      icon: FileText,        domain: 'reports' },
  { label: 'Settings',          route: 'settings',     icon: Settings },
];

const NAV_SECTIONS: { label: string; routes: string[] }[] = [
  { label: 'OPERATIONS', routes: ['dashboard', 'tickets', 'flow-map', 'users', 'visitors', 'security', 'rooms'] },
  { label: 'UTILITIES',  routes: ['diesel', 'electricity', 'water', 'cafeteria', 'stock', 'procurement', 'checklist', 'ppm', 'reports'] },
];

// ---- Get User Initials ----
function getInitials(name: string): string {
  return (
    name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || 'U'
  );
}

// ---- Sidebar ----
function getFilteredNavItems(role: string): NavItem[] {
  const capabilities = CAPABILITY_MATRIX[role as keyof typeof CAPABILITY_MATRIX] || {};
  return NAV_ITEMS.filter((item) => {
    if (!item.domain) return true;
    return capabilities[item.domain]?.includes('view');
  });
}

function Sidebar({
  currentRoute,
  onNewRequest,
  collapsed,
  onToggle,
  role,
  isMobile,
  onNavigate,
}: {
  currentRoute: string;
  onNewRequest: () => void;
  collapsed: boolean;
  onToggle: () => void;
  role: string;
  isMobile: boolean;
  onNavigate: () => void;
}) {
  const { user, signOut } = useAuth();
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const pathname = usePathname();

  const { theme } = useTheme();
  const router = useRouter();

  const handleNavigate = (route: string) => {
    // Dynamically parse propertyId from the pathname to avoid stale closure issues
    let activePropertyId = propertyId;
    if (pathname) {
      const parts = pathname.split('/');
      const propIdx = parts.indexOf('property');
      if (propIdx !== -1 && parts.length > propIdx + 1) {
        activePropertyId = parts[propIdx + 1];
      }
    }
    
    console.log(`[VERIFICATION LOG] Sidebar Navigating | Route: ${route} | Layout PropertyId: ${propertyId} | Sidebar Parsed PropertyId: ${activePropertyId}`);
    
    if (route.startsWith('/')) {
      if (route === '/new-request') {
        onNewRequest();
      } else {
        router.push(route as never);
      }
    } else {
      if (onNavigate) onNavigate();
      router.push(`/property/${activePropertyId}/${route}` as never);
    }
  };

  const isDark = theme === 'dark';
  const borderColor = isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0';
  const textPrimary = isDark ? '#F8FAFC' : '#1A2332';
  const textSecondary = isDark ? 'rgba(230,235,238,0.5)' : 'rgba(26,35,50,0.5)';
  const primary = '#708F96';

  const currentW = isMobile ? (collapsed ? 0 : SIDEBAR_WIDTH) : (collapsed ? 72 : SIDEBAR_WIDTH);
  const sidebarLeft = isMobile ? (collapsed ? -SIDEBAR_WIDTH : 0) : 0;

  const filteredItems = getFilteredNavItems(role);
  const operationsItems = filteredItems.filter((i) => NAV_SECTIONS[0].routes.includes(i.route));
  const utilitiesItems = filteredItems.filter((i) => NAV_SECTIONS[1].routes.includes(i.route));

  const renderNavItem = (item: NavItem) => {
    const isActive =
      currentRoute === item.route ||
      (item.route === 'dashboard' && (currentRoute === 'dashboard' || currentRoute === 'index'));
    const Icon = item.icon;

    if (collapsed) {
      return (
        <TouchableOpacity
          key={item.route}
          style={[styles.navItemCollapsed, isActive && styles.navItemCollapsedActive]}
          onPress={() => handleNavigate(item.route)}
          activeOpacity={0.7}
        >
          <View style={styles.navItemIconCentered}>
            <Icon
              size={18}
              color={isActive ? '#FFFFFF' : (isDark ? 'rgba(230,235,238,0.45)' : 'rgba(26,35,50,0.45)')}
              strokeWidth={1.5}
            />
          </View>
        </TouchableOpacity>
      );
    }

    return (
      <TouchableOpacity
        key={item.route}
        style={styles.navItem}
        onPress={() => handleNavigate(item.route)}
        activeOpacity={0.7}
      >
        <View style={styles.navItemInner}>
          <Icon
            size={18}
            color={isActive ? '#FFFFFF' : (isDark ? 'rgba(230,235,238,0.55)' : 'rgba(26,35,50,0.55)')}
            strokeWidth={1.5}
          />
          <Text
            style={[
              styles.navItemLabel,
              { color: isActive ? '#FFFFFF' : (isDark ? 'rgba(230,235,238,0.75)' : 'rgba(26,35,50,0.75)') },
            ]}
          >
            {item.label}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View
      style={[styles.sidebar, {
        borderRightColor: borderColor,
        width: currentW,
        left: sidebarLeft,
        backgroundColor: '#0B0B0F',
      }]}
    >
      {/* Header: Logo + close/collapse */}
      <View style={styles.sidebarHeader}>
        {!collapsed ? <AnimatedLogo size="lg" /> : <AnimatedLogo size="md" />}
        <TouchableOpacity
          style={[styles.collapseBtn, { backgroundColor: 'rgba(255,255,255,0.06)' }]}
          onPress={onToggle}
          activeOpacity={0.7}
        >
          <Ionicons
            name={isMobile ? 'close-outline' : (collapsed ? 'menu-outline' : 'chevron-back-outline')}
            size={isMobile ? 24 : (collapsed ? 20 : 16)}
            color="rgba(255,255,255,0.5)"
          />
        </TouchableOpacity>
      </View>

      {/* Navigation */}
      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingVertical: 4, paddingHorizontal: collapsed ? 10 : 12 }}
      >
        {/* OPERATIONS */}
        {operationsItems.length > 0 && !collapsed && (
          <Text style={[styles.sectionLabel, { color: textSecondary }]}>OPERATIONS</Text>
        )}
        {operationsItems.map(renderNavItem)}

        {/* UTILITIES */}
        {utilitiesItems.length > 0 && !collapsed && (
          <Text style={[styles.sectionLabel, { color: textSecondary }]}>UTILITIES</Text>
        )}
        {utilitiesItems.map(renderNavItem)}
      </ScrollView>

      {/* Bottom: Logout only */}
      <View style={[styles.sidebarBottom, { borderTopColor: 'rgba(255,255,255,0.06)' }]}>
        <TouchableOpacity
          style={styles.logoutRow}
          onPress={async () => {
            await signOut();
            router.replace('/login');
          }}
          activeOpacity={0.7}
        >
          <LogOut size={16} color="#EF4444" strokeWidth={1.5} />
          {!collapsed && <Text style={styles.logoutText}>Logout</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ---- UUID validation helper ----
function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

/** How long an "allowed" property-access decision is reused without re-checking. */
const ACCESS_CHECK_STALE_MS = 5 * 60 * 1000;

const PROPERTY_ADMIN_OR_HIGHER_ROLES = [
  'property_admin', 'admin', 'manager', 'property_manager', 'facility_manager', 'spoc', 'administrator',
  'org_super_admin', 'org_admin', 'owner',
];

/**
 * The layout's access decision from the server response + membership.
 * Unchanged rules from the previous effect, including the membership
 * defense-in-depth fallback when the server check fails (may be RLS).
 * `guardPath` says whether the role path guard applies (it did not for the
 * org-wide 'all' admin fallback).
 */
function decidePropertyAccess(
  data: { authorized: boolean; role?: string | null },
  membership: any,
  propertyId: string
): { authorized: boolean; role: string | null; guardPath: boolean } {
  if (data.authorized) {
    return { authorized: true, role: data.role ?? '', guardPath: true };
  }

  // ---- DEFENSE-IN-DEPTH: checkPropertyAccess failed (may be RLS)
  // Try membership data as the fallback before declaring unauthorized.
  // This is the core fix for the blank-screen bug: when membership loaded
  // after the initial render, propMembership was null, role was "",
  // and isMobileRole was false → admin sidebar with blank Slot.
  const propMembership = membership?.properties?.find((p: any) => p.id === propertyId);
  const membershipRole = propMembership?.role ?? null;

  if (propertyId === 'all') {
    const isPropAdminOrHigher = membership?.properties?.some((p: any) =>
      PROPERTY_ADMIN_OR_HIGHER_ROLES.includes((p.role || '').toLowerCase())
    );
    if (isPropAdminOrHigher) {
      return { authorized: true, role: 'property_admin', guardPath: false };
    }
  }

  if (membershipRole && MOBILE_ROLES.includes(membershipRole)) {
    return { authorized: true, role: membershipRole, guardPath: false };
  }
  if (membershipRole) {
    // Path guard for non-mobile roles
    return { authorized: true, role: membershipRole, guardPath: true };
  }

  return { authorized: false, role: null, guardPath: false };
}

// ---- Property Layout ----
export default function PropertyLayout() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const pathname = usePathname();

  React.useEffect(() => {
    console.log(`[VERIFICATION LOG] PropertyLayout Rendered | Current Route: ${pathname} | Current PropertyId: ${propertyId}`);
  }, [pathname, propertyId]);

  const { user, membership, isLoading: authLoading, signOut } = useAuth();
  const { theme } = useTheme();
  const colors = Colors[theme];
  const { width: windowWidth } = useWindowDimensions();
  const isMobile = windowWidth < 768;

  const [ticketModalVisible, setTicketModalVisible] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(isMobile);

  // Auto-collapse/expand sidebar when screen size changes
  useEffect(() => {
    setSidebarCollapsed(isMobile);
  }, [isMobile]);

  // ---- Access check via web API (mirrors GET /api/auth/property-access) ----
  // Previously an effect with `pathname` in its deps re-ran the network check on
  // EVERY navigation inside the property, and on every new membership object.
  // It is now a cached query keyed on user + property (+ the user's membership
  // role for it), so:
  //  - navigation inside a property costs no network call (the role path guard
  //    below re-runs on pathname, locally);
  //  - a cold start paints from the persisted "allowed" decision while the check
  //    revalidates in the background, and a background "denied" replaces it;
  //  - a denial is never trusted from cache (staleTime 0, never persisted).

  // Torn State Synchronization Guard: parse propertyId from pathname to detect
  // Expo Router transitions where the search param lags the path.
  const pathParts = pathname.split('/').filter(Boolean);
  const pathPropertyId = pathParts[0] === 'property' ? pathParts[1] : null;
  const isTornState =
    !!pathPropertyId && propertyId !== 'all' && pathPropertyId !== 'all' && pathPropertyId !== propertyId;

  const awaitingApproval = isAwaitingApproval(membership);
  const isValidPropertyId = !!propertyId && (isUuid(propertyId) || propertyId === 'all');

  const propMembershipForCheck = membership?.properties?.find((p) => p.id === propertyId);
  const membershipFingerprint = `${membership?.org_role ?? ''}|${propMembershipForCheck?.role ?? 'none'}`;

  const accessEnabled =
    !authLoading && !!user && !!membership && !awaitingApproval && isValidPropertyId;

  const accessQuery = useQuery({
    queryKey: queryKeys.property.access(user?.id ?? '', propertyId ?? '', membershipFingerprint),
    // Pass user from AuthContext so checkPropertyAccess doesn't need to re-hydrate
    // the session — the AuthContext client has it; the mobileApi singleton may not.
    queryFn: () => checkPropertyAccess(propertyId, user),
    enabled: accessEnabled,
    // Trust an "allowed" for 5 minutes; always re-check a "denied".
    staleTime: (query) => (query.state.data?.authorized ? ACCESS_CHECK_STALE_MS : 0),
    retry: 0, // checkPropertyAccess never throws; network failures come back as denied
    refetchOnMount: true,
  });

  const accessData = accessEnabled ? accessQuery.data : undefined;

  // Same decision rules as before, now derived instead of stored.
  const accessDecision = useMemo(() => {
    if (accessEnabled && accessQuery.isError) {
      return { authorized: false, role: null, guardPath: false };
    }
    if (!accessData) return null;
    return decidePropertyAccess(accessData, membership, propertyId);
  }, [accessEnabled, accessQuery.isError, accessData, membership, propertyId]);

  let accessState: { authorized: boolean | null; role: string | null; checking: boolean };
  if (!authLoading && user && !awaitingApproval && !isValidPropertyId) {
    accessState = { authorized: false, role: null, checking: false };
  } else if (accessDecision) {
    accessState = {
      authorized: accessDecision.authorized,
      role: accessDecision.role,
      // Keep the gate up while a cached/previous denial is being re-checked.
      checking: !accessDecision.authorized && accessQuery.isFetching,
    };
  } else {
    accessState = { authorized: null, role: null, checking: true };
  }

  // ---- Redirects that do not need the access check ----
  useEffect(() => {
    if (isTornState || authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    // USER APPROVAL GATE (web property layout 1.5): a non-master-admin who is not approved
    // goes to the waiting room instead of into the workspace.
    if (awaitingApproval) {
      router.replace('/waiting-approval');
    }
  }, [isTornState, authLoading, user, awaitingApproval, router]);

  // ---- Role path guards (exact match to web layout) — local, no network ----
  const decidedRole = accessDecision?.authorized ? accessDecision.role : null;
  const guardPath = !!accessDecision?.authorized && accessDecision.guardPath;
  useEffect(() => {
    if (isTornState || !guardPath || decidedRole === null || !propertyId) return;
    if (MOBILE_ROLES.includes(decidedRole)) return;
    const allowedPaths = getRoleAllowedPaths(decidedRole, propertyId);
    const isPathAllowed = allowedPaths.some(
      (allowed) => pathname.startsWith(allowed) || pathname === allowed
    );
    if (!isPathAllowed) {
      const defaultPath = getRoleDefaultPath(decidedRole, propertyId);
      console.log(`[PropertyLayout] Path not allowed — redirecting to: ${defaultPath}`);
      router.replace(defaultPath as never);
    }
  }, [isTornState, guardPath, decidedRole, propertyId, pathname, router]);

  const propertyInfo = useMemo(() => {
    if (!membership?.properties)
      return { propertyName: '', propertyRole: null, propertyCode: undefined };
    const prop = membership.properties.find((p) => p.id === propertyId);
    return {
      propertyName: prop?.name ?? '',
      propertyRole: prop?.role ?? null,
      propertyCode: prop?.code,
    };
  }, [membership, propertyId]);

  const currentRoute = useMemo(() => {
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length === 2 && parts[0] === 'property') return 'index';
    return parts[parts.length - 1] ?? 'index';
  }, [pathname]);

  const isFullScreen = useMemo(() => {
    if (FULL_SCREEN_ROUTES.includes(currentRoute)) return true;
    
    const parts = pathname.split('/').filter(Boolean);
    const ticketsIdx = parts.indexOf('tickets');
    if (ticketsIdx !== -1 && ticketsIdx === parts.length - 2) {
      return true;
    }
    
    return false;
  }, [currentRoute, pathname]);

  if (authLoading || accessState.checking || (user && !membership)) {
    if (currentRoute === 'index' || currentRoute === 'dashboard') {
      return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <LinearGradient
            colors={['#1c2135', '#0f121e', '#07090e']}
            style={StyleSheet.absoluteFillObject}
          />
          <WeatherBackground condition={undefined} />
          <DashboardSkeleton />
          <GlobalBottomNav />
        </View>
      );
    }
    
    if (currentRoute === 'tickets') {
      return (
        <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 60 }}>
          {[1, 2, 3, 4, 5].map((i) => (
            <TicketListItemSkeleton key={i} />
          ))}
          <GlobalBottomNav />
        </View>
      );
    }

    if (currentRoute === 'checklist') {
      return (
        <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 60 }}>
          <ChecklistSkeleton />
          <GlobalBottomNav />
        </View>
      );
    }

    return (
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 60 }}>
        <SkeletonLoader type="list" count={5} />
        <GlobalBottomNav />
      </View>
    );
  }

  if (!user) {
    return null;
  }

  const propMembership = membership?.properties?.find((p) => p.id === propertyId);
  const membershipRole = propMembership?.role ?? null;

  let role = accessState.authorized === true
    ? (accessState.role ?? membershipRole ?? '')
    : (membershipRole ?? '');

  if (propertyId === 'all' && accessState.authorized) {
    role = 'property_admin';
  }

  if (!role && accessState.authorized === false) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000', padding: 24 }}>
        <View style={styles.errorIcon}>
          <Text style={styles.errorIconText}>!</Text>
        </View>
        <Text style={styles.errorTitle}>Access Denied</Text>
        <Text style={styles.errorMessage}>
          You don't have permission to access this property. Contact your administrator.
        </Text>
      </View>
    );
  }

  const isTenantRoute = pathname?.includes('/tenant');
  const showTenantNav = role === 'tenant' || role === 'super_tenant' || isTenantRoute;

  if (isFullScreen) {
    return (
      <PropertyContext.Provider value={propertyInfo}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <Slot />
          {showTenantNav ? <TenantBottomNav /> : <GlobalBottomNav />}
        </View>
      </PropertyContext.Provider>
    );
  }

  return (
    <PropertyContext.Provider value={propertyInfo}>
      <SidebarToggleContext.Provider value={() => setSidebarCollapsed(c => !c)}>
        <View style={styles.container}>
          {/* Mobile backdrop when sidebar expanded */}
          {isMobile && !sidebarCollapsed && (
            <Pressable
              style={styles.mobileBackdrop}
              onPress={() => setSidebarCollapsed(true)}
            />
          )}

          {/* Persistent Sidebar */}
          <Sidebar
            currentRoute={currentRoute}
            onNewRequest={() => setTicketModalVisible(true)}
            collapsed={sidebarCollapsed}
            onToggle={() => setSidebarCollapsed(c => !c)}
            role={role}
            isMobile={isMobile}
            onNavigate={() => setSidebarCollapsed(true)}
          />

          {/* Content — children render here via Expo Router file-based routing */}
          <View style={[styles.contentArea, {
            backgroundColor: colors.background,
            marginLeft: isMobile ? 0 : (sidebarCollapsed ? 72 : SIDEBAR_WIDTH),
          }]}>
            <Slot />
          </View>

          {/* New Request — ticket modal with AI classification */}
          <TicketCreateModal
            isOpen={ticketModalVisible}
            onClose={() => setTicketModalVisible(false)}
            propertyId={propertyId ?? ''}
            organizationId={membership?.org_id ?? ''}
            role={
              membershipRole === 'org_super_admin' ? 'super_admin'
              : membershipRole === 'property_admin' ? 'admin'
              : (membershipRole === 'tenant' || membershipRole === 'super_tenant' || membershipRole === 'client') ? 'tenant'
              : 'staff'
            }
          />
          {showTenantNav ? <TenantBottomNav /> : <GlobalBottomNav />}
        </View>
      </SidebarToggleContext.Provider>
    </PropertyContext.Provider>
  );
}

// ---- Styles ----
const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
  },
  mobileBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    zIndex: 1,
  },
  sidebar: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: SIDEBAR_WIDTH,
    borderRightWidth: 1,
    zIndex: 2,
    overflow: 'hidden',
  },
  contentArea: {
    flex: 1,
    marginLeft: SIDEBAR_WIDTH,
    zIndex: 1,
  },
  sidebarHeader: {
    paddingTop: 16,
    paddingHorizontal: 14,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  collapseBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  sectionLabel: {
    fontFamily: 'Poppins-Bold',
    fontSize: 9,
    letterSpacing: 1.5,
    marginBottom: 6,
    marginTop: 20,
    marginLeft: 4,
  },
  navItem: {
    marginVertical: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    overflow: 'hidden',
  },
  navItemCollapsed: {
    marginVertical: 2,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  navItemCollapsedActive: {
    backgroundColor: 'rgba(112,143,150,0.12)',
  },
  navItemInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  navItemIconCentered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  navItemLabel: {
    fontFamily: 'Urbanist-Medium',
    fontSize: 14,
    letterSpacing: 0.1,
  },
  sidebarBottom: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 24,
  },

  logoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 4,
  },
  logoutText: {
    fontFamily: 'Urbanist-Medium',
    fontSize: 14,
    color: '#EF4444',
  },
  // Access denied styles
  errorIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  errorIconText: {
    fontSize: 28,
    fontWeight: '700',
    color: '#EF4444',
  },
  errorTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1a1a1a',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
  },
});
