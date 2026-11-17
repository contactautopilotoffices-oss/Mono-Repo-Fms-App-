import React, { useState } from 'react';
import { useServerQuery } from '@/hooks/useServerQuery';
import { Image } from 'expo-image';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Modal,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/utils/api/mobileApi';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context';
import { markNotificationRead } from '@/services/notificationService';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import IconButton from '@/components/ui/IconButton';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
import { isTaskType, taskRouteFor } from '@/components/tasks/taskLinks';
import { hrRouteFor } from '@/components/hr/hrLinks';
import { resolveStorageUrl } from '@/lib/storageUrl';

interface Props {
  visible: boolean;
  onClose: () => void;
  propertyId: string;
  role?: string;
}

type TabKey = 'notifications' | 'pending';

const NO_NOTIFICATIONS: any[] = [];

export default function NotificationModal({ visible, onClose, propertyId, role }: Props) {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>('notifications');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const queryClient = useQueryClient();

  const isChecklistNotif = (n: any) => {
    const typeStr = String(n.type || n.notification_type || n.entity_type || '').toLowerCase();
    const titleStr = String(n.title || '').toLowerCase();
    const bodyStr = String(n.body || n.message || '').toLowerCase();
    return (
      typeStr.includes('checklist') ||
      typeStr.includes('sop') ||
      titleStr.includes('checklist') ||
      titleStr.includes('sop') ||
      bodyStr.includes('checklist') ||
      bodyStr.includes('sop')
    );
  };

  // The endpoint scopes by the signed-in user and the optional role; propertyId
  // is only used for navigation, so it stays out of the key.
  const notificationsKey = ['notifications', user?.id ?? '', role ?? 'all'];
  const { data, isLoading, isFetching, error, refetch } = useServerQuery<any[]>(
    notificationsKey,
    async () => {
      const url = role ? `/api/users/notifications?role=${encodeURIComponent(role)}` : '/api/users/notifications';
      const response = await apiFetch<{ success: boolean; data: any[] }>(url);
      if (!response.success || !response.data) {
        throw new Error('Failed to load notifications');
      }
      const rawData = response.data || [];
      const isTenant = role === 'tenant';
      return isTenant ? rawData.filter((n) => !isChecklistNotif(n)) : rawData;
    },
    // Only fetch while the modal is open. staleTime 0 keeps the old behaviour of
    // revalidating on every open, but cached rows now paint immediately.
    { enabled: visible && !!user, staleTime: 0 }
  );
  const notifications = data ?? NO_NOTIFICATIONS;
  const { refreshing, onRefresh } = usePullToRefresh(refetch);

  const getIconName = (type?: string) => {
    if (isTaskType(type)) return type === 'TASK_COMPLETED' ? 'checkmark-done' : type === 'TASK_OVERDUE' ? 'alarm' : 'checkbox';
    switch (type) {
      case 'TICKET_CREATED':
      case 'ticket_assigned': return 'time';
      case 'TICKET_ESCALATED':
      case 'sla_warning': return 'timer';
      case 'visitor_arrived': return 'person';
      default: return 'notifications';
    }
  };

  const getIconColor = (type?: string) => {
    if (isTaskType(type)) return type === 'TASK_COMPLETED' ? '#10B981' : type === 'TASK_OVERDUE' ? '#EF4444' : '#6366F1';
    switch (type) {
      case 'TICKET_CREATED':
      case 'ticket_assigned': return '#3B82F6';
      case 'TICKET_ESCALATED':
      case 'sla_warning': return '#F59E0B';
      case 'visitor_arrived': return '#10B981';
      default: return '#708F96';
    }
  };

  const formatNotificationTime = (dateString: string) => {
    const date = new Date(dateString);
    const today = new Date();
    const diffMs = today.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  // Mark one row read: update the cached list right away (dot disappears), then tell the server.
  const markRead = (item: any) => {
    if (!item?.id || item.is_read) return;
    queryClient.setQueryData(notificationsKey, (prev: any[] | undefined) =>
      prev ? prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)) : prev
    );
    markNotificationRead(String(item.id)).catch(() => {});
  };

  const handleNotificationPress = (item: any) => {
    markRead(item);
    // Task Manager rows (TASK_* types, or web links with ?tab=tasks) open the org-wide tasks screens.
    const taskRoute = taskRouteFor({ type: item.type ?? item.notification_type, link: item.deep_link, taskId: item.task_id });
    if (taskRoute) {
      onClose();
      router.push(taskRoute as never);
      return;
    }
    // HR ticket rows (web /hr-tickets links with id= or ticketId=, HR_TICKET_* types) open the HR screens.
    const hrRoute = hrRouteFor({ type: item.type ?? item.notification_type, link: item.deep_link });
    if (hrRoute) {
      onClose();
      router.push(hrRoute as never);
      return;
    }
    if (item.ticket_id) {
      router.push(`/property/${propertyId}/tickets/${item.ticket_id}`);
      onClose();
    }
    // No linked ticket: stay on the list; the row is now marked read.
  };

  const renderItem = ({ item }: { item: any }) => (
    <TouchableOpacity
      style={[styles.notificationItem, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : colors.surface, borderColor: colors.border }]}
      onPress={() => handleNotificationPress(item)}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityHint={item.ticket_id ? 'Opens the ticket' : isTaskType(item.type ?? item.notification_type) ? 'Opens Tasks' : undefined}
    >
      {item.photo_url ? (
        <Image
          source={{ uri: resolveStorageUrl(item.photo_url) }}
          style={[styles.iconContainer, styles.imagePlaceholder, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' }]}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          recyclingKey={String(item.id)}
        />
      ) : (
        <View style={[styles.iconContainer, { backgroundColor: `${getIconColor(item.type ?? item.notification_type)}20` }]}>
          <Ionicons name={getIconName(item.type ?? item.notification_type)} size={20} color={getIconColor(item.type ?? item.notification_type)} />
        </View>
      )}
      <View style={styles.notificationContent}>
        <View style={styles.notificationHeader}>
          <Text style={[styles.notificationTitle, { color: colors.textPrimary }, item.is_read && { fontWeight: '500' }]} numberOfLines={1}>{item.title}</Text>
          {!item.is_read && <View style={styles.unreadDot} />}
        </View>
        <Text style={[styles.notificationBody, { color: colors.textSecondary }]} numberOfLines={2}>{item.body || item.message}</Text>
        <Text style={[styles.notificationTime, { color: isDark ? colors.textTertiary : colors.textSecondary }]}>{formatNotificationTime(item.created_at)}</Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.modalContent, { paddingTop: insets.top + 10 }]}>
          <View style={styles.header}>
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Notifications</Text>
            <IconButton accessibilityLabel="Close notifications" onPress={onClose} size={24} />
          </View>

          {isLoading && !data ? (
            <LoadingState variant="list" count={6} style={{ paddingHorizontal: 0 }} />
          ) : error && !data ? (
            <ErrorState
              error={error}
              fallback="We couldn't load your notifications. Please try again."
              onRetry={() => refetch()}
              retrying={isFetching}
            />
          ) : (
            <FlatList
              data={notifications}
              keyExtractor={(item) => String(item.id)}
              renderItem={renderItem}
              contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 40 }]}
              showsVerticalScrollIndicator={false}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
              ListEmptyComponent={
                <EmptyState
                  icon="notifications-outline"
                  title="No notifications yet"
                  message="Updates about your tickets and visitors show up here."
                />
              }
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  modalContent: { flex: 1, padding: 20, paddingBottom: 0 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, marginRight: -10 },
  headerTitle: { fontSize: 24, fontWeight: '700' },
  closeButton: { padding: 8 },
  loader: { flex: 1, justifyContent: 'center' },
  listContent: { paddingBottom: 100 },
  notificationItem: { flexDirection: 'row', borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 14, marginBottom: 10 },
  iconContainer: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  imagePlaceholder: { overflow: 'hidden' },
  notificationContent: { flex: 1 },
  notificationHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  notificationTitle: { fontSize: 15, fontWeight: '600', flex: 1 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#3B82F6', marginLeft: 8 },
  notificationBody: { fontSize: 13, lineHeight: 18, marginBottom: 6 },
  notificationTime: { fontSize: 11 },
});
