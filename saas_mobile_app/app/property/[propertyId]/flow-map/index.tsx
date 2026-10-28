// @ts-nocheck
import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Dimensions,
  Platform
} from 'react-native';
import { useGlobalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import { serverApi } from '@/lib/serverApi';
import { useTheme } from '@/context';
import TicketCard from '@/components/shared/TicketCard';
import { LinearGradient } from 'expo-linear-gradient';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { queryKeys } from '@/utils/queryKeys';
import { queryClient } from '@/utils/queryClient';
import MstLanesView from '@/components/flowmap/MstLanesView';
import useFlowRealtime from '@/components/flowmap/useFlowRealtime';

/**
 * Two views of the same tickets:
 *  - 'lanes' (default): web's Flow Map layout, waitlist lane + one lane per MST with
 *    assign / unassign via /api/tickets/batch-assign (components/flowmap/MstLanesView)
 *  - 'board': the status board below (ASSIGNED / IN PROGRESS / VALIDATION / COMPLETED)
 */
type ViewMode = 'lanes' | 'board';

const { width: FLOWMAP_WIDTH, height: FLOWMAP_HEIGHT } = Dimensions.get('window');

type StageKey = 'assigned' | 'in_progress' | 'validation' | 'completed';

interface Ticket {
  id: string;
  title: string;
  ticket_number: string;
  status: string;
  priority: string;
  created_at: string;
  resolved_at?: string | null;
  internal?: boolean;
  assigned_to?: string | null;
  photo_before_url?: string;
  assignee?: {
    full_name: string;
    user_photo_url: string;
  };
  creator?: {
    full_name: string;
  };
  ticket_escalation_logs?: any[];
}

interface FlowMapData {
  tickets: Ticket[];
  propertyName: string;
  validationEnabled: boolean;
  viewerId: string | null;
  canMove: boolean;
}

const EMPTY_FLOW: FlowMapData = {
  tickets: [],
  propertyName: 'Property',
  validationEnabled: true,
  viewerId: null,
  canMove: false,
};

const STAGES: { key: StageKey; label: string; icon: string; color: string }[] = [
  { key: 'assigned', label: 'ASSIGNED', icon: 'people-outline', color: '#3B82F6' },
  { key: 'in_progress', label: 'IN PROGRESS', icon: 'construct-outline', color: '#F59E0B' },
  { key: 'validation', label: 'VALIDATION', icon: 'shield-checkmark-outline', color: '#10B981' },
  { key: 'completed', label: 'COMPLETED', icon: 'checkmark-done-circle-outline', color: '#94A3B8' },
];

const DONE_STATUSES = ['resolved', 'completed', 'closed'];
const WORKING_STATUSES = ['assigned', 'in_progress', 'paused'];

/**
 * Which stage a ticket sits in. Same buckets as web's flow map counts
 * (A: assigned/in_progress, C: resolved/completed/closed), plus VALIDATION for
 * pending_validation. open/waitlist are web's waitlist lane, which this board does
 * not have (the server does not return them).
 */
function stageOf(status: string | null | undefined): StageKey | null {
  const s = (status || '').toLowerCase();
  if (DONE_STATUSES.includes(s)) return 'completed';
  if (s === 'pending_validation') return 'validation';
  if (s === 'in_progress' || s === 'paused') return 'in_progress';
  if (s === 'assigned') return 'assigned';
  return null;
}

/** Pull the server's `{ error }` text out of a "Server error 400: {...}" message. */
function serverErrorText(message: string | undefined, fallback: string): string {
  const raw = message || '';
  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart));
      if (parsed?.error) return String(parsed.error);
    } catch {}
  }
  return raw || fallback;
}

type MoveRequest =
  | { kind: 'blocked'; reason: string }
  | { kind: 'post' | 'patch'; endpoint: string; body: Record<string, unknown> };

/**
 * Map a drop to the server route web's equivalent action uses. Nothing here writes
 * a status directly: each route applies web's rules (timestamps, validation reset,
 * activity log, notifications) and its own permission checks.
 *  - → IN PROGRESS: the assignee starting work uses start-work; anyone else (or a
 *    reopen from VALIDATION/COMPLETED) is web's plain status change, PATCH { status }.
 *  - → VALIDATION: resolve (the assignee completes; the route picks
 *    pending_validation, or closed for internal tickets / validation off).
 *  - → COMPLETED: the assignee uses resolve (so validation is not skipped); anyone
 *    else closes via PATCH { status: 'closed' } (logged as force_closed, like web).
 *  - → ASSIGNED: PATCH { status: 'assigned' }, only when the ticket has an assignee.
 */
function planMove(
  ticket: Ticket,
  target: StageKey,
  viewerId: string | null,
  validationEnabled: boolean
): MoveRequest {
  const status = (ticket.status || '').toLowerCase();
  const hasAssignee = !!ticket.assigned_to;
  const isMine = hasAssignee && !!viewerId && ticket.assigned_to === viewerId;
  const isWorking = WORKING_STATUSES.includes(status);
  const id = ticket.id;
  const patchStatus = (s: string): MoveRequest => ({ kind: 'patch', endpoint: `/api/tickets/${id}`, body: { status: s } });
  const resolve: MoveRequest = { kind: 'post', endpoint: `/api/tickets/${id}/resolve`, body: {} };

  if (status === 'paused' && !(isMine && (target === 'validation' || target === 'completed'))) {
    return { kind: 'blocked', reason: 'Work on this request is paused. Open the ticket to resume it.' };
  }

  switch (target) {
    case 'assigned':
      if (!hasAssignee) {
        return { kind: 'blocked', reason: 'This request has no assignee. Assign someone from the ticket screen first.' };
      }
      return patchStatus('assigned');

    case 'in_progress':
      if (!hasAssignee) {
        return { kind: 'blocked', reason: 'This request has no assignee. Assign someone from the ticket screen first.' };
      }
      if (status === 'assigned' && isMine) {
        return { kind: 'post', endpoint: `/api/tickets/${id}/start-work`, body: {} };
      }
      return patchStatus('in_progress');

    case 'validation':
      if (!validationEnabled) {
        return { kind: 'blocked', reason: 'Validation is turned off for this property.' };
      }
      if (!isWorking) {
        return { kind: 'blocked', reason: 'Only work in progress can be sent for validation.' };
      }
      return resolve;

    case 'completed':
      if (isWorking && isMine) return resolve;
      return patchStatus('closed');
  }
}

import { 
  Gesture, 
  GestureDetector, 
  GestureHandlerRootView 
} from 'react-native-gesture-handler';
import Animated, { 
  useSharedValue, 
  useAnimatedStyle, 
  useDerivedValue,
  withSpring, 
  runOnJS,
  interpolate,
  Extrapolate
} from 'react-native-reanimated';

export default function LiveFlowMap() {
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [isDragging, setIsDragging] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('lanes');
  const [lanesPropertyName, setLanesPropertyName] = useState<string | null>(null);

  // Realtime: any ticket change at this property refreshes both views (web ~298-311).
  useFlowRealtime(propertyId, () => {
    if (!propertyId) return;
    queryClient.invalidateQueries({ queryKey: ['flow-lanes', propertyId] });
    queryClient.invalidateQueries({ queryKey: queryKeys.property.flowMap(propertyId) });
  });
  
  // Layout tracking for drop zones
  const sectionLayouts = useSharedValue<Record<string, { y: number, height: number }>>({});
  const [activeDropZone, setActiveDropZone] = useState<string | null>(null);

  // Server: active tickets + tickets finished today (IST), like web's /api/tickets/flow.
  const fetchFlowData = async (): Promise<FlowMapData> => {
    if (!propertyId) return EMPTY_FLOW;
    const res = await serverApi.get<FlowMapData>(`/api/properties/${propertyId}/flow-map`);
    if (res.error || !res.data) {
      console.error('Error fetching flow data:', res.error);
      // Throw so React Query keeps the last good board instead of blanking it.
      throw new Error(serverErrorText(res.error?.message, 'Could not load the flow map.'));
    }
    return { ...EMPTY_FLOW, ...res.data };
  };

  const { data, isLoading, isFetching, refetch } = useServerQuery<FlowMapData>(
    queryKeys.property.flowMap(propertyId),
    fetchFlowData,
    // Only the board view loads this; the lanes view has its own query.
    { staleTime: 1000 * 60 * 5, enabled: !!propertyId && viewMode === 'board' }
  );

  // Pull-to-refresh spinner is driven by the gesture, not by isFetching:
  // bound to isFetching, every background revalidation looked like a full reload.
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(refetch);

  const tickets = data?.tickets ?? [];
  const propertyName = data?.propertyName ?? lanesPropertyName ?? 'Property';
  // Web defaults validation to on when the property has no feature row.
  const validationEnabled = data?.validationEnabled ?? true;
  const viewerId = data?.viewerId ?? null;
  // Requester roles (tenant/super_tenant/client/guest) can view but not move cards, like web.
  const canMove = data?.canMove ?? false;

  const [movingTicketId, setMovingTicketId] = useState<string | null>(null);

  const onRefresh = useCallback(() => {
    refetch();
  }, [refetch]);

  const groupedTickets = useMemo(() => {
    const groups: Record<StageKey, Ticket[]> = { assigned: [], in_progress: [], validation: [], completed: [] };
    tickets.forEach(ticket => {
      const stage = stageOf(ticket.status);
      if (stage) groups[stage].push(ticket);
    });
    return groups;
  }, [tickets]);

  // VALIDATION shows when the feature is on, or when tickets are still waiting in it.
  const activeStages = useMemo(() => {
    return STAGES.filter(s => s.key !== 'validation' || validationEnabled || groupedTickets.validation.length > 0);
  }, [validationEnabled, groupedTickets]);

  // A hidden stage (VALIDATION when off) must not keep a stale drop zone.
  useEffect(() => {
    const visible = new Set(activeStages.map(s => s.key));
    const current = sectionLayouts.value;
    const pruned: Record<string, { y: number; height: number }> = {};
    Object.keys(current).forEach(k => { if (visible.has(k as StageKey)) pruned[k] = current[k]; });
    if (Object.keys(pruned).length !== Object.keys(current).length) sectionLayouts.value = pruned;
  }, [activeStages]);

  const moveTicket = async (ticketId: string, targetStage: StageKey) => {
    if (!canMove || movingTicketId) return;
    const ticket = tickets.find(t => t.id === ticketId);
    if (!ticket || stageOf(ticket.status) === targetStage) return;

    const plan = planMove(ticket, targetStage, viewerId, validationEnabled);
    if (plan.kind === 'blocked') {
      Toast.show({ type: 'info', text1: "Can't move this request", text2: plan.reason });
      return;
    }

    setMovingTicketId(ticketId);
    try {
      const res = plan.kind === 'post'
        ? await serverApi.post<{ message?: string; ticket?: { status?: string } }>(plan.endpoint, plan.body)
        : await serverApi.patch<{ status?: string }>(plan.endpoint, plan.body);
      if (res.error) throw new Error(serverErrorText(res.error.message, 'Could not move the request.'));

      const payload: any = res.data ?? {};
      const finalStatus: string | undefined = payload.ticket?.status ?? payload.status;
      const landed = STAGES.find(s => s.key === stageOf(finalStatus));
      Toast.show({
        type: 'success',
        text1: 'Request updated',
        text2: payload.message ?? (landed ? `Moved to ${landed.label}.` : 'Status updated.'),
      });

      // Other screens hold this ticket too.
      if (propertyId) queryClient.invalidateQueries({ queryKey: queryKeys.property.tickets(propertyId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.property.ticketDetail(ticketId) });
    } catch (error) {
      console.error('Error moving ticket:', error);
      Toast.show({
        type: 'error',
        text1: 'Move failed',
        text2: error instanceof Error ? error.message : 'Could not move the request.',
      });
    } finally {
      setMovingTicketId(null);
      refetch();
    }
  };

  const FlowShuffleStack = ({ tickets, stageKey }: { tickets: Ticket[], stageKey: string }) => {
    const [currentIndex, setCurrentIndex] = useState(0);
    const translateX = useSharedValue(0);

    const displayTickets = useMemo(() => {
        const total = tickets.length;
        if (total === 0) return [];
        const result = [];
        for (let i = 0; i < Math.min(total, 5); i++) {
          result.push(tickets[(currentIndex + i) % total]);
        }
        return result;
    }, [tickets, currentIndex]);

    const handleSwipe = () => {
        translateX.value = 0;
        setCurrentIndex(prev => (prev + 1) % Math.max(1, tickets.length));
    };

    if (tickets.length === 0) {
        return (
            <View style={styles.emptyStage}>
                <Text style={styles.emptyText}>No requests here</Text>
            </View>
        );
    }

    return (
        <View style={styles.stackWrapper}>
            {displayTickets.map((ticket, i) => (
                <FlowDraggableCard 
                    key={ticket.id}
                    ticket={ticket}
                    index={i}
                    total={displayTickets.length}
                    stageKey={stageKey}
                    translateX={translateX}
                    onSwipe={handleSwipe}
                />
            )).reverse()}
        </View>
    );
  };

  function FlowDraggableCard({ 
    ticket, index, total, stageKey, translateX, onSwipe 
  }: { 
    ticket: Ticket; index: number; total: number; stageKey: string; translateX: any; onSwipe: () => void;
  }) {
    const isTop = index === 0;
    const dragY = useSharedValue(0);
    const dragXAdjust = useSharedValue(0);
    const scale = useSharedValue(1);
    const isInteracting = useSharedValue(false);

    const derivedIndex = useDerivedValue(() => {
        return withSpring(index, { damping: 25, stiffness: 150 });
    });

    const checkDropZone = (y: number) => {
        'worklet';
        let foundZone = null;
        const layouts = sectionLayouts.value;
        for (const key in layouts) {
            const zone = layouts[key];
            if (y >= zone.y && y <= zone.y + zone.height) {
                foundZone = key;
                break;
            }
        }
        if (foundZone !== activeDropZone) {
            runOnJS(setActiveDropZone)(foundZone);
        }
        return foundZone;
    };

    const shufflePan = Gesture.Pan()
        .onUpdate((e) => {
            if (!isTop || isDragging) return;
            translateX.value = e.translationX;
        })
        .onEnd((e) => {
            if (!isTop || isDragging) return;
            if (Math.abs(e.translationX) > 120) {
                translateX.value = withSpring(e.translationX > 0 ? FLOWMAP_WIDTH : -FLOWMAP_WIDTH, {}, () => {
                    runOnJS(onSwipe)();
                });
            } else {
                translateX.value = withSpring(0);
            }
        });

    // Requester roles get no drag; while a move is saving, no new drag starts.
    const dropPan = Gesture.Pan()
        .enabled(canMove && !movingTicketId)
        .activateAfterLongPress(250)
        .onStart(() => {
            if (!isTop) return;
            runOnJS(setIsDragging)(true);
            isInteracting.value = true;
            scale.value = withSpring(1.08, { damping: 15 });
        })
        .onUpdate((e) => {
            if (!isTop) return;
            dragXAdjust.value = e.translationX;
            dragY.value = e.translationY;
            checkDropZone(e.absoluteY - 140);
        })
        .onEnd((e) => {
            if (!isTop) return;
            const finalZone = checkDropZone(e.absoluteY - 140);
            if (finalZone && finalZone !== stageKey) {
                runOnJS(moveTicket)(ticket.id, finalZone);
            }
            
            dragXAdjust.value = withSpring(0);
            dragY.value = withSpring(0);
            scale.value = withSpring(1);
            runOnJS(setIsDragging)(false);
            runOnJS(setActiveDropZone)(null);
            isInteracting.value = false;
        });

    const combinedGesture = Gesture.Simultaneous(shufflePan, dropPan);

    const animatedStyle = useAnimatedStyle(() => {
        if (isTop) {
            return {
                transform: [
                    { translateX: translateX.value + dragXAdjust.value },
                    { translateY: dragY.value },
                    { scale: scale.value },
                    { rotate: `${interpolate(translateX.value, [-FLOWMAP_WIDTH, 0, FLOWMAP_WIDTH], [-8, 0, 8], Extrapolate.CLAMP)}deg` }
                ],
                zIndex: 1000,
                elevation: 10,
                shadowOpacity: interpolate(scale.value, [1, 1.05], [0, 0.4], Extrapolate.CLAMP),
            };
        }

        const stackScale = interpolate(Math.abs(translateX.value), [0, 150], [1 - (derivedIndex.value * 0.05), 1 - ((derivedIndex.value - 1) * 0.05)], Extrapolate.CLAMP);
        const stackTranslateY = interpolate(Math.abs(translateX.value), [0, 150], [derivedIndex.value * -15, (derivedIndex.value - 1) * -15], Extrapolate.CLAMP);

        return {
            transform: [
                { scale: withSpring(stackScale) }, 
                { translateY: withSpring(stackTranslateY) }
            ],
            zIndex: total - index,
            opacity: interpolate(derivedIndex.value, [0, 4, 5], [1, 0.8, 0], Extrapolate.CLAMP),
        };
    });

    const badgeStyle = useAnimatedStyle(() => {
        const stage = STAGES.find(s => s.key === activeDropZone);
        return {
            opacity: withSpring(activeDropZone && activeDropZone !== stageKey ? 1 : 0),
            transform: [
                { translateY: -60 },
                { scale: withSpring(activeDropZone ? 1 : 0.8) }
            ]
        };
    });

    const logs = ticket.ticket_escalation_logs;
    let escalationChain = undefined;
    if (logs && logs.length > 0) {
      const sorted = [...logs].sort((a, b) => new Date(a.escalated_at).getTime() - new Date(b.escalated_at).getTime());
      const chain: { name: string; avatar?: string }[] = [];
      sorted.forEach((log, i) => {
        if (i === 0 && log.from_employee?.full_name) chain.push({ name: log.from_employee.full_name, avatar: log.from_employee.user_photo_url });
        if (log.to_employee?.full_name) chain.push({ name: log.to_employee.full_name, avatar: log.to_employee.user_photo_url });
      });
      if (chain.length > 0) escalationChain = chain;
    }

    return (
      <GestureDetector gesture={combinedGesture}>
        <Animated.View 
            style={[styles.shuffledCard, animatedStyle]}
            pointerEvents={isTop ? 'auto' : 'none'}
        >
          {/* Action Badge */}
          {isTop && activeDropZone && activeDropZone !== stageKey && (
            <Animated.View style={[styles.actionBadge, badgeStyle, { backgroundColor: STAGES.find(s => s.key === activeDropZone)?.color || colors.primary }]}>
                <Ionicons name="arrow-down-circle" size={16} color="#FFF" style={{ marginRight: 6 }} />
                <Text style={styles.actionBadgeText}>Move to {STAGES.find(s => s.key === activeDropZone)?.label}</Text>
            </Animated.View>
          )}

          <TicketCard
            id={ticket.id}
            title={ticket.title}
            priority={(ticket.priority?.toUpperCase() as any) || 'MEDIUM'}
            status={
              stageOf(ticket.status) === 'completed' ? 'COMPLETED' :
              stageOf(ticket.status) === 'validation' ? 'PENDING_VALIDATION' :
              stageOf(ticket.status) === 'in_progress' ? 'IN_PROGRESS' :
              ticket.assigned_to ? 'ASSIGNED' : 'OPEN'
            }
            ticketNumber={ticket.ticket_number}
            createdAt={ticket.created_at}
            resolvedAt={ticket.resolved_at}
            assignedTo={ticket.assignee?.full_name || 'Unassigned'}
            assigneePhotoUrl={ticket.assignee?.user_photo_url}
            photoUrl={ticket.photo_before_url}
            raisedByName={ticket.creator?.full_name || 'Anonymous'}
            escalationChain={escalationChain}
            onClick={() => !isDragging && router.push(`/property/${propertyId}/tickets/${ticket.id}` as any)}
            compact={true}
            glass={true}
          />
          {!isTop && (
            <View 
                style={[
                    StyleSheet.absoluteFill, 
                    { backgroundColor: isDark ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.4)' }
                ]} 
            />
          )}
        </Animated.View>
      </GestureDetector>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <LinearGradient
          colors={isDark ? ['#1e293b', '#0f172a'] : ['#ffffff', '#f1f5f9']}
          style={[styles.header, { paddingTop: insets.top + 10 }]}
        >
          <View style={styles.headerRow}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
              <Ionicons name="chevron-back" size={28} color={colors.textPrimary} />
            </TouchableOpacity>
            <View style={styles.headerTitleContainer}>
              <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Live Flow Map</Text>
              <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>{propertyName.toUpperCase()}</Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                if (viewMode === 'lanes') {
                  if (propertyId) queryClient.invalidateQueries({ queryKey: ['flow-lanes', propertyId] });
                } else {
                  onRefresh();
                }
              }}
              style={styles.refreshIcon}
              accessibilityLabel="Refresh"
            >
              <Ionicons name="refresh" size={22} color={colors.primary} />
            </TouchableOpacity>
          </View>
          <View style={[styles.viewToggle, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0' }]}>
            {([
              { key: 'lanes', label: 'MST Lanes', icon: 'git-network-outline' },
              { key: 'board', label: 'Status Board', icon: 'albums-outline' },
            ] as const).map((opt) => {
              const active = viewMode === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  onPress={() => setViewMode(opt.key)}
                  style={[styles.viewToggleBtn, active && { backgroundColor: colors.primary }]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Ionicons name={opt.icon} size={14} color={active ? colors.textInverse : colors.textSecondary} />
                  <Text style={[styles.viewToggleText, { color: active ? colors.textInverse : colors.textSecondary }]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </LinearGradient>

        {viewMode === 'lanes' && propertyId ? (
          <MstLanesView propertyId={propertyId} onPropertyName={setLanesPropertyName} />
        ) : isLoading ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
        <ScrollView
          style={styles.content}
          scrollEnabled={!isDragging}
          contentContainerStyle={{ paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} />}
        >
          {activeStages.map((stage) => {
            const stageTickets = groupedTickets[stage.key] || [];
            const isTarget = activeDropZone === stage.key;
            
            return (
              <View 
                key={stage.key} 
                style={[styles.stageSection, isTarget && styles.stageSectionActive]}
                onLayout={(e) => {
                    const { y, height } = e.nativeEvent.layout;
                    const newLayouts = { ...sectionLayouts.value };
                    newLayouts[stage.key] = { y, height };
                    sectionLayouts.value = newLayouts;
                }}
              >
                <View style={[
                    styles.stageHeader, 
                    { 
                      backgroundColor: isDark ? 'rgba(30, 41, 59, 0.7)' : 'rgba(255, 255, 255, 0.9)',
                      borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)'
                    },
                    isTarget && { backgroundColor: stage.color + '22', borderColor: stage.color }
                ]}>
                  <View style={[styles.stageIndicator, { backgroundColor: stage.color }]} />
                  <Ionicons name={stage.icon as any} size={18} color={stage.color} style={{ marginRight: 8 }} />
                  <Text style={[styles.stageLabel, { color: colors.textPrimary }]}>{stage.label}</Text>
                  <View style={[styles.stageCount, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#f1f5f9' }]}>
                    <Text style={[styles.stageCountText, { color: colors.textSecondary }]}>{stageTickets.length}</Text>
                  </View>
                </View>

                <View style={[styles.stageContent, { height: stageTickets.length > 0 ? 300 : 80 }]}>
                   <FlowShuffleStack tickets={stageTickets} stageKey={stage.key} />
                </View>
              </View>
            );
          })}
        </ScrollView>
        )}
      </View>

    </GestureHandlerRootView>
  );
}


const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 15,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.05)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: -10,
  },
  headerTitleContainer: {
    flex: 1,
    marginLeft: 10,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 1,
  },
  viewToggle: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    marginTop: 12,
  },
  viewToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 7,
    borderRadius: 8,
  },
  viewToggleText: {
    fontSize: 12,
    fontWeight: '800',
  },
  refreshIcon: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flex: 1,
    paddingTop: 10,
  },
  stageSection: {
    marginBottom: 10,
  },
  stageSectionActive: {
    transform: [{ scale: 1.02 }],
  },
  stageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  stageIndicator: {
    position: 'absolute',
    left: 0,
    top: '50%',
    marginTop: -10,
    width: 3,
    height: 20,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
  },
  stageLabel: {
    flex: 1,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  stageCount: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 12,
    marginRight: 10,
  },
  stageCountText: {
    fontSize: 10,
    fontWeight: '800',
  },
  stageContent: {
    paddingHorizontal: 16,
    paddingTop: 55,
    paddingBottom: 20,
    alignItems: 'center',
  },
  stackWrapper: {
    width: '100%',
    height: 250,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shuffledCard: {
    position: 'absolute',
    width: '100%',
    height: 245,
    borderRadius: 16,
    overflow: 'hidden',
  },
  emptyStage: {
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    color: '#94A3B8',
    fontSize: 12,
    fontStyle: 'italic',
  },
  actionBadge: {
    position: 'absolute',
    top: 50,
    left: '10%',
    right: '10%',
    height: 44,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    zIndex: 2000,
    elevation: 8,
  },
  actionBadgeText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
  }
});
