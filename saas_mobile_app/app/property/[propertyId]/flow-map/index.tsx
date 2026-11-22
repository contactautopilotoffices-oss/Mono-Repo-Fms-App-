// @ts-nocheck
import { LightThemeScope } from '@/context/ThemeContext';
import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Dimensions,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useGlobalSearchParams, useRouter } from 'expo-router';
import { useModuleBack } from '@/lib/useModuleBack';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toast } from '@/lib/toast';
import { haptics } from '@/lib/haptics';
import { friendlyError } from '@/lib/errors';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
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

import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
  withTiming,
  runOnJS,
  interpolate,
  Extrapolate,
  FadeIn,
  FadeOut,
  type SharedValue,
} from 'react-native-reanimated';

/** Status a card shows the moment it is dropped, before the server answers. */
const OPTIMISTIC_STATUS: Record<StageKey, string> = {
  assigned: 'assigned',
  in_progress: 'in_progress',
  validation: 'pending_validation',
  completed: 'closed',
};

/**
 * Everything the (module-level) stack/card components need from the screen.
 * The components used to be defined inside the screen's render, so every state
 * change (drop-zone highlight, isDragging) created a NEW component type and React
 * remounted the dragged card mid-gesture. Hoisted + context = stable identity.
 */
interface FlowBoardContextValue {
  sectionLayouts: SharedValue<Record<string, { y: number; height: number }>>;
  scrollY: SharedValue<number>;
  scrollTop: SharedValue<number>;
  activeZone: SharedValue<string | null>;
  dragging: SharedValue<boolean>;
  setActiveDropZone: (zone: string | null) => void;
  setDraggingTicketId: (id: string | null) => void;
  canDrag: boolean;
  /** Returns true when the move was accepted (card moves optimistically). */
  onDrop: (ticketId: string, zone: StageKey) => boolean;
  onOpen: (ticketId: string) => void;
  isDark: boolean;
  primary: string;
  swipeWidth: number;
}

const FlowBoardContext = React.createContext<FlowBoardContextValue | null>(null);
/** Changes during a drag; only the badge reads it, so cards don't re-render per zone. */
const FlowDragStateContext = React.createContext<{ activeDropZone: string | null; draggingTicketId: string | null }>({
  activeDropZone: null,
  draggingTicketId: null,
});

const hapticSelect = () => haptics.select();
const hapticTap = () => haptics.tap();

const FlowShuffleStack = React.memo(function FlowShuffleStack({ tickets, stageKey }: { tickets: Ticket[]; stageKey: StageKey }) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const translateX = useSharedValue(0);
  const { isDark } = useTheme();

  const displayTickets = useMemo(() => {
    const total = tickets.length;
    if (total === 0) return [];
    const result: Ticket[] = [];
    for (let i = 0; i < Math.min(total, 5); i++) {
      result.push(tickets[(currentIndex + i) % total]);
    }
    return result;
  }, [tickets, currentIndex]);

  const handleSwipe = useCallback(() => {
    translateX.value = 0;
    setCurrentIndex((prev) => (prev + 1) % Math.max(1, tickets.length));
  }, [tickets.length]);

  if (tickets.length === 0) {
    return (
      <View style={styles.emptyStage}>
        <Text style={[styles.emptyText, !isDark && { color: '#64748B' }]}>No requests here</Text>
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
});

function DropBadge({ ticketId, stageKey }: { ticketId: string; stageKey: StageKey }) {
  const { activeDropZone, draggingTicketId } = React.useContext(FlowDragStateContext);
  const { primary } = React.useContext(FlowBoardContext)!;
  if (draggingTicketId !== ticketId || !activeDropZone || activeDropZone === stageKey) return null;
  const stage = STAGES.find((s) => s.key === activeDropZone);
  return (
    <Animated.View
      entering={FadeIn.duration(120)}
      exiting={FadeOut.duration(120)}
      style={[styles.actionBadge, { transform: [{ translateY: -60 }], backgroundColor: stage?.color || primary }]}
    >
      <Ionicons name="arrow-down-circle" size={16} color="#FFF" style={{ marginRight: 6 }} />
      <Text style={styles.actionBadgeText}>Move to {stage?.label}</Text>
    </Animated.View>
  );
}

const FlowDraggableCard = React.memo(function FlowDraggableCard({
  ticket, index, total, stageKey, translateX, onSwipe,
}: {
  ticket: Ticket; index: number; total: number; stageKey: StageKey; translateX: SharedValue<number>; onSwipe: () => void;
}) {
  const ctx = React.useContext(FlowBoardContext)!;
  const {
    sectionLayouts, scrollY, scrollTop, activeZone, dragging,
    setActiveDropZone, setDraggingTicketId, canDrag, onDrop, onOpen, isDark, swipeWidth,
  } = ctx;
  const isTop = index === 0;
  const dragY = useSharedValue(0);
  const dragXAdjust = useSharedValue(0);
  const scale = useSharedValue(1);
  const dropped = useSharedValue(0);

  const derivedIndex = useDerivedValue(() => withSpring(index, { damping: 25, stiffness: 150 }));

  const resetCard = useCallback(() => {
    dragXAdjust.value = withSpring(0);
    dragY.value = withSpring(0);
    scale.value = withSpring(1);
    dropped.value = withTiming(0, { duration: 120 });
  }, []);

  // Runs on JS after a drop on another stage. Accepted → the card stays where it
  // was let go (faded) and re-renders in its new stage from the optimistic cache
  // write; refused (blocked move) → it springs back.
  const handleDrop = useCallback((zone: StageKey) => {
    const accepted = onDrop(ticket.id, zone);
    if (!accepted) resetCard();
  }, [onDrop, ticket.id, resetCard]);

  const gesture = useMemo(() => {
    // Content-space Y of the finger: window Y → ScrollView Y (+ scroll offset).
    const zoneAt = (absoluteY: number) => {
      'worklet';
      const y = absoluteY - scrollTop.value + scrollY.value;
      const layouts = sectionLayouts.value;
      for (const key in layouts) {
        const zone = layouts[key];
        if (y >= zone.y && y <= zone.y + zone.height) return key;
      }
      return null;
    };
    const updateZone = (absoluteY: number) => {
      'worklet';
      const found = zoneAt(absoluteY);
      if (found !== activeZone.value) {
        activeZone.value = found;
        runOnJS(setActiveDropZone)(found);
        if (found && found !== stageKey) runOnJS(hapticSelect)();
      }
      return found;
    };

    const shufflePan = Gesture.Pan()
      .enabled(isTop)
      .onUpdate((e) => {
        if (dragging.value) return;
        translateX.value = e.translationX;
      })
      .onEnd((e) => {
        if (dragging.value) return;
        if (Math.abs(e.translationX) > 120) {
          translateX.value = withSpring(e.translationX > 0 ? swipeWidth : -swipeWidth, {}, () => {
            runOnJS(onSwipe)();
          });
        } else {
          translateX.value = withSpring(0);
        }
      });

    // Requester roles get no drag; while a move is saving, no new drag starts.
    const dropPan = Gesture.Pan()
      .enabled(isTop && canDrag)
      .activateAfterLongPress(250)
      .onStart(() => {
        dragging.value = true;
        runOnJS(setDraggingTicketId)(ticket.id);
        runOnJS(hapticSelect)();
        scale.value = withSpring(1.08, { damping: 15 });
      })
      .onUpdate((e) => {
        dragXAdjust.value = e.translationX;
        dragY.value = e.translationY;
        updateZone(e.absoluteY);
      })
      .onEnd((e) => {
        const finalZone = zoneAt(e.absoluteY);
        if (finalZone && finalZone !== stageKey) {
          dropped.value = withTiming(1, { duration: 120 });
          runOnJS(hapticTap)();
          runOnJS(handleDrop)(finalZone as StageKey);
        } else {
          dragXAdjust.value = withSpring(0);
          dragY.value = withSpring(0);
          scale.value = withSpring(1);
        }
      })
      .onFinalize(() => {
        dragging.value = false;
        activeZone.value = null;
        runOnJS(setDraggingTicketId)(null);
        runOnJS(setActiveDropZone)(null);
      });

    return Gesture.Simultaneous(shufflePan, dropPan);
  }, [isTop, canDrag, stageKey, swipeWidth, ticket.id, onSwipe, handleDrop]);

  const animatedStyle = useAnimatedStyle(() => {
    if (isTop) {
      return {
        transform: [
          { translateX: translateX.value + dragXAdjust.value },
          { translateY: dragY.value },
          { scale: scale.value },
          { rotate: `${interpolate(translateX.value, [-swipeWidth, 0, swipeWidth], [-8, 0, 8], Extrapolate.CLAMP)}deg` },
        ],
        zIndex: 1000,
        elevation: 10,
        opacity: 1 - dropped.value * 0.6,
        shadowOpacity: interpolate(scale.value, [1, 1.05], [0, 0.4], Extrapolate.CLAMP),
      };
    }

    const stackScale = interpolate(Math.abs(translateX.value), [0, 150], [1 - (derivedIndex.value * 0.05), 1 - ((derivedIndex.value - 1) * 0.05)], Extrapolate.CLAMP);
    const stackTranslateY = interpolate(Math.abs(translateX.value), [0, 150], [derivedIndex.value * -15, (derivedIndex.value - 1) * -15], Extrapolate.CLAMP);

    return {
      transform: [
        { scale: withSpring(stackScale) },
        { translateY: withSpring(stackTranslateY) },
      ],
      zIndex: total - index,
      opacity: interpolate(derivedIndex.value, [0, 4, 5], [1, 0.8, 0], Extrapolate.CLAMP),
    };
  });

  const escalationChain = useMemo(() => {
    const logs = ticket.ticket_escalation_logs;
    if (!logs || logs.length === 0) return undefined;
    const sorted = [...logs].sort((a, b) => new Date(a.escalated_at).getTime() - new Date(b.escalated_at).getTime());
    const chain: { name: string; avatar?: string }[] = [];
    sorted.forEach((log, i) => {
      if (i === 0 && log.from_employee?.full_name) chain.push({ name: log.from_employee.full_name, avatar: log.from_employee.user_photo_url });
      if (log.to_employee?.full_name) chain.push({ name: log.to_employee.full_name, avatar: log.to_employee.user_photo_url });
    });
    return chain.length > 0 ? chain : undefined;
  }, [ticket.ticket_escalation_logs]);

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[styles.shuffledCard, animatedStyle]}
        pointerEvents={isTop ? 'auto' : 'none'}
      >
        {isTop && <DropBadge ticketId={ticket.id} stageKey={stageKey} />}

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
          onClick={() => { if (!dragging.value) onOpen(ticket.id); }}
          compact={true}
          glass={true}
        />
        {!isTop && (
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: isDark ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.4)' },
            ]}
          />
        )}
      </Animated.View>
    </GestureDetector>
  );
});

// Owner 2026-11-20: old screens render in the light Ops look like the rest of the app.
export default function LiveFlowMapRoute() {
  return (
    <LightThemeScope>
      <LiveFlowMap />
    </LightThemeScope>
  );
}

function LiveFlowMap() {
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const moduleBack = useModuleBack();
  const { width: windowWidth } = useWindowDimensions();
  // Board column follows the window (phones: full width minus gutters; tablets: capped).
  const boardWidth = Math.min(windowWidth - 32, 560);

  const [isDragging, setIsDragging] = useState(false);
  const [draggingTicketId, setDraggingTicketIdState] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('lanes');
  const [lanesPropertyName, setLanesPropertyName] = useState<string | null>(null);

  // Realtime: any ticket change at this property refreshes both views (web ~298-311).
  useFlowRealtime(propertyId, () => {
    if (!propertyId) return;
    queryClient.invalidateQueries({ queryKey: ['flow-lanes', propertyId] });
    queryClient.invalidateQueries({ queryKey: queryKeys.property.flowMap(propertyId) });
  });

  // Layout tracking for drop zones (content-space Y of each stage section)
  const sectionLayouts = useSharedValue<Record<string, { y: number, height: number }>>({});
  const scrollY = useSharedValue(0);
  const scrollTop = useSharedValue(0);
  const activeZone = useSharedValue<string | null>(null);
  const dragging = useSharedValue(false);
  // Wrapper around the board ScrollView: its window Y converts finger Y to content Y.
  const boardRef = useRef<View>(null);
  const [activeDropZone, setActiveDropZone] = useState<string | null>(null);

  const setDraggingTicketId = useCallback((id: string | null) => {
    setDraggingTicketIdState(id);
    setIsDragging(!!id);
  }, []);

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

  const { data, isLoading, isError, error, isFetching, refetch } = useServerQuery<FlowMapData>(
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
  const movingRef = useRef(false);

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

  // Latest values for the stable drop handler below.
  const latest = useRef({ tickets, canMove, viewerId, validationEnabled, propertyId, refetch });
  latest.current = { tickets, canMove, viewerId, validationEnabled, propertyId, refetch };

  /**
   * Drop handler. Moves the card in the cache right away (optimistic), then calls
   * the same server route as before; on failure the cache is rolled back and a
   * toast explains why. Returns false when the move is refused up front.
   */
  const moveTicket = useCallback((ticketId: string, targetStage: StageKey): boolean => {
    const { tickets: list, canMove: allowed, viewerId: viewer, validationEnabled: validation, propertyId: pid, refetch: refresh } = latest.current;
    if (!allowed || movingRef.current || !pid) return false;
    const ticket = list.find(t => t.id === ticketId);
    if (!ticket || stageOf(ticket.status) === targetStage) return false;

    const plan = planMove(ticket, targetStage, viewer, validation);
    if (plan.kind === 'blocked') {
      toast.info("Can't move this request", plan.reason);
      return false;
    }

    movingRef.current = true;
    setMovingTicketId(ticketId);

    const key = queryKeys.property.flowMap(pid);
    const previous = queryClient.getQueryData<FlowMapData>(key);
    const patchStatus = (status: string) =>
      queryClient.setQueryData<FlowMapData>(key, (old) =>
        old ? { ...old, tickets: old.tickets.map(t => (t.id === ticketId ? { ...t, status } : t)) } : old
      );
    void queryClient.cancelQueries({ queryKey: key });
    patchStatus(OPTIMISTIC_STATUS[targetStage]);

    (async () => {
      try {
        const res = plan.kind === 'post'
          ? await serverApi.post<{ message?: string; ticket?: { status?: string } }>(plan.endpoint, plan.body)
          : await serverApi.patch<{ status?: string }>(plan.endpoint, plan.body);
        if (res.error) throw new Error(serverErrorText(res.error.message, 'Could not move the request.'));

        const payload: any = res.data ?? {};
        const finalStatus: string | undefined = payload.ticket?.status ?? payload.status;
        if (finalStatus) patchStatus(finalStatus);
        const landed = STAGES.find(s => s.key === stageOf(finalStatus));
        toast.success('Request updated', payload.message ?? (landed ? `Moved to ${landed.label}.` : 'Status updated.'));

        // Other screens hold this ticket too.
        queryClient.invalidateQueries({ queryKey: queryKeys.property.tickets(pid) });
        queryClient.invalidateQueries({ queryKey: queryKeys.property.ticketDetail(ticketId) });
      } catch (err) {
        console.error('Error moving ticket:', err);
        if (previous) queryClient.setQueryData(key, previous);
        toast.error('Move failed', friendlyError(err, "Couldn't move the request. It was put back."));
      } finally {
        movingRef.current = false;
        setMovingTicketId(null);
        refresh();
      }
    })();
    return true;
  }, []);

  const openTicket = useCallback((ticketId: string) => {
    router.push(`/property/${latest.current.propertyId}/tickets/${ticketId}` as any);
  }, [router]);

  const boardCtx = useMemo<FlowBoardContextValue>(() => ({
    sectionLayouts,
    scrollY,
    scrollTop,
    activeZone,
    dragging,
    setActiveDropZone,
    setDraggingTicketId,
    canDrag: canMove && !movingTicketId,
    onDrop: moveTicket,
    onOpen: openTicket,
    isDark,
    primary: colors.primaryFill,
    swipeWidth: windowWidth,
  }), [canMove, movingTicketId, moveTicket, openTicket, isDark, colors.primaryFill, windowWidth, setDraggingTicketId]);

  const dragState = useMemo(() => ({ activeDropZone, draggingTicketId }), [activeDropZone, draggingTicketId]);

  const measureScrollTop = useCallback(() => {
    boardRef.current?.measureInWindow((_x: number, y: number) => {
      scrollTop.value = y;
    });
  }, []);

  return (
    <View style={{ flex: 1 }}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <LinearGradient
          colors={isDark ? ['#1e293b', '#0f172a'] : ['#ffffff', '#f1f5f9']}
          style={[styles.header, { paddingTop: insets.top + 10 }]}
        >
          <View style={styles.headerRow}>
            <TouchableOpacity onPress={moduleBack} style={styles.backBtn}>
              <Ionicons name="chevron-back" size={28} color={colors.textPrimary} />
            </TouchableOpacity>
            <View style={styles.headerTitleContainer}>
              <Text style={[styles.headerTitle, { color: colors.textPrimary }]} numberOfLines={1}>Live Flow Map</Text>
              <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>{propertyName.toUpperCase()}</Text>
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
                  onPress={() => { if (!active) haptics.select(); setViewMode(opt.key); }}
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
        ) : isLoading && !data ? (
          <LoadingState variant="cards" count={3} style={{ padding: 16 }} />
        ) : isError && !data ? (
          <ErrorState
            error={error}
            fallback="Couldn't load the flow map."
            onRetry={() => refetch()}
            retrying={isFetching}
          />
        ) : (
        <FlowBoardContext.Provider value={boardCtx}>
        <FlowDragStateContext.Provider value={dragState}>
        <View ref={boardRef} collapsable={false} style={{ flex: 1 }} onLayout={measureScrollTop}>
        <ScrollView
          style={styles.content}
          scrollEnabled={!isDragging}
          contentContainerStyle={{ paddingTop: 10, paddingBottom: 100 }}
          onScroll={(e) => { scrollY.value = e.nativeEvent.contentOffset.y; }}
          scrollEventThrottle={32}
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
                    measureScrollTop();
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
                  <View style={{ width: boardWidth, alignItems: 'center' }}>
                    <FlowShuffleStack tickets={stageTickets} stageKey={stage.key} />
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>
        </View>
        </FlowDragStateContext.Provider>
        </FlowBoardContext.Provider>
        )}
      </View>
    </View>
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
    fontFamily: 'Poppins-SemiBold', fontSize: 20,
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontFamily: 'Urbanist-Bold', fontSize: 10,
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
    fontFamily: 'Urbanist-Bold', fontSize: 12,
  },
  refreshIcon: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flex: 1,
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
    fontFamily: 'Urbanist-Bold', fontSize: 11,
    letterSpacing: 1,
  },
  stageCount: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 12,
    marginRight: 10,
  },
  stageCountText: {
    fontFamily: 'Urbanist-Bold', fontSize: 10,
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
    fontFamily: 'Urbanist-Regular', fontSize: 12,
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
    fontFamily: 'Urbanist-Bold', fontSize: 13,
    letterSpacing: 0.5,
  }
});
