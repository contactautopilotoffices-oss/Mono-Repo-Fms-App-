// @ts-nocheck
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Modal,
  Dimensions,
  Image,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useGlobalSearchParams, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context';
import { Colors, DesignTokens } from '@/constants/Colors';
import { toast } from '@/lib/toast';
import * as haptics from '@/lib/haptics';
import { Image as ExpoImage } from 'expo-image';
import IconButton from '@/components/ui/IconButton';
import FadeInView from '@/components/ui/FadeInView';
import { ErrorState, EmptyState, NoSearchResults, CachedDataBadge } from '@/components/ui/StateViews';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { AppToast } from '@/components/ui/AppToast';
import { requestCameraPermissionWithSettings } from '@/utils/permissions';
import { LinearGradient } from 'expo-linear-gradient';
import SkeletonLoader from '@/components/ui/SkeletonLoader';
import SafeBlurView from '@/components/ui/SafeBlurView';
import { vmsService, DateFilter, VisitorLog, ApprovalStatus, purposeToCategory, toISTDateString } from '@/services/vmsService';
import { useAuth } from '@/hooks/useAuth';
import { ApproveRejectButtons, StatusPill, getAdminStatusDisplay, loggedByLabel } from '@/components/vms/mobile/approval';
import { shareVisitorsCsv } from '@/components/vms/mobile/visitorCsv';
import KioskLinkModal from '@/components/vms/mobile/KioskLinkModal';
import OrgVisitorDashboard from '@/components/vms/mobile/OrgVisitorDashboard';

import { formatDateTime } from '@/lib/utils';
import {
  Users,
  LogIn,
  LogOut,
  Search,
  User,
  Truck,
  Building2,
  X,
  Camera,
  ChevronRight,
  Clock,
  MapPin,
  Phone,
  Mail,
  UserCheck,
  Monitor,
  ClipboardList,
  Calendar,
  ChevronDown,
  FileDown,
  QrCode,
  Globe,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { queryKeys } from '@/utils/queryKeys';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------


interface StaffMember {
  id: string;
  name: string;
  full_name?: string;
  email: string;
  designation?: string;
}

type TabKey = 'all' | 'checkin' | 'kiosk';
type StatusFilter = 'all' | 'checked_in' | 'checked_out';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STATUS_LABELS: Record<string, string> = {
  checked_in: 'On Premise',
  checked_out: 'Checked Out',
};

const DATE_FILTER_LABELS: Record<string, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'This Week',
  month: 'This Month',
  custom: 'Custom Date',
  all_time: 'All Time',
};

type DateFilterExtended = DateFilter | 'all_time';

// Define category icons inline to avoid module-level Color references
const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  visitor: <User size={12} color="#708F96" />,
  vendor: <Truck size={12} color="#FF9F0A" />,
  other: <Building2 size={12} color="#6B7280" />,
  delivery: <Building2 size={12} color="#6B7280" />, // legacy rows
};

const CATEGORY_COLORS: Record<string, { bg: string; text: string }> = {
  visitor: { bg: 'rgba(112,143,150,0.15)', text: '#708F96' },
  vendor: { bg: 'rgba(255,159,10,0.15)', text: '#FF9F0A' },
  other: { bg: 'rgba(255,255,255,0.08)', text: '#6B7280' },
  delivery: { bg: 'rgba(255,255,255,0.08)', text: '#6B7280' }, // legacy rows
};
// Light mode: same hues, text dark enough for >= 4.5:1 on white, visible chip fill.
const CATEGORY_COLORS_LIGHT: Record<string, { bg: string; text: string }> = {
  visitor: { bg: 'rgba(112,143,150,0.15)', text: '#4A6168' },
  vendor: { bg: 'rgba(255,159,10,0.15)', text: '#B45309' },
  other: { bg: 'rgba(15,23,42,0.06)', text: '#4B5563' },
  delivery: { bg: 'rgba(15,23,42,0.06)', text: '#4B5563' }, // legacy rows
};

function getDuration(checkin: string, checkout: string | null): string {
  const start = new Date(checkin);
  const end = checkout ? new Date(checkout) : new Date();
  const diffMs = end.getTime() - start.getTime();
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

function getTodayRange(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  return { start: start.toISOString(), end: end.toISOString() };
}

// ---------------------------------------------------------------------------
// Date Filter Dropdown
// ---------------------------------------------------------------------------

// Glass surfaces follow the app theme (were hard-coded dark: tint="dark" + white borders)
function useGlass() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  return {
    tint: (isDark ? 'dark' : 'light') as 'dark' | 'light',
    border: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(15,23,42,0.08)',
    fill: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.03)',
    menu: isDark ? 'rgba(30,30,35,0.95)' : 'rgba(255,255,255,0.98)',
    gradient: (isDark
      ? ['rgba(255,255,255,0.06)', 'rgba(255,255,255,0.02)', 'rgba(0,0,0,0.1)']
      : ['rgba(255,255,255,0.85)', 'rgba(255,255,255,0.65)', 'rgba(241,245,249,0.6)']) as [string, string, string],
  };
}

function DateFilterDropdown({
  value,
  onChange,
  colors,
  fromDate,
  toDate,
  onFromDateChange,
  onToDateChange,
}: {
  value: DateFilter | 'all_time';
  onChange: (v: DateFilter | 'all_time') => void;
  colors: typeof Colors.light;
  fromDate: Date;
  toDate: Date;
  onFromDateChange: (d: Date) => void;
  onToDateChange: (d: Date) => void;
}) {
  const glass = useGlass();
  const [open, setOpen] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);

  const options: { key: DateFilter | 'all_time'; label: string }[] = [
    { key: 'all_time', label: 'All Time' },
    { key: 'today', label: 'Today' },
    { key: 'yesterday', label: 'Yesterday' },
    { key: 'week', label: 'Last 7 Days' },
    { key: 'month', label: 'Last 30 Days' },
    { key: 'custom', label: 'Custom Date' },
  ];

  const currentLabel = options.find((o) => o.key === value)?.label || 'Select';

  const formatDisplayDate = (d: Date) => {
    return `${d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`;
  };

  return (
    <View style={{ position: 'relative', zIndex: 10 }}>
      <TouchableOpacity
        style={[
          styles.dateFilterBtn,
          {
            backgroundColor: glass.fill,
            borderColor: glass.border,
          },
        ]}
        onPress={() => setOpen(!open)}
        activeOpacity={0.7}
      >
        <Calendar size={14} color={colors.textSecondary} />
        <Text style={[styles.dateFilterText, { color: colors.text }]}>
          {currentLabel}
        </Text>
        {value === 'custom' && (
          <Text style={[styles.dateRangeText, { color: colors.textTertiary }]}>
            {formatDisplayDate(fromDate)} - {formatDisplayDate(toDate)}
          </Text>
        )}
        <ChevronDown size={14} color={colors.textSecondary} />
      </TouchableOpacity>

      {open && (
        <>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <SafeBlurView
            intensity={60}
            tint={glass.tint}
            style={[
              styles.dateFilterMenu,
              { borderColor: glass.border, backgroundColor: glass.menu, overflow: 'hidden' },
            ]}
          >
            <LinearGradient colors={glass.gradient} style={StyleSheet.absoluteFill} />
            {options.map((opt) => (
              <TouchableOpacity
                key={opt.key}
                style={[
                  styles.dateFilterOption,
                  value === opt.key && { backgroundColor: colors.primary + '22' },
                ]}
                onPress={() => {
                  onChange(opt.key);
                  setOpen(false);
                  if (opt.key === 'custom') {
                    setTimeout(() => setShowDatePicker(true), 150);
                  }
                }}
              >
                <Text
                  style={[
                    styles.dateFilterOptionText,
                    { color: value === opt.key ? colors.primary : colors.text },
                  ]}
                >
                  {opt.label}
                </Text>
                {value === opt.key && (
                  <Ionicons name="checkmark" size={16} color={colors.primary} />
                )}
              </TouchableOpacity>
            ))}
          </SafeBlurView>
        </>
      )}

      {/* Custom Date Range Modal */}
      <Modal visible={showDatePicker} transparent animationType="slide" onRequestClose={() => setShowDatePicker(false)}>
        <Pressable style={styles.dateModalOverlay} onPress={() => setShowDatePicker(false)}>
          <View
            style={[styles.dateModalContainer, { backgroundColor: colors.background }]}
            onStartShouldSetResponder={() => true}
          >
            <View style={[styles.dateModalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.dateModalTitle, { color: colors.text }]}>Select Date Range</Text>
              <IconButton accessibilityLabel="Close" onPress={() => setShowDatePicker(false)} color={colors.text} style={{ marginRight: -10 }} />
            </View>

            <View style={styles.dateModalContent}>
              <Text style={[styles.dateInputLabel, { color: colors.textSecondary }]}>FROM</Text>
              <View style={styles.dateAdjustRow}>
                <TouchableOpacity
                  style={[styles.dateAdjustBtn, { backgroundColor: colors.card }]}
                  onPress={() => onFromDateChange(new Date(fromDate.getTime() - 86400000))}
                >
                  <Ionicons name="remove" size={20} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.dateInputDisplay, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => {
                    // Quick cycle: from 1st to 15th to last day
                    const day = fromDate.getDate();
                    let newDate: Date;
                    if (day <= 15) {
                      newDate = new Date(fromDate.getFullYear(), fromDate.getMonth(), 1);
                    } else if (day <= 28) {
                      newDate = new Date(fromDate.getFullYear(), fromDate.getMonth(), 15);
                    } else {
                      newDate = new Date(fromDate.getFullYear(), fromDate.getMonth() + 1, 0);
                    }
                    onFromDateChange(newDate);
                  }}
                >
                  <Text style={[styles.dateInputText, { color: colors.text }]}>
                    {fromDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.dateAdjustBtn, { backgroundColor: colors.card }]}
                  onPress={() => onFromDateChange(new Date(fromDate.getTime() + 86400000))}
                >
                  <Ionicons name="add" size={20} color={colors.primary} />
                </TouchableOpacity>
              </View>

              <Text style={[styles.dateInputLabel, { color: colors.textSecondary, marginTop: 16 }]}>TO</Text>
              <View style={styles.dateAdjustRow}>
                <TouchableOpacity
                  style={[styles.dateAdjustBtn, { backgroundColor: colors.card }]}
                  onPress={() => {
                    const newDate = new Date(toDate.getTime() - 86400000);
                    if (newDate >= fromDate) onToDateChange(newDate);
                  }}
                >
                  <Ionicons name="remove" size={20} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.dateInputDisplay, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => {
                    // Quick cycle: from 1st to 15th to last day
                    const day = toDate.getDate();
                    let newDate: Date;
                    if (day <= 15) {
                      newDate = new Date(toDate.getFullYear(), toDate.getMonth(), 1);
                    } else if (day <= 28) {
                      newDate = new Date(toDate.getFullYear(), toDate.getMonth(), 15);
                    } else {
                      newDate = new Date(toDate.getFullYear(), toDate.getMonth() + 1, 0);
                    }
                    if (newDate >= fromDate) onToDateChange(newDate);
                  }}
                >
                  <Text style={[styles.dateInputText, { color: colors.text }]}>
                    {toDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.dateAdjustBtn, { backgroundColor: colors.card }]}
                  onPress={() => onToDateChange(new Date(toDate.getTime() + 86400000))}
                >
                  <Ionicons name="add" size={20} color={colors.primary} />
                </TouchableOpacity>
              </View>

              <Text style={[styles.quickSelectLabel, { color: colors.textSecondary }]}>QUICK SELECT</Text>
              <View style={styles.quickSelectRow}>
                {[
                  { label: 'Yesterday', days: 1 },
                  { label: 'Last 7 Days', days: 7 },
                  { label: 'Last 30 Days', days: 30 },
                  { label: 'This Month', days: -1 },
                ].map((q) => (
                  <TouchableOpacity
                    key={q.label}
                    style={[styles.quickSelectBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                    onPress={() => {
                      if (q.days === -1) {
                        // This month: from 1st to today
                        const today = new Date();
                        onFromDateChange(new Date(today.getFullYear(), today.getMonth(), 1));
                        onToDateChange(today);
                      } else {
                        const today = new Date();
                        onFromDateChange(new Date(today.getTime() - q.days * 86400000));
                        onToDateChange(today);
                      }
                    }}
                  >
                    <Text style={[styles.quickSelectBtnText, { color: colors.primary }]}>{q.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity
                style={[styles.applyDateBtn, { backgroundColor: colors.primaryFill }]}
                onPress={() => setShowDatePicker(false)}
              >
                <Text style={styles.applyDateBtnText}>Apply Date Range</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Status Filter Dropdown
// ---------------------------------------------------------------------------

function StatusFilterDropdown({
  value,
  onChange,
  colors,
}: {
  value: StatusFilter;
  onChange: (v: StatusFilter) => void;
  colors: typeof Colors.light;
}) {
  const glass = useGlass();
  const [open, setOpen] = useState(false);
  const options: { key: StatusFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'checked_in', label: 'In-Premise' },
    { key: 'checked_out', label: 'Checked Out' },
  ];

  const currentLabel = options.find((o) => o.key === value)?.label || 'All';

  return (
    <View style={{ position: 'relative', zIndex: 10 }}>
      <TouchableOpacity
        style={[
          styles.statusFilterBtn,
          {
            backgroundColor: value !== 'all' ? colors.primaryFill : glass.fill,
            borderColor: value !== 'all' ? colors.primaryFill : glass.border,
          },
        ]}
        onPress={() => setOpen(!open)}
        activeOpacity={0.7}
      >
        <Text style={[styles.statusFilterText, { color: value !== 'all' ? '#fff' : colors.text }]}>{currentLabel}</Text>
        <ChevronDown size={14} color={value !== 'all' ? '#fff' : colors.text} />
      </TouchableOpacity>

      {open && (
        <>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <SafeBlurView
            intensity={60}
            tint={glass.tint}
            style={[
              styles.statusFilterMenu,
              { borderColor: glass.border, backgroundColor: glass.menu, overflow: 'hidden' },
            ]}
          >
            <LinearGradient colors={glass.gradient} style={StyleSheet.absoluteFill} />
            {options.map((opt) => (
              <TouchableOpacity
                key={opt.key}
                style={[
                  styles.statusFilterOption,
                  value === opt.key && { backgroundColor: colors.primary + '22' },
                ]}
                onPress={() => {
                  onChange(opt.key);
                  setOpen(false);
                }}
              >
                <Text
                  style={[
                    styles.statusFilterOptionText,
                    { color: value === opt.key ? colors.primary : colors.text },
                  ]}
                >
                  {opt.label}
                </Text>
                {value === opt.key && (
                  <Ionicons name="checkmark" size={16} color={colors.primary} />
                )}
              </TouchableOpacity>
            ))}
          </SafeBlurView>
        </>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Stats Card Component
// ---------------------------------------------------------------------------

function StatCard({
  label,
  value,
  icon,
  color,
  bgColor,
  onPress,
}: {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  color: string;
  bgColor: string;
  onPress?: () => void;
}) {
  const glass = useGlass();
  const { theme } = useTheme();
  const colors = Colors[theme];
  return (
    <TouchableOpacity
      style={[styles.statCard]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
    >
      <SafeBlurView
        intensity={40}
        tint={glass.tint}
        style={[StyleSheet.absoluteFill, { borderRadius: 16, borderWidth: 1, borderColor: glass.border, overflow: 'hidden' }]}
      >
        <LinearGradient
          colors={glass.gradient}
          style={StyleSheet.absoluteFill}
        />
      </SafeBlurView>
      <View style={[styles.statIcon, { backgroundColor: bgColor }]}>{icon}</View>
      <Text style={[styles.statLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
    </TouchableOpacity>
  );
}

// ---------------------------------------------------------------------------
// Visitor Card Component
// ---------------------------------------------------------------------------

function VisitorCard({
  visitor,
  onPress,
  onApproval,
  approvalLoading,
}: {
  visitor: VisitorLog;
  onPress: () => void;
  onApproval?: (status: ApprovalStatus) => void;
  approvalLoading?: boolean;
}) {
  const glass = useGlass();
  const { theme } = useTheme();
  const colors = Colors[theme];
  const catPalette = theme === 'dark' ? CATEGORY_COLORS : CATEGORY_COLORS_LIGHT;
  const catColor = catPalette[visitor.category] ?? catPalette.other;
  const statusDisplay = getAdminStatusDisplay(visitor);
  // Web VMSAdminDashboard.tsx:598 — inline actions only on pending, on-premise rows the caller may approve
  const showApproval = !!onApproval && visitor.approval_status === 'pending' && visitor.status === 'checked_in' && !!visitor.can_approve;

  return (
    <TouchableOpacity
      style={[styles.visitorCard]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <SafeBlurView
        intensity={40}
        tint={glass.tint}
        style={[StyleSheet.absoluteFill, { borderRadius: 16, borderWidth: 1, borderColor: glass.border, overflow: 'hidden' }]}
      >
        <LinearGradient
          colors={glass.gradient}
          style={StyleSheet.absoluteFill}
        />
      </SafeBlurView>

      <View style={styles.visitorCardRow}>
        {/* Photo */}
        <SafeBlurView intensity={30} tint={glass.tint} style={[styles.visitorAvatar, { borderWidth: 1, borderColor: glass.border, overflow: 'hidden' }]}>
          <LinearGradient colors={glass.gradient} style={StyleSheet.absoluteFill} />
          {visitor.photo_url ? (
            <ExpoImage source={{ uri: visitor.photo_url }} style={styles.visitorAvatarImg} contentFit="cover" cachePolicy="memory-disk" transition={150} />
          ) : (
            <User size={22} color={colors.textTertiary} />
          )}
        </SafeBlurView>

        {/* Info */}
        <View style={styles.visitorInfo}>
          <View style={styles.visitorNameRow}>
            <Text style={[styles.visitorName, { color: colors.text }]} numberOfLines={1}>
              {visitor.name}
            </Text>
            <View style={[styles.categoryBadge, { backgroundColor: catColor.bg }]}>
              <View style={{ marginRight: 4 }}>{CATEGORY_ICONS[visitor.category]}</View>
              <Text style={[styles.categoryText, { color: catColor.text }]}>
                {visitor.category || 'Visitor'}
              </Text>
            </View>
          </View>
          <Text style={[styles.visitorMeta, { color: colors.textSecondary }]}>
            {visitor.mobile || 'No mobile'} · {visitor.whom_to_meet}
          </Text>
          <Text style={[styles.visitorTime, { color: colors.textTertiary }]}>
            In: {new Date(visitor.checkin_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            {visitor.checkout_time
              ? ` · Out: ${new Date(visitor.checkout_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : ` · (${getDuration(visitor.checkin_time, null)})`}
          </Text>
          {!!visitor.coming_from && (
            <Text style={[styles.visitorTime, { color: colors.textTertiary }]} numberOfLines={1}>
              From: {visitor.coming_from}
            </Text>
          )}
          <Text style={[styles.visitorTime, { color: colors.textTertiary }]} numberOfLines={1}>
            Logged by: {loggedByLabel(visitor)}
          </Text>
          <View style={{ marginTop: 6 }}>
            <StatusPill {...statusDisplay} />
          </View>
        </View>

        {/* Status */}
        <View style={styles.visitorStatusCol}>
          <View
            style={[
              styles.statusDot,
              { backgroundColor: statusDisplay.text },
            ]}
          />
          <Text
            style={[
              styles.statusLabel,
              { color: visitor.status === 'checked_in' ? colors.success : colors.textTertiary },
            ]}
          >
            {STATUS_LABELS[visitor.status] ?? visitor.status}
          </Text>
          <ChevronRight size={14} color={colors.textTertiary} style={{ marginTop: 4 }} />
        </View>
      </View>
      {showApproval && (
        <View style={{ marginTop: 10 }}>
          <ApproveRejectButtons loading={approvalLoading} onDecide={(st) => onApproval!(st)} />
        </View>
      )}
    </TouchableOpacity>
  );
}

// ---------------------------------------------------------------------------
// Visitor Detail Bottom Sheet Content
// ---------------------------------------------------------------------------

function VisitorDetailSheet({
  visitor,
  onClose,
  onCheckout,
  loading,
  onApproval,
  approvalLoading,
}: {
  visitor: VisitorLog;
  onClose: () => void;
  onCheckout: () => void;
  loading: boolean;
  onApproval: (status: ApprovalStatus) => void;
  approvalLoading: boolean;
}) {
  const { theme } = useTheme();
  const colors = Colors[theme];

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingBottom: 40 }}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={[styles.detailHeader, { backgroundColor: colors.primaryFill }]}>
        <IconButton
          accessibilityLabel="Close"
          onPress={onClose}
          size={20}
          color="#fff"
          style={[styles.detailCloseBtn, { top: 6, right: 6, width: 44, height: 44, borderRadius: 22 }]}
        />
        <View style={styles.detailAvatarRow}>
          <View style={[styles.detailAvatar, { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
            {visitor.photo_url ? (
              <ExpoImage source={{ uri: visitor.photo_url }} style={styles.detailAvatarImg} contentFit="cover" cachePolicy="memory-disk" transition={150} />
            ) : (
              <User size={36} color="#fff" />
            )}
          </View>
          <View style={styles.detailNameCol}>
            <Text style={styles.detailName}>{visitor.name}</Text>
            <Text style={styles.detailVisitorId}>{visitor.visitor_id}</Text>
            <View style={{ marginTop: 6 }}>
              <StatusPill {...getAdminStatusDisplay(visitor)} />
            </View>
          </View>
        </View>
      </View>

      {/* Info Grid */}
      <View style={styles.detailInfoGrid}>
        <DetailRow label="Category" value={visitor.category} icon={<Building2 size={14} />} />
        <DetailRow label="Mobile" value={visitor.mobile || '-'} icon={<Phone size={14} />} />
        <DetailRow label="Coming From" value={visitor.coming_from || '-'} icon={<MapPin size={14} />} />
        <DetailRow label="Host" value={visitor.whom_to_meet} icon={<UserCheck size={14} />} />
        <DetailRow label="Purpose" value={visitor.purpose || '-'} icon={<ClipboardList size={14} />} />
        <DetailRow label="Logged by" value={loggedByLabel(visitor)} icon={<User size={14} />} />
        <DetailRow
          label="Check-in"
          value={formatDateTime(visitor.checkin_time)}
          icon={<LogIn size={14} />}
        />
        <DetailRow
          label="Check-out"
          value={visitor.checkout_time ? formatDateTime(visitor.checkout_time) : '-'}
          icon={<LogOut size={14} />}
        />
        <DetailRow
          label="Duration"
          value={
            visitor.checkout_time || visitor.status === 'checked_in'
              ? getDuration(visitor.checkin_time, visitor.checkout_time || null)
              : '-'
          }
          icon={<Clock size={14} />}
        />
      </View>

      {/* Approve / Reject (web VMSAdminDashboard.tsx:826 — pending or unset, host-role rule) */}
      {(visitor.approval_status === 'pending' || !visitor.approval_status) && !!visitor.can_approve && (
        <View style={{ marginHorizontal: 20, marginTop: 8 }}>
          <ApproveRejectButtons large loading={approvalLoading} onDecide={onApproval} />
        </View>
      )}

      {/* Action Button */}
      {visitor.status === 'checked_in' && (
        <TouchableOpacity
          style={[styles.checkoutBtn, { backgroundColor: colors.error }]}
          onPress={onCheckout}
          disabled={loading}
          activeOpacity={0.8}
        >
          {loading ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <>
              <LogOut size={18} color="#fff" />
              <Text style={styles.checkoutBtnText}>Check Out Visitor</Text>
            </>
          )}
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

function DetailRow({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  const { theme } = useTheme();
  const colors = Colors[theme];
  return (
    <View style={styles.detailRow}>
      <View style={[styles.detailRowIcon, { backgroundColor: colors.card }]}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.detailRowLabel, { color: colors.textTertiary }]}>{label}</Text>
        <Text style={[styles.detailRowValue, { color: colors.text }]} numberOfLines={1}>{value}</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Check-in Form Component
// ---------------------------------------------------------------------------

function CheckInForm({
  propertyId,
  onSuccess,
}: {
  propertyId: string;
  onSuccess: () => void;
}) {
  const glass = useGlass();
  const { theme } = useTheme();
  const colors = Colors[theme];

  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [comingFrom, setComingFrom] = useState('');
  const [badgeId, setBadgeId] = useState('');
  const [hostName, setHostName] = useState('');
  const [hostUid, setHostUid] = useState<string | null>(null);
  const [hostSuggestions, setHostSuggestions] = useState<StaffMember[]>([]);
  const [purpose, setPurpose] = useState('meeting');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [takingPhoto, setTakingPhoto] = useState(false);

  const purposes = [
    { label: 'Meeting', value: 'meeting' },
    { label: 'Delivery', value: 'delivery' },
    { label: 'Vendor / Maintenance', value: 'vendor' },
    { label: 'Interview', value: 'interview' },
    { label: 'Personal', value: 'personal' },
    { label: 'Other', value: 'other' },
  ];

  // Fetch host suggestions via API
  useEffect(() => {
    const fetchHosts = async () => {
      if (hostName.length < 2) {
        setHostSuggestions([]);
        return;
      }
      const res = await vmsService.searchHosts(propertyId, hostName);
      if (res.success && res.data) {
        setHostSuggestions(
          res.data.map((h) => ({
            id: h.id,
            name: h.name,
            full_name: h.name,
            email: h.email || '',
            designation: h.role || '',
          }))
        );
      }
    };
    const debounce = setTimeout(fetchHosts, 300);
    return () => clearTimeout(debounce);
  }, [hostName, propertyId]);

  const handleTakePhoto = async () => {
    setTakingPhoto(true);
    const isGranted = await requestCameraPermissionWithSettings();
    if (!isGranted) {
      toast.error('Camera permission required');
      setTakingPhoto(false);
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    setTakingPhoto(false);
    if (!result.canceled && result.assets[0]) {
      setPhotoUri(result.assets[0].uri);
    }
  };

  const handleSubmit = async () => {
    if (!name.trim()) {
      toast.error('Visitor name is required');
      return;
    }
    if (!hostName.trim()) {
      toast.error('Host name is required');
      return;
    }
    setLoading(true);
    try {
      const res = await vmsService.checkIn({
        propertyId,
        name: name.trim(),
        mobile: mobile.trim() || undefined,
        category: purposeToCategory(purpose),
        whom_to_meet: hostName.trim(),
        host_id: hostUid || undefined,
        purpose: purpose,
        coming_from: comingFrom.trim() || undefined,
        visitor_id: badgeId.trim() || undefined,
      });

      if (res.success && res.data) {
        // Upload photo after check-in so we have the visitorId
        if (photoUri) {
          const uploadRes = await vmsService.uploadPhoto(photoUri, res.data.visitor_id, propertyId);
          if (!uploadRes.success) {
            console.warn('Photo upload failed:', uploadRes.error);
          }
        }
        toast.success(`Welcome ${name.trim()}! Visitor ID: ${res.data.visitor_id}`);
        setName('');
        setMobile('');
        setComingFrom('');
        setBadgeId('');
        setHostName('');
        setHostUid(null);
        setPurpose('meeting');
        setPhotoUri(null);
        onSuccess();
      } else {
        toast.fromError(res.error, "Couldn't check the visitor in.");
      }
    } catch (err: any) {
      toast.fromError(err, "Couldn't check the visitor in.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1 }}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Visitor Name */}
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Visitor Name *</Text>
        <TextInput
          style={[styles.input, { backgroundColor: glass.fill, borderColor: glass.border, color: colors.text }]}
          placeholder="Full name"
          placeholderTextColor={colors.textTertiary}
          value={name}
          onChangeText={setName}
        />

        {/* Mobile */}
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Phone (optional)</Text>
        <TextInput
          style={[styles.input, { backgroundColor: glass.fill, borderColor: glass.border, color: colors.text }]}
          placeholder="10-digit mobile number"
          placeholderTextColor={colors.textTertiary}
          value={mobile}
          onChangeText={(val) => setMobile(val.replace(/\D/g, '').slice(0, 10))}
          keyboardType="phone-pad"
          maxLength={10}
        />

        {/* Coming From (web kiosk) */}
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Coming From</Text>
        <TextInput
          style={[styles.input, { backgroundColor: glass.fill, borderColor: glass.border, color: colors.text }]}
          placeholder="Company or address"
          placeholderTextColor={colors.textTertiary}
          value={comingFrom}
          onChangeText={setComingFrom}
        />

        {/* Custom badge / visitor ID (web kiosk "Visitor / Badge ID") */}
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Visitor ID (Optional / Custom)</Text>
        <TextInput
          style={[styles.input, { backgroundColor: glass.fill, borderColor: glass.border, color: colors.text }]}
          placeholder="Any ID or leave for auto"
          placeholderTextColor={colors.textTertiary}
          value={badgeId}
          onChangeText={setBadgeId}
          autoCapitalize="characters"
          autoCorrect={false}
        />

        {/* Host */}
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Host / Whom to Meet *</Text>
        <TextInput
          style={[styles.input, { backgroundColor: glass.fill, borderColor: glass.border, color: colors.text }]}
          placeholder="Host name"
          placeholderTextColor={colors.textTertiary}
          value={hostName}
          onChangeText={(val) => {
            setHostName(val);
            setHostUid(null);
          }}
        />
        {hostSuggestions.length > 0 && (
          <SafeBlurView intensity={45} tint={glass.tint} style={[styles.suggestionsList, { borderColor: glass.border, backgroundColor: glass.fill, overflow: 'hidden' }]}>
            <LinearGradient colors={glass.gradient} style={StyleSheet.absoluteFill} />
            {hostSuggestions.map((s) => (
              <TouchableOpacity
                key={s.id}
                style={styles.suggestionItem}
                onPress={() => {
                  setHostName(s.full_name || s.name || '');
                  setHostUid(s.id);
                  setHostSuggestions([]);
                }}
              >
                <User size={14} color={colors.textSecondary} />
                <Text style={[styles.suggestionText, { color: colors.text }]}>
                  {s.full_name || s.name}
                </Text>
                {s.designation && (
                  <Text style={[styles.suggestionSub, { color: colors.textTertiary }]}>
                    {s.designation}
                  </Text>
                )}
              </TouchableOpacity>
            ))}
          </SafeBlurView>
        )}

        {/* Purpose */}
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Purpose</Text>
        <View style={styles.purposeGrid}>
          {purposes.map((p) => (
            <TouchableOpacity
              key={p.value}
              style={[
                styles.purposeChip,
                {
                  backgroundColor: purpose === p.value ? colors.primaryFill : glass.fill,
                  borderColor: purpose === p.value ? colors.primaryFill : colors.glassBorder,
                },
              ]}
              onPress={() => setPurpose(p.value)}
            >
              <Text
                style={[
                  styles.purposeChipText,
                  { color: purpose === p.value ? '#fff' : colors.textSecondary },
                ]}
              >
                {p.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Photo */}
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Visitor Photo</Text>
        <TouchableOpacity
          style={[styles.photoBtn, { backgroundColor: glass.fill, borderColor: glass.border }]}
          onPress={handleTakePhoto}
          disabled={takingPhoto}
        >
          {takingPhoto ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.photoPreview} />
          ) : (
            <>
              <Camera size={28} color={colors.primary} />
              <Text style={[styles.photoBtnText, { color: colors.textSecondary }]}>
                Take Photo
              </Text>
            </>
          )}
        </TouchableOpacity>

        {/* Submit */}
        <TouchableOpacity
          style={[styles.submitBtn, { backgroundColor: colors.primaryFill }, loading && styles.submitBtnDisabled]}
          onPress={handleSubmit}
          disabled={loading}
          activeOpacity={0.8}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <LogIn size={18} color="#fff" />
              <Text style={styles.submitBtnText}>Check In Visitor</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------------------
// Kiosk Mode Component
// ---------------------------------------------------------------------------

function KioskMode({ propertyId, onExit }: { propertyId: string; onExit: () => void }) {
  // The kiosk is a dark display (dark gradient) in both app themes, so use the dark palette for text
  const colors = Colors.dark;

  // Web VMSKiosk steps: home (IN / OUT) -> form -> success, or checkout -> checkout_success
  const [step, setStep] = useState<'home' | 'form' | 'success' | 'checkout' | 'checkout_success'>('home');
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [comingFrom, setComingFrom] = useState('');
  const [badgeId, setBadgeId] = useState('');
  const [hostName, setHostName] = useState('');
  const [hostUid, setHostUid] = useState<string | null>(null);
  const [hostSuggestions, setHostSuggestions] = useState<StaffMember[]>([]);
  const [purpose, setPurpose] = useState('meeting');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmedName, setConfirmedName] = useState('');
  const [confirmedVisitorId, setConfirmedVisitorId] = useState('');
  const [checkoutId, setCheckoutId] = useState('');
  const [checkoutName, setCheckoutName] = useState('');

  useEffect(() => {
    const fetchHosts = async () => {
      if (hostName.length < 2) { setHostSuggestions([]); return; }
      const res = await vmsService.searchHosts(propertyId, hostName);
      if (res.success && res.data) {
        setHostSuggestions(
          res.data.map((h) => ({
            id: h.id,
            name: h.name,
            full_name: h.name,
            email: h.email || '',
            designation: h.role || '',
          }))
        );
      }
    };
    const debounce = setTimeout(fetchHosts, 300);
    return () => clearTimeout(debounce);
  }, [hostName, propertyId]);

  const resetForm = useCallback(() => {
    setName(''); setMobile(''); setComingFrom(''); setBadgeId(''); setHostName(''); setHostUid(null);
    setPurpose('meeting'); setPhotoUri(null); setHostSuggestions([]);
    setConfirmedName(''); setConfirmedVisitorId(''); setCheckoutId(''); setCheckoutName('');
    setStep('home');
  }, []);

  // Web: success screens go back to home after 30s
  useEffect(() => {
    if (step !== 'success' && step !== 'checkout_success') return;
    const t = setTimeout(resetForm, 30000);
    return () => clearTimeout(t);
  }, [step, resetForm]);

  const handleTakePhoto = async () => {
    const isGranted = await requestCameraPermissionWithSettings();
    if (!isGranted) { toast.warning('Camera permission required'); return; }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
      cameraType: ImagePicker.CameraType.front,
    });
    if (!result.canceled && result.assets[0]) setPhotoUri(result.assets[0].uri);
  };

  const handleCheckIn = async () => {
    if (!name.trim()) { toast.warning('Please enter your name'); return; }
    if (!hostName.trim()) { toast.warning('Please enter the host name'); return; }
    setLoading(true);
    try {
      const res = await vmsService.checkIn({
        propertyId,
        name: name.trim(),
        mobile: mobile.trim() || undefined,
        category: purposeToCategory(purpose),
        whom_to_meet: hostName.trim(),
        host_id: hostUid || undefined,
        purpose,
        coming_from: comingFrom.trim() || undefined,
        visitor_id: badgeId.trim() || undefined,
      });

      if (res.success && res.data) {
        // Web: photo upload after check-in, non-blocking
        if (photoUri) {
          vmsService.uploadPhoto(photoUri, res.data.visitor_id, propertyId).then((up) => {
            if (!up.success) console.warn('Kiosk photo upload failed:', up.error);
          });
        }
        setConfirmedName(name.trim());
        setConfirmedVisitorId(res.data.visitor_id);
        haptics.success();
        setStep('success');
      } else {
        toast.fromError(res.error, "Couldn't check you in. Please try again.");
      }
    } catch (err: any) {
      toast.fromError(err, "Couldn't check you in. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // Web VMSKiosk.tsx:135-150: self check-out by visitor ID
  const handleCheckOut = async () => {
    const id = checkoutId.trim();
    if (!id) { toast.warning('Please enter your Visitor ID'); return; }
    setLoading(true);
    try {
      const res = await vmsService.checkOut(id, propertyId);
      if (res.success) {
        setCheckoutName(res.data?.name || 'Visitor');
        haptics.success();
        setStep('checkout_success');
      } else {
        toast.fromError(res.error, 'Visitor ID not found. Please check and try again.');
      }
    } catch (err: any) {
      toast.fromError(err, 'Visitor ID not found. Please check and try again.');
    } finally {
      setLoading(false);
    }
  };

  if (step === 'success' || step === 'checkout_success') {
    const isIn = step === 'success';
    return (
      <View style={[styles.kioskSuccess, { backgroundColor: isIn ? colors.primaryFill : '#be123c' }]}>
        <View style={styles.kioskSuccessContent}>
          <View style={styles.kioskCheckCircle}>
            {isIn ? <CheckCircle2 size={48} color="#fff" /> : <LogOut size={48} color="#fff" />}
          </View>
          <Text style={styles.kioskWelcomeText}>{isIn ? 'Welcome!' : 'Goodbye!'}</Text>
          <Text style={styles.kioskSuccessName}>{isIn ? confirmedName : checkoutName}</Text>
          {isIn ? (
            <>
              <Text style={[styles.kioskSuccessSub, { marginBottom: 16 }]}>Your visit has been logged.</Text>
              <View style={styles.kioskIdBox}>
                <Text style={styles.kioskIdLabel}>YOUR VISITOR ID</Text>
                <Text style={styles.kioskIdValue} selectable>{confirmedVisitorId}</Text>
              </View>
              <Text style={styles.kioskSuccessSub}>Please remember this ID for check-out.</Text>
            </>
          ) : (
            <Text style={styles.kioskSuccessSub}>Your visit has been completed.</Text>
          )}
          <TouchableOpacity style={styles.kioskNewVisitorBtn} onPress={resetForm} activeOpacity={0.8}>
            <Text style={styles.kioskNewVisitorText}>Done</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.kioskExitBtn} onPress={onExit}>
            <Text style={styles.kioskExitText}>Exit Kiosk</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const header = (title: string, onBack?: () => void) => (
    <View style={[styles.kioskHeader, { backgroundColor: colors.primaryFill }]}>
      {onBack ? (
        <IconButton accessibilityLabel="Back" onPress={onBack} style={[styles.kioskCloseBtn, styles.kioskHeaderBtn]}>
          <ArrowLeft size={20} color="#fff" />
        </IconButton>
      ) : (
        <View style={{ width: 44 }} />
      )}
      <Text style={styles.kioskTitle}>{title}</Text>
      <IconButton
        accessibilityLabel="Exit kiosk"
        onPress={onExit}
        size={20}
        color="#fff"
        style={[styles.kioskCloseBtn, styles.kioskHeaderBtn]}
      />
    </View>
  );

  if (step === 'home') {
    return (
      <View style={styles.kioskContainer}>
        <LinearGradient colors={['#0f172a', '#1e1b4b', '#0f172a']} style={StyleSheet.absoluteFill} />
        {header('Visitor Management')}
        <View style={styles.kioskHomeBody}>
          <Text style={[styles.kioskHomeHint, { color: colors.textSecondary }]}>Tap IN to check in, OUT to check out</Text>
          <View style={styles.kioskHomeRow}>
            <TouchableOpacity style={[styles.kioskHomeBtn, { backgroundColor: '#10B981' }]} onPress={() => setStep('form')} activeOpacity={0.85}>
              <LogIn size={40} color="#fff" />
              <Text style={styles.kioskHomeBtnText}>IN</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.kioskHomeBtn, { backgroundColor: '#F43F5E' }]} onPress={() => setStep('checkout')} activeOpacity={0.85}>
              <LogOut size={40} color="#fff" />
              <Text style={styles.kioskHomeBtnText}>OUT</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  if (step === 'checkout') {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.kioskContainer}>
          <LinearGradient colors={['#0f172a', '#1e1b4b', '#0f172a']} style={StyleSheet.absoluteFill} />
          {header('Visitor Check-Out', () => setStep('home'))}
          <View style={styles.kioskFormContent}>
            <Text style={[styles.kioskFieldLabel, { color: colors.textSecondary }]}>Enter Visitor ID</Text>
            <TextInput
              style={[styles.kioskInput, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.15)', color: colors.text, textAlign: 'center', letterSpacing: 2 }]}
              placeholder="e.g., PROP-00123"
              placeholderTextColor={colors.textTertiary}
              value={checkoutId}
              onChangeText={(v) => setCheckoutId(v.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect={false}
            />
            <TouchableOpacity
              style={[styles.kioskSubmitBtn, { backgroundColor: '#F43F5E' }, (loading || !checkoutId.trim()) && styles.submitBtnDisabled]}
              onPress={handleCheckOut}
              disabled={loading || !checkoutId.trim()}
              activeOpacity={0.8}
            >
              {loading ? <ActivityIndicator color="#fff" /> : (
                <>
                  <LogOut size={22} color="#fff" />
                  <Text style={styles.kioskSubmitText}>OUT</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1 }}
    >
      <View style={[styles.kioskContainer]}>
        <LinearGradient colors={['#0f172a', '#1e1b4b', '#0f172a']} style={StyleSheet.absoluteFill} />
        {header('Visitor Check-In', () => setStep('home'))}

        <ScrollView
          contentContainerStyle={styles.kioskFormContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={[styles.kioskFieldLabel, { color: colors.textSecondary }]}>Your Name *</Text>
          <TextInput
            style={[styles.kioskInput, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.15)', color: colors.text }]}
            placeholder="Enter your full name"
            placeholderTextColor={colors.textTertiary}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
          />

          <Text style={[styles.kioskFieldLabel, { color: colors.textSecondary }]}>Phone (optional)</Text>
          <TextInput
            style={[styles.kioskInput, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.15)', color: colors.text }]}
            placeholder="10-digit mobile number"
            placeholderTextColor={colors.textTertiary}
            value={mobile}
            onChangeText={(val) => setMobile(val.replace(/\D/g, '').slice(0, 10))}
            keyboardType="phone-pad"
            maxLength={10}
          />

          <Text style={[styles.kioskFieldLabel, { color: colors.textSecondary }]}>Coming From</Text>
          <TextInput
            style={[styles.kioskInput, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.15)', color: colors.text }]}
            placeholder="Company or address"
            placeholderTextColor={colors.textTertiary}
            value={comingFrom}
            onChangeText={setComingFrom}
          />

          <Text style={[styles.kioskFieldLabel, { color: colors.textSecondary }]}>Whom to Meet *</Text>
          <TextInput
            style={[styles.kioskInput, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.15)', color: colors.text }]}
            placeholder="Host name"
            placeholderTextColor={colors.textTertiary}
            value={hostName}
            onChangeText={(val) => {
              setHostName(val);
              setHostUid(null);
            }}
          />
          {hostSuggestions.length > 0 && (
            <SafeBlurView intensity={45} tint="dark" style={[styles.suggestionsList, { borderColor: 'rgba(255,255,255,0.15)', backgroundColor: 'rgba(255,255,255,0.06)', overflow: 'hidden' }]}>
              <LinearGradient colors={['rgba(255,255,255,0.08)', 'rgba(255,255,255,0.03)', 'rgba(0,0,0,0.15)']} style={StyleSheet.absoluteFill} />
              {hostSuggestions.map((s) => (
                <TouchableOpacity
                  key={s.id}
                  style={styles.suggestionItem}
                  onPress={() => { setHostName(s.full_name || s.name || ''); setHostUid(s.id); setHostSuggestions([]); }}
                >
                  <User size={14} color={colors.textSecondary} />
                  <Text style={[styles.suggestionText, { color: colors.text }]}>{s.full_name || s.name}</Text>
                </TouchableOpacity>
              ))}
            </SafeBlurView>
          )}

          <Text style={[styles.kioskFieldLabel, { color: colors.textSecondary }]}>Visitor ID (Optional / Custom)</Text>
          <TextInput
            style={[styles.kioskInput, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.15)', color: colors.text }]}
            placeholder="Any ID or leave for auto"
            placeholderTextColor={colors.textTertiary}
            value={badgeId}
            onChangeText={setBadgeId}
            autoCapitalize="characters"
            autoCorrect={false}
          />

          <Text style={[styles.kioskFieldLabel, { color: colors.textSecondary }]}>Purpose of Visit</Text>
          <View style={styles.purposeGrid}>
            {[
              { label: 'Meeting', value: 'meeting' },
              { label: 'Delivery', value: 'delivery' },
              { label: 'Vendor', value: 'vendor' },
              { label: 'Interview', value: 'interview' },
            ].map((p) => (
              <TouchableOpacity
                key={p.value}
                style={[
                  styles.purposeChip,
                  { backgroundColor: purpose === p.value ? colors.primaryFill : 'rgba(255,255,255,0.06)',
                    borderColor: purpose === p.value ? colors.primaryFill : colors.glassBorder },
                ]}
                onPress={() => setPurpose(p.value)}
              >
                <Text style={[styles.purposeChipText, { color: purpose === p.value ? '#fff' : colors.textSecondary }]}>
                  {p.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={[styles.kioskFieldLabel, { color: colors.textSecondary }]}>Visitor Photo</Text>
          <TouchableOpacity
            style={[styles.photoBtn, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.15)' }]}
            onPress={handleTakePhoto}
          >
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={styles.photoPreview} />
            ) : (
              <>
                <Camera size={28} color={colors.primary} />
                <Text style={[styles.photoBtnText, { color: colors.textSecondary }]}>Take Photo</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.kioskSubmitBtn, { backgroundColor: colors.primaryFill }, loading && styles.submitBtnDisabled]}
            onPress={handleCheckIn}
            disabled={loading}
            activeOpacity={0.8}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <LogIn size={22} color="#fff" />
                <Text style={styles.kioskSubmitText}>Check In</Text>
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function VisitorsScreen() {
  const glass = useGlass();
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const router = useRouter();
  const { theme } = useTheme();
  const colors = Colors[theme];
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const { isOffline } = useNetworkStatus();
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter | 'all_time'>('today');
  const [customFromDate, setCustomFromDate] = useState<Date>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d;
  });
  const [customToDate, setCustomToDate] = useState<Date>(new Date());

  const [selectedVisitor, setSelectedVisitor] = useState<VisitorLog | null>(null);
  const [checkoutLoading, setCheckoutLoading] = useState<boolean>(false);
  const [isVisitorDetailVisible, setIsVisitorDetailVisible] = useState(false);

  // Kiosk mode
  const [kioskMode, setKioskMode] = useState(false);
  const [showKioskLink, setShowKioskLink] = useState(false);
  const [showOrgDashboard, setShowOrgDashboard] = useState(false);
  const [approvalLoadingId, setApprovalLoadingId] = useState<string | null>(null);

  // Org-wide dashboard (web VMSOrgVisitorDashboard) for org-level roles; server re-checks
  const { user, membership } = useAuth();
  const orgRole = String(membership?.org_role || '').toLowerCase();
  const canSeeOrgVisitors =
    !!membership?.org_id &&
    (!!user?.user_metadata?.is_master_admin ||
      ['org_super_admin', 'org_admin', 'ops_super_admin', 'owner', 'admin', 'tech'].includes(orgRole));

  // Debounce server-side search (web VMSAdminDashboard debounces too)
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 400);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const customRange = `${toISTDateString(customFromDate)},${toISTDateString(customToDate)}`;

  // Fetch visitors via API layer
  const fetchVisitors = useCallback(async () => {
    if (!propertyId) return { visitors: [] as VisitorLog[], stats: { total: 0, checked_in: 0, checked_out: 0 } };
    try {
      const res = await vmsService.fetchVisitors(propertyId, {
        dateFilter: dateFilter === 'all_time' ? 'custom' : dateFilter,
        customDate: dateFilter === 'all_time' ? 'all_time' : dateFilter === 'custom'
          ? customRange
          : undefined,
        status: statusFilter,
        search: debouncedSearch,
      });

      if (res.success && res.data) {
        return {
          visitors: res.data.visitors,
          stats: {
            total: res.data.stats.total_today,
            checked_in: res.data.stats.checked_in,
            checked_out: res.data.stats.checked_out,
          },
        };
      }
      throw new Error(String(res.error || 'Failed to load visitors'));
    } catch (err) {
      console.error('Error fetching visitors:', err);
      // Rethrow so the screen shows ErrorState + Retry instead of an empty list
      throw err;
    }
  }, [propertyId, statusFilter, debouncedSearch, dateFilter, customRange]);

  const { data, isLoading, isFetching, isError, error, refetch } = useServerQuery(
    [...queryKeys.property.visitors(propertyId), statusFilter, dateFilter, dateFilter === 'custom' ? customRange : '', debouncedSearch],
    fetchVisitors,
    { staleTime: 1000 * 60 * 5, refetchOnMount: true }
  );

  // Pull-to-refresh spinner is driven by the gesture, not by isFetching:
  // bound to isFetching, every background revalidation looked like a full reload.
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(refetch);

  const visitors = data?.visitors ?? [];
  const stats = data?.stats ?? { total: 0, checked_in: 0, checked_out: 0 };

  const handleCheckout = async () => {
    if (!selectedVisitor) return;
    setCheckoutLoading(true);
    try {
      // Web admin dashboard uses force-checkout (writes property_activities audit)
      const res = await vmsService.forceCheckout(selectedVisitor.id, propertyId);
      if (res.success) {
        toast.success(`${selectedVisitor.name} checked out`);
        setIsVisitorDetailVisible(false);
        setSelectedVisitor(null);
        refetch();
      } else {
        toast.fromError(res.error, "Couldn't check the visitor out.");
      }
    } catch (err: any) {
      toast.fromError(err, "Couldn't check the visitor out.");
    } finally {
      setCheckoutLoading(false);
    }
  };

  // Web handleApproveEntry (VMSAdminDashboard.tsx:165-190); host-role rule enforced by the server
  const handleApproval = async (visitor: VisitorLog, status: ApprovalStatus) => {
    setApprovalLoadingId(visitor.id);
    try {
      const res = await vmsService.updateApproval(visitor.id, propertyId!, status);
      if (res.success) {
        toast.success(`Visitor entry ${status}.`);
        if (selectedVisitor?.id === visitor.id) {
          setSelectedVisitor((prev) => (prev ? { ...prev, approval_status: status } : prev));
        }
        refetch();
      } else {
        toast.fromError(res.error, "Couldn't update the approval.");
      }
    } finally {
      setApprovalLoadingId(null);
    }
  };

  const handleVisitorPress = (visitor: VisitorLog) => {
    setSelectedVisitor(visitor);
    setIsVisitorDetailVisible(true);
  };

  // Kiosk mode renders full screen
  if (kioskMode) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.primaryFill, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <KioskMode propertyId={propertyId!} onExit={() => setKioskMode(false)} />
      </View>
    );
  }

  const renderVisitorItem = ({ item, index }: { item: VisitorLog; index: number }) => (
    <FadeInView index={index}>
      <VisitorCard
        visitor={item}
        onPress={() => handleVisitorPress(item)}
        onApproval={(st) => handleApproval(item, st)}
        approvalLoading={approvalLoadingId === item.id}
      />
    </FadeInView>
  );

  const filteredAll = visitors;

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom, 12) + 90 }]}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Top Navigation — Scanner REMOVED */}
      <SafeBlurView
        intensity={80}
        tint={glass.tint}
        style={[styles.topNav, {
          backgroundColor: 'transparent',
          borderBottomColor: glass.border,
          paddingTop: insets.top + 10,
          paddingBottom: 16
        }]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%', justifyContent: 'space-between' }}>
          <IconButton
            icon="chevron-back"
            size={24}
            color={colors.text}
            accessibilityLabel="Back"
            onPress={() => router.back()}
            style={[styles.backBtn, { backgroundColor: glass.fill }]}
          />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={{ fontSize: 18, fontFamily: 'Poppins-Bold', color: colors.text }} numberOfLines={1} adjustsFontSizeToFit>
              Visitors
            </Text>
            <Text style={{ fontSize: 11, fontFamily: 'Urbanist-Medium', color: '#94A3B8' }}>
              Visitor Management System
            </Text>
          </View>
          {/* Scanner button removed */}
          <View style={{ width: 40 }} />
        </View>
      </SafeBlurView>


      {/* Hero Header */}
      <SafeBlurView intensity={40} tint={glass.tint} style={[styles.heroHeader, { borderColor: glass.border, borderBottomWidth: 1, overflow: 'hidden' }]}>
        <LinearGradient colors={glass.gradient} style={StyleSheet.absoluteFill} />
        <View style={styles.heroContent}>
          <View>
            <Text style={[styles.heroTitle, { color: colors.text }]}>Visitors</Text>
            <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
              {stats.checked_in} currently on premise
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.kioskBtnHero, { backgroundColor: colors.primaryFill }]}
            onPress={() => setKioskMode(true)}
            activeOpacity={0.8}
          >
            <Monitor size={18} color="#fff" />
            <Text style={[styles.kioskBtnTextHero, { color: '#fff' }]}>Kiosk Mode</Text>
          </TouchableOpacity>
        </View>
      </SafeBlurView>


      {/* Admin actions: kiosk link / QR (web ClientQRGeneratorModal), CSV export, org-wide view */}
      <View style={styles.heroActions}>
        <TouchableOpacity style={[styles.heroActionBtn, { borderColor: glass.border, backgroundColor: glass.fill }]} onPress={() => setShowKioskLink(true)} activeOpacity={0.8}>
          <QrCode size={15} color={colors.text} />
          <Text style={[styles.heroActionText, { color: colors.text }]}>Kiosk Link</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.heroActionBtn, { borderColor: glass.border, backgroundColor: glass.fill }]} onPress={() => shareVisitorsCsv(visitors)} activeOpacity={0.8}>
          <FileDown size={15} color={colors.text} />
          <Text style={[styles.heroActionText, { color: colors.text }]}>Export CSV</Text>
        </TouchableOpacity>
        {canSeeOrgVisitors && (
          <TouchableOpacity style={[styles.heroActionBtn, { borderColor: glass.border, backgroundColor: glass.fill }]} onPress={() => setShowOrgDashboard(true)} activeOpacity={0.8}>
            <Globe size={15} color={colors.text} />
            <Text style={[styles.heroActionText, { color: colors.text }]}>All Properties</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Stats Row — Pending replaced with Checked Out */}
      <View style={styles.statsRow}>
        <StatCard
          label="Today's Visitors"
          value={stats.total}
          icon={<Users size={20} color={colors.primary} />}
          color={colors.primary}
          bgColor={colors.primaryLight}
        />
        <StatCard
          label="Checked In"
          value={stats.checked_in}
          icon={<LogIn size={20} color={colors.success} />}
          color={colors.success}
          bgColor={colors.successBg}
          onPress={() => { setStatusFilter('checked_in'); setActiveTab('all'); }}
        />
        <StatCard
          label="Checked Out"
          value={stats.checked_out}
          icon={<LogOut size={20} color={colors.textSecondary} />}
          color={colors.textSecondary}
          bgColor={glass.fill}
          onPress={() => { setStatusFilter('checked_out'); setActiveTab('all'); }}
        />
      </View>

      {/* Tabs */}
      <SafeBlurView intensity={45} tint={glass.tint} style={[styles.tabBar, { borderColor: glass.border, backgroundColor: glass.fill, overflow: 'hidden' }]}>
        <LinearGradient colors={glass.gradient} style={StyleSheet.absoluteFill} />
        {([
          { key: 'all', label: 'All Visitors', icon: <ClipboardList size={14} /> },
          { key: 'checkin', label: 'Check In', icon: <LogIn size={14} /> },
        ] as const).map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[
              styles.tab,
              activeTab === tab.key && { backgroundColor: colors.primaryFill },
            ]}
            onPress={() => {
              if (tab.key !== activeTab) haptics.select();
              setActiveTab(tab.key);
            }}
            activeOpacity={0.7}
          >
            <View style={{ marginRight: 4 }}>
              {React.cloneElement(tab.icon, { color: activeTab === tab.key ? '#fff' : colors.textSecondary })}
            </View>
            <Text
              style={[
                styles.tabText,
                { color: activeTab === tab.key ? '#fff' : colors.textSecondary },
              ]}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </SafeBlurView>


      {/* Content */}
      {activeTab === 'all' ? (
        <>
          {/* Search + Filters Row */}
          <View style={styles.filterRow}>
            <SafeBlurView intensity={45} tint={glass.tint} style={[styles.searchWrap, { borderColor: glass.border, backgroundColor: glass.fill, overflow: 'hidden' }]}>
              <LinearGradient colors={glass.gradient} style={StyleSheet.absoluteFill} />
              <Search size={16} color={colors.textSecondary} style={{ marginRight: 8 }} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                placeholder="Search by name, phone, host..."
                placeholderTextColor={colors.textTertiary}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
            </SafeBlurView>
            <StatusFilterDropdown value={statusFilter} onChange={setStatusFilter} colors={colors} />
          </View>

          {/* Date Filter */}
          <View style={{ paddingHorizontal: 12, marginBottom: 12 }}>
            <DateFilterDropdown
              value={dateFilter}
              onChange={setDateFilter}
              colors={colors}
              fromDate={customFromDate}
              toDate={customToDate}
              onFromDateChange={setCustomFromDate}
              onToDateChange={setCustomToDate}
            />
          </View>
          {isOffline && <CachedDataBadge style={{ marginHorizontal: 12, marginBottom: 8 }} />}

          {/* Visitor List */}
          {isLoading ? (
            <View style={{ flex: 1, paddingHorizontal: 12 }}>
              <SkeletonLoader type="list" count={5} />
            </View>
          ) : isError && !data ? (
            <ErrorState error={error} fallback="Couldn't load visitors." onRetry={refetch} retrying={isFetching} />
          ) : (
            <FlatList
              style={{ flex: 1 }}
              data={filteredAll}
              renderItem={renderVisitorItem}
              keyExtractor={(item) => item.visitor_id}
              contentContainerStyle={[styles.listContent, filteredAll.length === 0 && { flexGrow: 1 }]}
              ListEmptyComponent={
                searchQuery ? (
                  <NoSearchResults
                    query={searchQuery}
                    onClear={() => setSearchQuery('')}
                  />
                ) : (
                  <EmptyState
                    icon="people-outline"
                    title="No Visitors Found"
                    message={`No visitor entries recorded for ${DATE_FILTER_LABELS[dateFilter]?.toLowerCase() || 'this period'}.`}
                    actionLabel="Check In Visitor"
                    onAction={() => setActiveTab('checkin')}
                  />
                )
              }
              showsVerticalScrollIndicator={false}
              ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
              refreshControl={
                <RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} tintColor={colors.primary} />
              }
            />
          )}
        </>
      ) : (
        <CheckInForm propertyId={propertyId!} onSuccess={refetch} />
      )}

      {/* Visitor Detail Modal */}
      <Modal
        visible={isVisitorDetailVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsVisitorDetailVisible(false)}
      >
        <Pressable 
          style={styles.modalOverlay} 
          onPress={() => setIsVisitorDetailVisible(false)}
        >
          <View style={[styles.detailModalContainer, { backgroundColor: colors.background, borderColor: colors.border, overflow: 'hidden' }]}>
            {selectedVisitor && (
              <VisitorDetailSheet
                visitor={selectedVisitor}
                onClose={() => setIsVisitorDetailVisible(false)}
                onCheckout={handleCheckout}
                loading={checkoutLoading}
                onApproval={(st) => handleApproval(selectedVisitor, st)}
                approvalLoading={approvalLoadingId === selectedVisitor.id}
              />
            )}
          </View>
        </Pressable>
        <AppToast />
      </Modal>

      {/* Kiosk link + QR */}
      <KioskLinkModal visible={showKioskLink} propertyId={propertyId!} onClose={() => setShowKioskLink(false)} />

      {/* Org-wide visitors */}
      {canSeeOrgVisitors && (
        <Modal visible={showOrgDashboard} animationType="slide" onRequestClose={() => setShowOrgDashboard(false)}>
          <OrgVisitorDashboard
            orgId={membership!.org_id!}
            orgName={membership?.org_name}
            onClose={() => setShowOrgDashboard(false)}
          />
          <AppToast />
        </Modal>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const { width } = Dimensions.get('window');

const styles = StyleSheet.create({
  container: { flex: 1 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topNav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  topNavTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.5,
    flex: 1,
    textAlign: 'center',
  },
  bellButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroHeader: {
    paddingHorizontal: 20,
    paddingVertical: 24,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    marginBottom: 20,
  },
  heroContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heroTitle: {
    color: '#FFF',
    fontSize: 28,
    fontFamily: 'Poppins-Bold',
  },
  heroSub: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 14,
    fontFamily: 'Urbanist-Medium',
    marginTop: 2,
  },
  kioskBtnHero: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    gap: 6,
  },
  kioskBtnTextHero: {
    fontSize: 13,
    fontFamily: 'Urbanist-Bold',
  },
  statsRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    gap: 10,
    marginBottom: 12,
  },
  statCard: {
    flex: 1,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  statIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  statLabel: { fontSize: 9, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase', letterSpacing: 0.8 },
  statValue: { fontSize: 22, fontFamily: 'Poppins-Bold', marginTop: 2 },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: 12,
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 12,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    gap: 4,
  },
  tabText: { fontSize: 12, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase', letterSpacing: 0.5 },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    gap: 8,
    marginBottom: 12,
    alignItems: 'center',
  },
  searchWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: { flex: 1, fontSize: 14, fontFamily: 'Urbanist-Regular', padding: 0 },
  statusFilterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    minWidth: 100,
    justifyContent: 'center',
  },
  statusFilterText: { fontSize: 12, fontFamily: 'Urbanist-Bold' },
  statusFilterMenu: {
    position: 'absolute',
    top: 44,
    right: 0,
    width: 140,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 20,
  },
  statusFilterOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  statusFilterOptionText: { fontSize: 13, fontFamily: 'Urbanist-Medium' },
  dateFilterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  dateFilterText: { fontSize: 12, fontFamily: 'Urbanist-Bold' },
  dateFilterMenu: {
    position: 'absolute',
    top: 40,
    left: 0,
    width: 150,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 20,
  },
  dateFilterOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dateFilterOptionText: { fontSize: 13, fontFamily: 'Urbanist-Medium' },
  listContent: { paddingHorizontal: 12, paddingBottom: 100 },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: 100 },
  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: 100 },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 18, fontFamily: 'Poppins-Bold', marginBottom: 6 },
  emptySub: { fontSize: 14, fontFamily: 'Urbanist-Regular', textAlign: 'center', paddingHorizontal: 40 },
  visitorCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  visitorCardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  visitorAvatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  visitorAvatarImg: { width: 46, height: 46 },
  visitorInfo: { flex: 1 },
  visitorNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  visitorName: { fontSize: 15, fontFamily: 'Poppins-Bold', flex: 1 },
  categoryBadge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  categoryText: { fontSize: 9, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase' },
  visitorMeta: { fontSize: 12, fontFamily: 'Urbanist-Regular', marginBottom: 2 },
  visitorTime: { fontSize: 11, fontFamily: 'Urbanist-Regular' },
  visitorStatusCol: { alignItems: 'center', gap: 4 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusLabel: { fontSize: 10, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase' },
  // Detail sheet
  detailHeader: { padding: 20, paddingTop: 12, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  detailCloseBtn: { position: 'absolute', top: 12, right: 12, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  detailAvatarRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 8 },
  detailAvatar: { width: 64, height: 64, borderRadius: 16, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  detailAvatarImg: { width: 64, height: 64 },
  detailNameCol: { flex: 1 },
  detailName: { fontSize: 22, fontFamily: 'Poppins-Bold', color: '#fff' },
  detailVisitorId: { fontSize: 12, fontFamily: 'monospace', color: 'rgba(255,255,255,0.7)', marginTop: 4 },
  detailInfoGrid: { padding: 16, gap: 14 },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  detailRowIcon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  detailRowLabel: { fontSize: 10, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 2 },
  detailRowValue: { fontSize: 14, fontFamily: 'Urbanist-Medium' },
  checkoutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginHorizontal: 16, paddingVertical: 14, borderRadius: 12, marginTop: 8 },
  checkoutBtnText: { color: '#fff', fontSize: 16, fontFamily: 'Poppins-Bold' },
  // Check-in form
  fieldLabel: { fontSize: 12, fontFamily: 'Urbanist-Bold', marginBottom: 6, marginTop: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, fontFamily: 'Urbanist-Regular' },
  suggestionsList: { borderWidth: 1, borderRadius: 10, marginTop: 4, overflow: 'hidden' },
  suggestionItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: 'rgba(0,0,0,0.06)' },
  suggestionText: { fontSize: 14, fontFamily: 'Urbanist-Medium' },
  suggestionSub: { fontSize: 11, fontFamily: 'Urbanist-Regular', marginLeft: 'auto' },
  purposeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  purposeChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  purposeChipText: { fontSize: 13, fontFamily: 'Urbanist-Medium' },
  photoBtn: { borderWidth: 1, borderRadius: 12, paddingVertical: 24, alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed', gap: 8 },
  photoBtnText: { fontSize: 13, fontFamily: 'Urbanist-Regular', marginTop: 4 },
  photoPreview: { width: 80, height: 80, borderRadius: 8 },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 15, borderRadius: 12, marginTop: 24 },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: { color: '#fff', fontSize: 16, fontFamily: 'Poppins-Bold' },
  // Kiosk
  kioskContainer: { flex: 1 },
  kioskHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 16, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  kioskTitle: { fontSize: 20, fontFamily: 'Poppins-Bold', color: '#fff' },
  kioskCloseBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  kioskHeaderBtn: { width: 44, height: 44, borderRadius: 22 },
  kioskFormContent: { padding: 24 },
  kioskFieldLabel: { fontSize: 14, fontFamily: 'Urbanist-Bold', marginBottom: 8, marginTop: 16, textTransform: 'uppercase', letterSpacing: 0.5 },
  kioskInput: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 18, paddingVertical: 16, fontSize: 18, fontFamily: 'Urbanist-Regular' },
  kioskSubmitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 20, borderRadius: 16, marginTop: 28 },
  kioskSubmitText: { color: '#fff', fontSize: 20, fontFamily: 'Poppins-Bold' },
  kioskSuccess: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  kioskSuccessContent: { alignItems: 'center', paddingHorizontal: 32 },
  kioskCheckCircle: { width: 100, height: 100, borderRadius: 50, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
  kioskWelcomeText: { fontSize: 28, fontFamily: 'Poppins-Bold', color: 'rgba(255,255,255,0.8)', marginBottom: 8 },
  kioskSuccessName: { fontSize: 36, fontFamily: 'Poppins-Bold', color: '#fff', marginBottom: 16, textAlign: 'center' },
  kioskSuccessSub: { fontSize: 16, fontFamily: 'Urbanist-Regular', color: 'rgba(255,255,255,0.8)', textAlign: 'center', lineHeight: 24, marginBottom: 40 },
  kioskNewVisitorBtn: { paddingHorizontal: 40, paddingVertical: 16, borderRadius: 30, borderWidth: 2, borderColor: '#fff', marginBottom: 16 },
  kioskNewVisitorText: { color: '#fff', fontSize: 16, fontFamily: 'Poppins-Bold' },
  kioskExitBtn: { paddingHorizontal: 24, paddingVertical: 12 },
  kioskExitText: { color: 'rgba(255,255,255,0.6)', fontSize: 14, fontFamily: 'Urbanist-Regular' },
  kioskIdBox: { backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 18, paddingHorizontal: 28, paddingVertical: 14, alignItems: 'center', marginBottom: 12 },
  kioskIdLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontFamily: 'Urbanist-Bold', letterSpacing: 1.5 },
  kioskIdValue: { color: '#fff', fontSize: 30, fontFamily: 'Poppins-Bold', letterSpacing: 2, marginTop: 4 },
  kioskHomeBody: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
  kioskHomeHint: { fontSize: 14, fontFamily: 'Urbanist-Medium', textAlign: 'center', marginBottom: 24 },
  kioskHomeRow: { flexDirection: 'row', gap: 16 },
  kioskHomeBtn: { flex: 1, aspectRatio: 1, borderRadius: 24, alignItems: 'center', justifyContent: 'center', gap: 8 },
  kioskHomeBtnText: { color: '#fff', fontSize: 26, fontFamily: 'Poppins-Bold' },
  heroActions: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, marginTop: -8, marginBottom: 14, flexWrap: 'wrap' },
  heroActionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(255,255,255,0.06)' },
  heroActionText: { color: '#fff', fontSize: 12, fontFamily: 'Urbanist-Bold' },
  // Modal / Loggers Menu
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  detailModalContainer: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    height: '80%',
  },
  loggersMenu: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 40,
    borderTopWidth: 1,
  },
  loggersHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  loggersTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
  },
  loggerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 16,
  },
  loggerIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loggerInfo: {
    flex: 1,
  },
  loggerName: {
    fontSize: 15,
    fontFamily: 'Poppins-Bold',
  },
  loggerSub: {
    fontSize: 12,
    fontFamily: 'Urbanist-Medium',
  },
  // Date filter
  dateRangeText: { fontSize: 10, color: 'rgba(230,235,238,0.5)', marginLeft: 6 },
  // Date picker modal
  dateModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  dateModalContainer: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: 40,
  },
  dateModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  dateModalTitle: { fontSize: 18, fontFamily: 'Poppins-Bold' },
  dateModalContent: { padding: 20 },
  dateInputLabel: { fontSize: 11, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 },
  dateAdjustRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  dateAdjustBtn: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  dateInputDisplay: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateInputText: { fontSize: 15, fontFamily: 'Urbanist-Medium' },
  quickSelectLabel: { fontSize: 11, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase', letterSpacing: 1, marginTop: 16, marginBottom: 10 },
  quickSelectRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  quickSelectBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  quickSelectBtnText: { fontSize: 12, fontFamily: 'Urbanist-Bold' },
  applyDateBtn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  applyDateBtnText: { color: '#fff', fontSize: 16, fontFamily: 'Poppins-Bold' },
});
