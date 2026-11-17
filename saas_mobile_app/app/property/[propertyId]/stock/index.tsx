// @ts-nocheck
import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Dimensions,
  useWindowDimensions,
} from "react-native";
import { useGlobalSearchParams, useRouter, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/context";
import { useAuth } from "@/hooks/useAuth";
import { useQueryClient } from "@tanstack/react-query";
import { Colors } from "@/constants/Colors";
import { stockService } from "@/services/stockService";
import { LinearGradient } from "expo-linear-gradient";
import { FlashList } from "@shopify/flash-list";
import Animated, { FadeInUp } from "react-native-reanimated";
import SkeletonLoader from '@/components/ui/SkeletonLoader';
import SafeBlurView from "@/components/ui/SafeBlurView";
import { EmptyState, NoSearchResults, CachedDataBadge } from "@/components/ui/StateViews";
import SwipeableCard, { SwipeAction } from "@/components/ui/SwipeableCard";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import BulkImportModal from "@/components/stock/BulkImportModal";
import StockScannerModal from "@/components/stock/StockScannerModal";
import { StockHistoryModal } from "@/components/stock/StockHistoryModal";
import CurrentStockModal from "@/components/stock/CurrentStockModal";
import StockQRSheetModal from "@/components/stock/StockQRSheetModal";
import StockReportView from "@/components/stock/StockReportView";
import StockItemEditModal from "@/components/stock/StockItemEditModal";
import StockSettingsModal from "@/components/stock/StockSettingsModal";
import { bulkDeleteStockItems, shareItemQr } from "@/components/stock/stockItemActions";
import {
  getUnitConversion,
  toBaseQuantity,
  entryUnitLabel,
  cleanUnitLabel,
  formatQty,
} from "@/components/stock/stockUnits";

import {
  STATUS_COLORS,
  type StatusType,
} from "@/constants/designSystem";
import {
  Package,
  Plus,
  Search,
  Filter,
  AlertTriangle,
  ArrowUpCircle,
  ArrowDownCircle,
  X,
  QrCode,
  ChevronRight,
  TrendingDown,
  History,
  ArrowLeft,
  Scan,
  RefreshCw,
  Download,
  Upload,
  Settings,
  Pencil,
  Trash2,
  ClipboardList,
  Archive,
  CheckSquare,
  Square,
} from "lucide-react-native";
import { useServerQuery } from "@/hooks/useServerQuery";
import { queryKeys } from '@/utils/queryKeys';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import AppSheet from '@/components/ui/AppSheet';
import IconButton from '@/components/ui/IconButton';
import Skeleton from '@/components/ui/Skeleton';
import { toast } from '@/lib/toast';
import * as haptics from '@/lib/haptics';

Dimensions.get("window");

// Properties whose requisition list was synced this app session (web StockDashboard runs the
// requisition-items POST once per property). Module-level so remounting the screen doesn't re-POST.
const syncedRequisitionProperties = new Set<string>();

// ─── Types ────────────────────────────────────────────────────────────────────

interface StockItem {
  id: string;
  name: string;
  item_code: string;
  category: string;
  quantity: number;
  min_threshold: number;
  unit: string;
  per_unit_cost?: number | null;
  property_id: string;
  item_source?: string | null;
  created_at: string;
  barcode?: string | null;
  location?: string | null;
  qr_code_data?: string | null;
  barcode_format?: string | null;
}

interface StockMovement {
  id: string;
  item_id: string;
  action: "add" | "remove";
  quantity_change: number;
  quantity_before: number;
  quantity_after: number;
  notes: string | null;
  created_at: string;
  item_name?: string;
  item_code?: string;
  unit?: string;
  user_name?: string;
}

// ─── Design Tokens (Craxinno Glass) ───────────────────────────────────────────

// Built from the app theme (light + dark): no hard-coded white text / dark sheets.
function makeTokens(c: any, isDark: boolean) {
  const ink = isDark ? "255,255,255" : "15,23,42";
  return {
    isDark,
    surface: c.surface,
    glass: {
      border: `rgba(${ink},${isDark ? 0.18 : 0.12})`,
      bg: `rgba(${ink},${isDark ? 0.06 : 0.04})`,
      highlight: `rgba(${ink},${isDark ? 0.10 : 0.06})`,
      subtle: `rgba(${ink},${isDark ? 0.05 : 0.03})`,
      line: `rgba(${ink},0.08)`,
    },
    tint: {
      blue: { start: "rgba(59,130,246,0.18)", end: "rgba(59,130,246,0.04)" },
      green: { start: "rgba(16,185,129,0.18)", end: "rgba(16,185,129,0.04)" },
      amber: { start: "rgba(245,158,11,0.18)", end: "rgba(245,158,11,0.04)" },
      rose: { start: "rgba(239,68,68,0.18)", end: "rgba(239,68,68,0.04)" },
    },
    // Accent colours for icons / coloured text. Dark keeps the original pastels;
    // light uses deeper shades so text stays >= 4.5:1 on white.
    acc: isDark
      ? { green: "#34D399", greenSoft: "#6EE7B7", blue: "#60A5FA", blueSoft: "#93C5FD", amber: "#FBBF24", roseSoft: "#FCA5A5", rose: "#F87171" }
      : { green: "#047857", greenSoft: "#047857", blue: "#2563EB", blueSoft: "#1D4ED8", amber: "#B45309", roseSoft: "#DC2626", rose: "#DC2626" },
    text: {
      primary: c.textPrimary,
      secondary: c.textSecondary,
      tertiary: c.textTertiary,
    },
    radius: {
      card: 20,
      btn: 14,
      chip: 20,
      sheet: 24,
    },
    shadow: {
      card: {
        shadowColor: "#000",
        shadowOpacity: isDark ? 0.3 : 0.08,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 10 },
        elevation: isDark ? 10 : 3,
      },
    },
  };
}

function useStockStyles() {
  const { colors, isDark } = useTheme();
  return useMemo(() => {
    const TOKENS = makeTokens(colors, isDark);
    return { TOKENS, styles: createStyles(TOKENS) };
  }, [colors, isDark]);
}

// ─── Utility ───────────────────────────────────────────────────────────────────

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

function getStockStatus(item: StockItem): StatusType {
  if (item.quantity === 0) return "critical";
  if (item.quantity < (item.min_threshold || 10)) return "watch";
  return "optimal";
}

// ─── Main Screen ───────────────────────────────────────────────────────────────

export default function StockScreen() {
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { theme } = useTheme();
  const { user } = useAuth();
  const colors = Colors[theme];
  const { TOKENS, styles } = useStockStyles();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isCompact = windowWidth < 380;
  const { isOffline } = useNetworkStatus();

  // ── State ────────────────────────────────────────────────────────────────────

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [showCategoryFilter, setShowCategoryFilter] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBulkImportModal, setShowBulkImportModal] = useState(false);
  const [showMovementModal, setShowMovementModal] = useState(false);
  const [showDetailSheet, setShowDetailSheet] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [selectedItem, setSelectedItem] = useState<StockItem | null>(null);
  const [movementType, setMovementType] = useState<"add" | "remove">("add");
  // Inventory | Reports | Old Stock (web StockDashboard sub tabs).
  const [activeTab, setActiveTab] = useState<"inventory" | "reports" | "old">("inventory");
  const [showCurrentStock, setShowCurrentStock] = useState(false);
  const [showQRSheet, setShowQRSheet] = useState(false);
  const [showStockSettings, setShowStockSettings] = useState(false);
  const [editingItem, setEditingItem] = useState<StockItem | null>(null);
  // Multi-select + bulk delete (web StockItemList selectedItems / handleBulkDelete).
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [selecting, setSelecting] = useState(false);
  // Per-row "Download QR" in progress (web handleDownloadBarcode).
  const [qrBusyId, setQrBusyId] = useState<string | null>(null);
  const [reportRefreshKey, setReportRefreshKey] = useState(0);
  // Sub-unit entry (web StockMovementModal: ml for a litre item, grams for kg).
  const [moveUnit, setMoveUnit] = useState<"base" | "sub">("base");

  // Barcode state
  const [barcodeInfo, setBarcodeInfo] = useState<{
    barcode: string;
    barcode_format: string | null;
    qr_code_data: string | null;
    item_name: string;
    item_code: string;
  } | null>(null);
  const [isLoadingBarcode, setIsLoadingBarcode] = useState(false);

  // Convert QRCodeData object to string for barcode state
  const convertBarcodeData = (data: {
    barcode: string;
    barcode_format: string | null;
    qr_code_data: { id: string; item_code: string; name: string; category?: string } | null;
    item_name: string;
    item_code: string;
  } | null) => {
    if (!data) return null;
    return {
      ...data,
      qr_code_data: data.qr_code_data ? JSON.stringify(data.qr_code_data) : null,
    };
  };

  // Add form state
  const [formName, setFormName] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formCategory, setFormCategory] = useState("");
  const [formQuantity, setFormQuantity] = useState("");
  const [formMinThreshold, setFormMinThreshold] = useState("");
  const [formUnit, setFormUnit] = useState("");
  const [formPrice, setFormPrice] = useState("");
  // Web StockItemFormModal also has Location and Description.
  const [formLocation, setFormLocation] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // Movement form state
  const [moveQty, setMoveQty] = useState("");
  const [moveNotes, setMoveNotes] = useState("");
  const [isSubmittingMovement, setIsSubmittingMovement] = useState(false);

  // ── Fetch ───────────────────────────────────────────────────────────────────
  // Base query: the full (unfiltered) list + movements. Stats, categories and the requisition
  // flag come from here so they don't shrink when a search or category filter is applied.
  const fetchAll = useCallback(async () => {
    if (!propertyId) return { items: [] as StockItem[], movements: [] as StockMovement[], categories: [] as string[], itemSource: 'legacy' as const };
    try {
      const [itemsRes, movementsRes] = await Promise.all([
        stockService.getItems(propertyId),
        stockService.getMovements(propertyId),
      ]);
      let itemsData: StockItem[] = [];
      const itemSource: 'legacy' | 'catalog' = itemsRes.itemSource === 'catalog' ? 'catalog' : 'legacy';
      let categoriesData: string[] = [];
      let movementsData: StockMovement[] = [];
      if (itemsRes.success && itemsRes.data) {
        itemsData = itemsRes.data as StockItem[];
        categoriesData = [...new Set(itemsRes.data.map((i: any) => i.category).filter(Boolean))] as string[];
      } else {
        console.error("[Stock] getStockItems error:", itemsRes.error);
      }
      if (movementsRes.success && movementsRes.data) {
        movementsData = movementsRes.data as StockMovement[];
      } else {
        console.error("[Stock] getMovements error:", movementsRes.error);
      }
      return { items: itemsData, movements: movementsData, categories: categoriesData, itemSource };
    } catch (err) {
      console.error("Error fetching stock:", err);
      return { items: [] as StockItem[], movements: [] as StockMovement[], categories: [] as string[], itemSource: 'legacy' as const };
    }
  }, [propertyId]);

  const { data, isLoading, refetch: refetchBase } = useServerQuery<{
    items: StockItem[];
    movements: StockMovement[];
    categories: string[];
    itemSource: 'legacy' | 'catalog';
  }>(
    queryKeys.property.stock(propertyId),
    fetchAll,
    { staleTime: 1000 * 60 * 5 }
  );

  // Filtered query: server-side search/category, keyed by both (debounced search, so typing
  // doesn't fire a request per keystroke). Under the base key so stock invalidation covers it.
  const debouncedSearch = useDebouncedValue(searchQuery.trim(), 350);
  const serverFilterActive = activeTab === "inventory" && (!!debouncedSearch || !!selectedCategory);
  const {
    data: serverFilteredItems,
    isPlaceholderData: serverFilterIsPlaceholder,
    refetch: refetchFiltered,
  } = useServerQuery<StockItem[]>(
    [...queryKeys.property.stock(propertyId), "filtered", debouncedSearch, selectedCategory],
    async () => {
      const res = await stockService.getItems(propertyId as string, {
        search: debouncedSearch || undefined,
        category: selectedCategory || undefined,
      });
      if (!res.success) throw new Error(String(res.error || "Failed to load stock items"));
      return (res.data ?? []) as StockItem[];
    },
    {
      staleTime: 1000 * 60 * 5,
      enabled: !!propertyId && serverFilterActive,
      // Keep the previous result while the next filter loads instead of flashing empty
      placeholderData: (prev) => prev,
    }
  );

  const refetch = useCallback(async () => {
    await Promise.all([refetchBase(), serverFilterActive ? refetchFiltered() : Promise.resolve()]);
  }, [refetchBase, refetchFiltered, serverFilterActive]);

  // Pull-to-refresh spinner is driven by the gesture, not by isFetching:
  // bound to isFetching, every background revalidation looked like a full reload.
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(refetch);

  const items = data?.items ?? [];
  const movements = data?.movements ?? [];
  const categories: string[] = data?.categories ?? [];
  // Requisition-item lists are owned by procurement: no adding or bulk import (web StockItemList).
  const isRequisitionList = data?.itemSource === 'catalog';

  // Which list the property uses, whether it has an Old Stock list, and whether this
  // user may open Stock Settings (web usePropertyStockSource + StockSettingsPanel roles).
  const { data: stockSettings, refetch: refetchSettings } = useServerQuery(
    ["stock", propertyId as string, "settings"],
    async () => {
      const res = await stockService.getStockSettings(propertyId as string);
      return res.success && res.data
        ? res.data
        : {
            itemSource: "legacy" as const,
            oldItemCount: 0,
            organizationId: null,
            canManageSettings: false,
            propertyName: null,
            propertyCode: null,
          };
    },
    { staleTime: 1000 * 60 * 5 }
  );
  // Old Stock only for properties that really kept stock before switching (web showOldStock).
  const showOldStock = isRequisitionList && (stockSettings?.oldItemCount ?? 0) > 0;
  const canManageStockSettings = !!stockSettings?.canManageSettings && !!stockSettings?.organizationId;
  const propertyName = stockSettings?.propertyName || stockSettings?.propertyCode || undefined;

  // Old Stock tab: the frozen 'legacy' list, read-only (web StockItemList readOnly).
  const { data: oldItemsData, isLoading: isLoadingOld } = useServerQuery<StockItem[]>(
    ["stock", propertyId as string, "old", showOldStock && activeTab === "old" ? "on" : undefined],
    async () => {
      const res = await stockService.getItems(propertyId as string, { source: "legacy" });
      return (res.success ? res.data ?? [] : []) as StockItem[];
    },
    { staleTime: 1000 * 60 * 5 }
  );
  const oldItems = oldItemsData ?? [];

  useEffect(() => {
    if (activeTab === "old" && !showOldStock) setActiveTab("inventory");
  }, [activeTab, showOldStock]);

  // Items procurement added to this property's requisition list since the last visit
  // (web StockDashboard requisition-items POST, once per property while on that list).
  // Runs at most once per property per app session, not on every mount.
  useEffect(() => {
    if (!propertyId || !isRequisitionList || syncedRequisitionProperties.has(propertyId as string)) return;
    syncedRequisitionProperties.add(propertyId as string);
    stockService.syncRequisitionItems(propertyId as string).then((res) => {
      // Refetch even if the screen was left meanwhile: the sync won't run again this session,
      // so the cached list must pick up the added rows now.
      if (res.success && (res.data?.added ?? 0) > 0) refetch();
    }).catch(() => { /* the list still shows what is there */ });
  }, [propertyId, isRequisitionList]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Computed ────────────────────────────────────────────────────────────────
  // Inventory with a filter: show the server's result once it is for the current filter.
  // Until then (debounce / loading), filter the full list locally so the list stays visible.
  const serverResultIsCurrent =
    serverFilterActive && !!serverFilteredItems && !serverFilterIsPlaceholder && debouncedSearch === searchQuery.trim();
  const listItems = activeTab === "old"
    ? oldItems
    : serverResultIsCurrent
      ? serverFilteredItems
      : items.length > 0 || !serverFilteredItems ? items : serverFilteredItems;
  const filteredItems = useMemo(() => {
    let result = listItems;
    if (serverResultIsCurrent) return result;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          (i.item_code || "").toLowerCase().includes(q),
      );
    }
    if (selectedCategory) {
      result = result.filter((i) => i.category === selectedCategory);
    }
    return result;
  }, [listItems, searchQuery, selectedCategory, serverResultIsCurrent]);
  const oldCategories = useMemo(
    () => [...new Set(oldItems.map((i) => i.category).filter(Boolean))] as string[],
    [oldItems]
  );
  const tabCategories = activeTab === "old" ? oldCategories : categories;

  const stats = useMemo(() => {
    const total = items.length;
    // Web counts low stock as quantity < threshold, so empty items are included.
    const lowStock = items.filter(
      (i) => i.quantity < (i.min_threshold || 10),
    ).length;
    const outOfStock = items.filter((i) => i.quantity <= 0).length;
    // stock_items has no unit_price; the cost column is per_unit_cost (web form + reports).
    const totalValue = items.reduce(
      (sum, i) => sum + Number(i.quantity || 0) * Number(i.per_unit_cost || 0),
      0,
    );
    return { total, lowStock, outOfStock, totalValue };
  }, [items]);

  // ── Handlers ────────────────────────────────────────────────────────────────
  const handleBulkImportSuccess = (count: number) => {
    refetch();
    toast.success(`Imported ${count} item${count === 1 ? "" : "s"}`);
  };

  // Selecting / bulk delete only where single edit + delete are offered: the property's
  // own list on the Inventory tab (web canEditItems). The server re-checks canManageStock
  // and refuses requisition-list / frozen Old Stock rows, as for a single delete.
  const canSelectItems = !isRequisitionList && activeTab === "inventory";
  const selectionMode = canSelectItems && (selecting || selectedIds.size > 0);
  const exitSelection = useCallback(() => {
    setSelecting(false);
    setSelectedIds(new Set());
  }, []);
  useEffect(() => {
    if (!canSelectItems) exitSelection();
  }, [canSelectItems, exitSelection]);

  const toggleSelect = useCallback((item: StockItem) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  }, []);

  // Stable so the memoised StockItemCard rows don't re-render on every screen update.
  const handleItemPress = useCallback((item: StockItem) => {
    setSelectedItem(item);
    setShowDetailSheet(true);
  }, []);

  const qrBusyRef = React.useRef(false);
  const handleDownloadQr = useCallback(async (item: StockItem) => {
    if (qrBusyRef.current) return;
    qrBusyRef.current = true;
    setQrBusyId(item.id);
    try {
      const kind = await shareItemQr(
        { id: item.id, name: item.name, item_code: item.item_code, barcode: item.barcode, category: item.category },
        stockSettings?.propertyName || stockSettings?.propertyCode || undefined
      );
      if (kind === "html") {
        toast.info("Shared as HTML", "PDF export is not available in this build. Open the file in a browser to print it.");
      }
    } catch (err: any) {
      toast.fromError(err, "Couldn't create the QR code.");
    } finally {
      qrBusyRef.current = false;
      setQrBusyId(null);
    }
  }, [stockSettings?.propertyName, stockSettings?.propertyCode]);

  const updateStockItemQty = useCallback(
    (itemId: string, delta: number) => {
      const baseKey = queryKeys.property.stock(propertyId);
      queryClient.setQueryData(baseKey, (old: any) => {
        if (!old?.items) return old;
        return {
          ...old,
          items: old.items.map((it: StockItem) =>
            it.id === itemId
              ? { ...it, quantity: Math.max(0, Number(it.quantity || 0) + delta) }
              : it
          ),
        };
      });

      if (serverFilterActive) {
        const filterKey = [...queryKeys.property.stock(propertyId), "filtered", debouncedSearch, selectedCategory];
        queryClient.setQueryData(filterKey, (old: StockItem[] | undefined) => {
          if (!old) return old;
          return old.map((it: StockItem) =>
            it.id === itemId
              ? { ...it, quantity: Math.max(0, Number(it.quantity || 0) + delta) }
              : it
          );
        });
      }
    },
    [queryClient, propertyId, serverFilterActive, debouncedSearch, selectedCategory]
  );

  const handleQuickAdd = useCallback(
    async (item: StockItem) => {
      haptics.tap();
      const prevBase = queryClient.getQueryData(queryKeys.property.stock(propertyId));
      const newQty = (item.quantity || 0) + 1;
      updateStockItemQty(item.id, 1);
      toast.success(`${item.name}: +1 added`);

      try {
        const res = await stockService.recordMovement({
          propertyId: propertyId as string,
          itemId: item.id,
          action: "add",
          quantityChange: 1,
          quantityBefore: item.quantity,
          quantityAfter: newQty,
          notes: "Quick Add (+1)",
          userId: user?.id || undefined,
        });
        if (!res.success) throw new Error(String(res.error || "Failed to add stock"));
        refetch();
      } catch (err: any) {
        if (prevBase) queryClient.setQueryData(queryKeys.property.stock(propertyId), prevBase);
        toast.fromError(err, "Couldn't add stock");
      }
    },
    [propertyId, user?.id, queryClient, updateStockItemQty, refetch]
  );

  const handleQuickConsume = useCallback(
    async (item: StockItem) => {
      if (item.quantity <= 0) {
        haptics.notificationError();
        toast.warning(`${item.name} is already out of stock`);
        return;
      }
      haptics.tap();
      const prevBase = queryClient.getQueryData(queryKeys.property.stock(propertyId));
      const newQty = Math.max(0, (item.quantity || 0) - 1);
      updateStockItemQty(item.id, -1);
      toast.info(`${item.name}: -1 consumed`);

      try {
        const res = await stockService.recordMovement({
          propertyId: propertyId as string,
          itemId: item.id,
          action: "remove",
          quantityChange: -1,
          quantityBefore: item.quantity,
          quantityAfter: newQty,
          notes: "Quick Consume (-1)",
          userId: user?.id || undefined,
        });
        if (!res.success) throw new Error(String(res.error || "Failed to consume stock"));
        refetch();
      } catch (err: any) {
        if (prevBase) queryClient.setQueryData(queryKeys.property.stock(propertyId), prevBase);
        toast.fromError(err, "Couldn't record stock consumption");
      }
    },
    [propertyId, user?.id, queryClient, updateStockItemQty, refetch]
  );

  const renderStockItem = useCallback(
    ({ item }: { item: StockItem }) => {
      const isRequisition = isRequisitionList || activeTab === "old";

      const leftActions: SwipeAction[] = !isRequisition
        ? [
            {
              id: "quick-add",
              label: "+1 Add",
              icon: "add-circle",
              backgroundColor: "#10B981",
              onPress: () => handleQuickAdd(item),
            },
          ]
        : [];

      const rightActions: SwipeAction[] = !isRequisition
        ? [
            {
              id: "quick-consume",
              label: "Consume",
              icon: "remove-circle",
              backgroundColor: "#EF4444",
              onPress: () => handleQuickConsume(item),
            },
            {
              id: "move",
              label: "Move",
              icon: "swap-horizontal",
              backgroundColor: "#3B82F6",
              onPress: () => openMovementSheet(item, "remove"),
            },
          ]
        : [];

      return (
        <SwipeableCard
          leftActions={leftActions.length > 0 && !selectionMode ? leftActions : undefined}
          rightActions={rightActions.length > 0 && !selectionMode ? rightActions : undefined}
          containerStyle={{ marginHorizontal: 16, marginBottom: 10, borderRadius: 18 }}
        >
          <StockItemCard
            item={item}
            onPress={selectionMode ? toggleSelect : handleItemPress}
            onLongPress={canSelectItems ? toggleSelect : undefined}
            selectionMode={selectionMode}
            selected={selectedIds.has(item.id)}
            onDownloadQr={handleDownloadQr}
            qrBusy={qrBusyId === item.id}
            style={{ marginHorizontal: 0, marginBottom: 0 }}
          />
        </SwipeableCard>
      );
    },
    [
      selectionMode,
      toggleSelect,
      handleItemPress,
      canSelectItems,
      selectedIds,
      handleDownloadQr,
      qrBusyId,
      isRequisitionList,
      activeTab,
      handleQuickAdd,
      handleQuickConsume,
    ]
  );

  // Guards against a double tap landing before the disabled state renders.
  const savingRef = React.useRef(false);
  const movementRef = React.useRef(false);

  const handleAddItem = async () => {
    if (!formName.trim() || !formQuantity.trim() || !propertyId) {
      toast.warning("Please fill in required fields");
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    try {
      const res = await stockService.createItem({
        property_id: propertyId as string,
        name: formName.trim(),
        item_code: formCode.trim() || undefined,
        category: formCategory.trim() || undefined,
        quantity: parseFloat(formQuantity) || 0,
        // An explicit 0 is a real threshold; only an empty (or non-numeric) field gets the default 10
        min_threshold:
          formMinThreshold.trim() === "" || isNaN(parseFloat(formMinThreshold))
            ? 10
            : parseFloat(formMinThreshold),
        per_unit_cost: parseFloat(formPrice) || 0,
        unit: formUnit.trim() || undefined,
        location: formLocation.trim() || undefined,
        description: formDescription.trim() || undefined,
      });
      if (!res.success) throw new Error(String(res.error) || "Failed to add item");
      setShowAddModal(false);
      resetForm();
      await refetch();
      toast.success("Item added");
    } catch (err: any) {
      toast.fromError(err, "Couldn't add the item.");
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const handleRecordMovement = async () => {
    if (!selectedItem || !moveQty.trim() || !propertyId) {
      toast.warning("Please enter a quantity");
      return;
    }
    // Decimal quantities allowed, like web (parseFloat, step "any").
    const enteredQty = parseFloat(moveQty.replace(",", "."));
    // Sub-unit entry is converted to the item's own unit (web computeBaseQuantity).
    const qty = toBaseQuantity(enteredQty, selectedItem.unit, moveUnit);
    if (isNaN(qty) || qty <= 0) {
      toast.warning("Quantity must be a positive number");
      return;
    }
    if (movementType === "remove" && qty > selectedItem.quantity) {
      toast.warning("Cannot remove more than available quantity");
      return;
    }
    if (movementRef.current) return;
    movementRef.current = true;
    setIsSubmittingMovement(true);
    try {
      const qtyChange = movementType === "add" ? qty : -qty;
      const qtyAfter = selectedItem.quantity + qtyChange;

      const res = await stockService.recordMovement({
        propertyId: propertyId as string,
        itemId: selectedItem.id,
        action: movementType,
        quantityChange: qtyChange,
        quantityBefore: selectedItem.quantity,
        quantityAfter: qtyAfter,
        notes:
          moveNotes.trim() ||
          (moveUnit === "sub" && getUnitConversion(selectedItem.unit)
            ? `${enteredQty} ${entryUnitLabel(selectedItem.unit, "sub")}`
            : `Stock ${movementType === "add" ? "In" : "Out"}`),
        userId: user?.id || undefined,
      });

      if (!res.success) throw new Error(String(res.error) || "Failed to record movement");

      setSelectedItem((prev) =>
        prev ? { ...prev, quantity: qtyAfter } : null,
      );
      setShowMovementModal(false);
      setMoveQty("");
      setMoveNotes("");
      setMoveUnit("base");
      await refetch();
      setReportRefreshKey((k) => k + 1);
      toast.success("Stock movement recorded");
    } catch (err: any) {
      toast.fromError(err, "Couldn't record the movement.");
    } finally {
      movementRef.current = false;
      setIsSubmittingMovement(false);
    }
  };

  const resetForm = () => {
    setFormName("");
    setFormCode("");
    setFormCategory("");
    setFormQuantity("");
    setFormMinThreshold("");
    setFormUnit("");
    setFormPrice("");
    setFormLocation("");
    setFormDescription("");
  };

  const openMovementSheet = (item: StockItem, type: "add" | "remove") => {
    setSelectedItem(item);
    setMovementType(type);
    setMoveUnit("base");
    setMoveQty("");
    setShowDetailSheet(false);
    setShowMovementModal(true);
  };

  // Edit / delete only on the property's own list, never on a requisition list or
  // the frozen Old Stock list (web StockItemList canEditItems). The server also
  // checks canManageStock and the list lock.
  const canEditItems = !isRequisitionList && activeTab === "inventory";

  const handleEditItem = (item: StockItem) => {
    setShowDetailSheet(false);
    setEditingItem(item);
  };

  const handleDeleteItem = (item: StockItem) => {
    Alert.alert("Delete item", `Are you sure you want to delete "${item.name}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const res = await stockService.deleteItem(item.id, propertyId as string);
          if (!res.success) {
            toast.fromError(res.error, "Couldn't delete the item.");
            return;
          }
          setShowDetailSheet(false);
          setSelectedItem(null);
          await refetch();
          setReportRefreshKey((k) => k + 1);
          toast.success("Item deleted");
        },
      },
    ]);
  };

  const bulkDeleteRef = React.useRef(false);
  const handleBulkDelete = () => {
    const ids = filteredItems.filter((i) => selectedIds.has(i.id)).map((i) => i.id);
    if (ids.length === 0) return;
    Alert.alert(
      "Delete items",
      `Are you sure you want to delete ${ids.length} item(s)? Stock movement history will be preserved.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            if (bulkDeleteRef.current) return;
            bulkDeleteRef.current = true;
            setIsBulkDeleting(true);
            try {
              const deleted = await bulkDeleteStockItems(propertyId as string, ids);
              exitSelection();
              await refetch();
              setReportRefreshKey((k) => k + 1);
              toast.success(`${deleted} item(s) deleted`);
            } catch (err: any) {
              toast.fromError(err, "Couldn't delete the items.");
            } finally {
              bulkDeleteRef.current = false;
              setIsBulkDeleting(false);
            }
          },
        },
      ]
    );
  };

  const handleShowQR = async (item: StockItem) => {
    setShowDetailSheet(false);
    setShowQRModal(true);
    setIsLoadingBarcode(true);
    try {
      const res = await stockService.getBarcode(item.id);
      if (res.success && res.data) {
        setBarcodeInfo(convertBarcodeData(res.data as any));
      } else {
        setBarcodeInfo(null);
      }
    } catch (err) {
      console.error("Error fetching barcode:", err);
      setBarcodeInfo(null);
    } finally {
      setIsLoadingBarcode(false);
    }
  };

  const handleRegenerateBarcode = async () => {
    if (!selectedItem) return;
    setIsLoadingBarcode(true);
    try {
      const res = await stockService.regenerateBarcode(selectedItem.id);
      if (res.success && res.data) {
        setBarcodeInfo(convertBarcodeData(res.data as any));
        toast.success("Barcode regenerated");
        await refetch();
      } else {
        throw new Error(String(res.error) || "Failed to regenerate barcode");
      }
    } catch (err: any) {
      toast.fromError(err, "Couldn't regenerate the barcode.");
    } finally {
      setIsLoadingBarcode(false);
    }
  };

  // ─── Render ─────────────────────────────────────────────────────────────────
  const showSkeleton = isLoading && items.length === 0;
  // Header entering animations play only on the header's first mount; after that a section that
  // re-appears (e.g. search after leaving Reports) shows without replaying the fade.
  const headerEnteredRef = React.useRef(false);
  useEffect(() => {
    if (!showSkeleton) headerEnteredRef.current = true;
  });
  const enterOnce = (anim: any) => (headerEnteredRef.current ? undefined : anim);

  if (showSkeleton) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom },
        ]}
      >
        <View style={{ flex: 1, paddingHorizontal: 16 }}>
          <SkeletonLoader type="list" count={5} />
        </View>
      </View>
    );
  }

  // Passed to FlashList as an element, not a function: a function recreated every render is
  // treated as a new component type and remounted, which dropped focus from the search input
  // on each keystroke and replayed the entering animations.
  const listHeader = (
    <>
  {/* ── Header ── */}
        <Animated.View
          entering={enterOnce(FadeInUp.duration(400))}
          style={styles.headerWrap}
        >
          <View style={styles.headerTop}>
            <IconButton
              accessibilityLabel="Go back"
              onPress={() => router.back()}
              style={styles.headerBackBtn}
            >
              <ArrowLeft size={20} color={TOKENS.text.primary} />
            </IconButton>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.headerTitle} adjustsFontSizeToFit numberOfLines={1}>Stock Management</Text>
              <Text style={styles.headerSubtitle} adjustsFontSizeToFit numberOfLines={1}>Inventory Overview</Text>
            </View>
            <View style={{ flexDirection: "row", gap: isCompact ? 5 : 8 }}>
              <TouchableOpacity
                style={[
                  styles.headerIconBtn,
                  isCompact && { width: 34, height: 34, borderRadius: 17 },
                  { backgroundColor: "rgba(16,185,129,0.15)", borderColor: "rgba(16,185,129,0.25)" }
                ]}
                onPress={() => setShowScannerModal(true)}
                activeOpacity={0.7}
              >
                <Scan size={isCompact ? 16 : 18} color={TOKENS.acc.green} />
              </TouchableOpacity>
              {canManageStockSettings && (
              <TouchableOpacity
                style={[styles.headerIconBtn, isCompact && { width: 34, height: 34, borderRadius: 17 }]}
                onPress={() => setShowStockSettings(true)}
                activeOpacity={0.7}
                accessibilityLabel="Stock settings"
              >
                <Settings size={isCompact ? 16 : 18} color={TOKENS.text.secondary} />
              </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[styles.headerIconBtn, isCompact && { width: 34, height: 34, borderRadius: 17 }]}
                onPress={() => setShowHistoryModal(true)}
                activeOpacity={0.7}
              >
                <History size={isCompact ? 16 : 18} color={TOKENS.text.secondary} />
              </TouchableOpacity>
              {!isRequisitionList && (
              <TouchableOpacity
                style={[styles.headerIconBtn, isCompact && { width: 34, height: 34, borderRadius: 17 }]}
                onPress={() => setShowBulkImportModal(true)}
                activeOpacity={0.7}
              >
                <Upload size={isCompact ? 16 : 18} color={TOKENS.text.secondary} />
              </TouchableOpacity>
              )}
              {!isRequisitionList && (
              <TouchableOpacity
                style={[
                  styles.headerIconBtn,
                  isCompact && { width: 34, height: 34, borderRadius: 17 },
                  {
                    backgroundColor: "#3B82F6",
                    borderColor: "#3B82F6",
                  },
                ]}
                onPress={() => setShowAddModal(true)}
                activeOpacity={0.7}
              >
                <Plus size={isCompact ? 18 : 20} color="#FFFFFF" />
              </TouchableOpacity>
              )}
            </View>
          </View>
        </Animated.View>
  
        {/* ── KPI Tinted Glass Cards ── */}
        <Animated.View
          entering={enterOnce(FadeInUp.delay(100).duration(500))}
          style={styles.kpiWrap}
        >
          <View style={styles.kpiRow}>
            <TintedGlassCard
              label="Total Items"
              value={stats.total}
              subtitle="All Items"
              icon={<Package size={16} color={TOKENS.acc.blue} />}
              tint="blue"
              delay={0}
            />
            <TintedGlassCard
              label="Low Stock"
              value={stats.lowStock}
              subtitle="Need Attention"
              icon={<AlertTriangle size={16} color={TOKENS.acc.amber} />}
              tint="amber"
              delay={80}
            />
          </View>
          <View style={styles.kpiRow}>
            <TintedGlassCard
              label="Out Of Stock"
              value={stats.outOfStock}
              subtitle="Not Available"
              icon={<TrendingDown size={16} color={TOKENS.acc.roseSoft} />}
              tint="rose"
              delay={160}
            />
            <TintedGlassCard
              label="Total Value"
              value={formatCurrency(stats.totalValue).replace("₹", "₹")}
              subtitle="Inventory Value"
              icon={<Package size={16} color={TOKENS.acc.greenSoft} />}
              tint="green"
              isCurrency
              delay={240}
            />
          </View>
        </Animated.View>
  
        {/* ── Sub tabs (web StockDashboard: Inventory / Reports / Old Stock) ── */}
        <View style={styles.tabBar}>
          {([
            { id: "inventory", label: "Inventory" },
            { id: "reports", label: "Reports" },
            ...(showOldStock ? [{ id: "old", label: "Old Stock" }] : []),
          ] as { id: "inventory" | "reports" | "old"; label: string }[]).map((t) => (
            <TouchableOpacity
              key={t.id}
              style={[styles.tabBtn, activeTab === t.id && styles.tabBtnActive]}
              onPress={() => {
                if (activeTab !== t.id) haptics.select();
                setActiveTab(t.id);
                setSelectedCategory("");
              }}
            >
              <Text style={[styles.tabText, activeTab === t.id && styles.tabTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {activeTab === "inventory" && items.length > 0 && !selectionMode && (
          <View style={styles.toolbar}>
            <TouchableOpacity style={styles.toolBtn} onPress={() => setShowQRSheet(true)} activeOpacity={0.75}>
              <QrCode size={15} color={TOKENS.acc.blueSoft} />
              <Text style={styles.toolBtnText}>QR PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.toolBtn} onPress={() => setShowCurrentStock(true)} activeOpacity={0.75}>
              <ClipboardList size={15} color={TOKENS.acc.blueSoft} />
              <Text style={styles.toolBtnText}>Update Stock</Text>
            </TouchableOpacity>
            {canSelectItems && (
              <TouchableOpacity
                style={[styles.toolBtn, { flex: 0, paddingHorizontal: 14 }]}
                onPress={() => setSelecting(true)}
                activeOpacity={0.75}
                accessibilityLabel="Select items"
              >
                <CheckSquare size={15} color={TOKENS.acc.blueSoft} />
                <Text style={styles.toolBtnText}>Select</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
        {selectionMode && (
          <View style={styles.toolbar}>
            <TouchableOpacity
              style={[styles.toolBtn, { flex: 0, paddingHorizontal: 12 }]}
              onPress={() =>
                setSelectedIds(
                  filteredItems.length > 0 && filteredItems.every((i) => selectedIds.has(i.id))
                    ? new Set()
                    : new Set(filteredItems.map((i) => i.id))
                )
              }
              activeOpacity={0.75}
            >
              <CheckSquare size={15} color={TOKENS.acc.blueSoft} />
              <Text style={styles.toolBtnText}>
                {filteredItems.length > 0 && filteredItems.every((i) => selectedIds.has(i.id)) ? "None" : "All"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toolBtn, { flex: 0, paddingHorizontal: 12 }]}
              onPress={exitSelection}
              activeOpacity={0.75}
            >
              <X size={15} color={TOKENS.acc.blueSoft} />
              <Text style={styles.toolBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.toolBtn,
                { backgroundColor: "rgba(239,68,68,0.15)", borderColor: "rgba(239,68,68,0.35)" },
                isBulkDeleting && { opacity: 0.6 },
              ]}
              onPress={handleBulkDelete}
              disabled={isBulkDeleting || selectedIds.size === 0}
              activeOpacity={0.75}
            >
              {isBulkDeleting ? <ActivityIndicator size="small" color={TOKENS.acc.rose} /> : <Trash2 size={15} color={TOKENS.acc.rose} />}
              <Text style={[styles.toolBtnText, { color: TOKENS.acc.rose }]}>Delete {selectedIds.size}</Text>
            </TouchableOpacity>
          </View>
        )}
        {activeTab === "inventory" && isRequisitionList && (
          <View style={[styles.infoBanner, { backgroundColor: "rgba(59,130,246,0.10)", borderColor: "rgba(59,130,246,0.25)" }]}>
            <Text style={styles.infoBannerText}>
              These are the items on your monthly requisition list. Delivery challans add to them automatically. Use Update Stock to enter what is in the store now.
            </Text>
          </View>
        )}
        {activeTab === "old" && (
          <View style={[styles.infoBanner, { backgroundColor: "rgba(245,158,11,0.10)", borderColor: "rgba(245,158,11,0.25)" }]}>
            <Archive size={14} color={TOKENS.acc.amber} />
            <Text style={styles.infoBannerText}>
              Your stock list before the switch to requisition items. Kept for reference with its full history. Nothing here can be changed.
            </Text>
          </View>
        )}

        {/* ── Search + Filter ── */}
        {activeTab !== "reports" && (
        <Animated.View
          entering={enterOnce(FadeInUp.delay(300).duration(500))}
          style={styles.searchWrap}
        >
          <View style={styles.searchRow}>
            <View style={styles.searchInputWrap}>
              <Search size={16} color={TOKENS.text.tertiary} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search stock..."
                placeholderTextColor={TOKENS.text.tertiary}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery.length > 0 && (
                <IconButton
                  accessibilityLabel="Clear search"
                  onPress={() => setSearchQuery("")}
                  haptic={false}
                  style={styles.inlineIconBtn}
                >
                  <X size={14} color={TOKENS.text.tertiary} />
                </IconButton>
              )}
            </View>
            <TouchableOpacity
              style={[
                styles.filterBtn,
                selectedCategory ? { borderColor: "rgba(59,130,246,0.40)" } : {},
              ]}
              onPress={() => setShowCategoryFilter(!showCategoryFilter)}
            >
              <Filter
                size={16}
                color={selectedCategory ? TOKENS.acc.blue : TOKENS.text.secondary}
              />
            </TouchableOpacity>
          </View>
  
          {showCategoryFilter && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipScroll}
            >
              <TouchableOpacity
                style={[
                  styles.categoryChip,
                  selectedCategory === "" && styles.categoryChipActive,
                ]}
                onPress={() => {
                  setSelectedCategory("");
                  setShowCategoryFilter(false);
                }}
              >
                <Text
                  style={[
                    styles.categoryChipText,
                    selectedCategory === "" && styles.categoryChipTextActive,
                  ]}
                >
                  All
                </Text>
              </TouchableOpacity>
              {tabCategories.map((cat) => (
                <TouchableOpacity
                  key={cat}
                  style={[
                    styles.categoryChip,
                    selectedCategory === cat && styles.categoryChipActive,
                  ]}
                  onPress={() => {
                    setSelectedCategory(cat);
                    setShowCategoryFilter(false);
                  }}
                >
                  <Text
                    style={[
                      styles.categoryChipText,
                      selectedCategory === cat && styles.categoryChipTextActive,
                    ]}
                  >
                    {cat}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
  
          {selectedCategory ? (
            <View style={styles.activeFilter}>
              <Text style={styles.activeFilterText}>{selectedCategory}</Text>
              <IconButton
                accessibilityLabel="Clear category filter"
                onPress={() => setSelectedCategory("")}
                style={styles.inlineIconBtn}
              >
                <X size={12} color={TOKENS.text.tertiary} />
              </IconButton>
            </View>
          ) : null}
        </Animated.View>
        )}
        {isOffline && <CachedDataBadge style={{ marginHorizontal: 16, marginBottom: 8 }} />}
            </>
  );

  return (
    <View style={styles.container}>
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={[
        styles.container,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top,
          paddingBottom: Math.max(insets.bottom, 12) + 90,
        },
      ]}
    >
      <Stack.Screen options={{ headerShown: false }} />

{/* ── Item List ── */}
      <FlashList
        ListHeaderComponent={listHeader}
        data={activeTab === "reports" ? [] : filteredItems}
        extraData={`${activeTab}|${selectionMode}|${selectedIds.size}|${qrBusyId}`}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            tintColor={colors.primary || "#3B82F6"}
            colors={[colors.primary || "#3B82F6"]}
            progressBackgroundColor={theme === 'dark' ? '#1E2633' : '#FFFFFF'}
          />
        }
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        estimatedItemSize={120}
        ListEmptyComponent={
          activeTab === "reports" ? null : activeTab === "old" && isLoadingOld ? (
            <View style={{ paddingTop: 8 }}>
              <SkeletonLoader type="list" count={4} />
            </View>
          ) : (searchQuery.trim().length > 0 || selectedCategory) ? (
            <NoSearchResults
              query={searchQuery || selectedCategory}
              onClear={() => {
                setSearchQuery("");
                setSelectedCategory("");
              }}
              style={{ marginTop: 24, marginHorizontal: 16 }}
            />
          ) : (
            <EmptyState
              icon="cube-outline"
              title={activeTab === "old" ? "No Archived Stock" : "Your inventory is waiting to be added"}
              message={
                activeTab === "old"
                  ? "Items removed or consumed will appear in the archive log."
                  : isRequisitionList
                  ? "No requisitions have been requested for this property."
                  : "Add consumables, spare parts, and tools to track stock levels accurately."
              }
              actionLabel={!isRequisitionList && activeTab !== "old" ? "Add Stock Item" : undefined}
              onAction={!isRequisitionList && activeTab !== "old" ? () => setShowAddModal(true) : undefined}
              style={{ marginTop: 24, marginHorizontal: 16 }}
            />
          )
        }
        ListFooterComponent={
          activeTab === "reports" ? (
            <View style={{ paddingTop: 4 }}>
              <StockReportView propertyId={propertyId as string} refreshKey={reportRefreshKey} />
            </View>
          ) : activeTab === "old" ? (
            <View style={{ paddingTop: 16 }}>
              <StockReportView propertyId={propertyId as string} itemSource="legacy" title="Old Stock Analytics" />
            </View>
          ) : null
        }
        renderItem={renderStockItem}
      />
    </KeyboardAvoidingView>

      {/* ── Add Item Sheet ── */}
      <AppSheet
        visible={showAddModal}
        onClose={() => {
          setShowAddModal(false);
          resetForm();
        }}
        title="Add Stock Item"
        footer={
          <TouchableOpacity
            style={[styles.submitBtn, isSaving && { opacity: 0.6 }]}
            onPress={handleAddItem}
            disabled={isSaving}
          >
            {isSaving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.submitBtnText}>Save Stock Item</Text>
            )}
          </TouchableOpacity>
        }
      >
        <Text style={styles.inputLabel}>Item name *</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Hydraulic Fluid"
          placeholderTextColor={TOKENS.text.tertiary}
          value={formName}
          onChangeText={setFormName}
        />
        <Text style={styles.inputLabel}>SKU / Item code</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. SKU-001"
          placeholderTextColor={TOKENS.text.tertiary}
          value={formCode}
          onChangeText={setFormCode}
        />
        <Text style={styles.inputLabel}>Category</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Lubricants"
          placeholderTextColor={TOKENS.text.tertiary}
          value={formCategory}
          onChangeText={setFormCategory}
        />
        <View style={styles.rowInputs}>
          <View style={styles.halfInput}>
            <Text style={styles.inputLabel}>Initial qty *</Text>
            <TextInput
              style={styles.input}
              placeholder="0"
              placeholderTextColor={TOKENS.text.tertiary}
              keyboardType="decimal-pad"
              value={formQuantity}
              onChangeText={setFormQuantity}
            />
          </View>
          <View style={styles.halfInput}>
            <Text style={styles.inputLabel}>Min threshold</Text>
            <TextInput
              style={styles.input}
              placeholder="10"
              placeholderTextColor={TOKENS.text.tertiary}
              keyboardType="numeric"
              value={formMinThreshold}
              onChangeText={setFormMinThreshold}
            />
          </View>
        </View>
        <View style={styles.rowInputs}>
          <View style={styles.halfInput}>
            <Text style={styles.inputLabel}>Unit</Text>
            <TextInput
              style={styles.input}
              placeholder="litres, kg, pcs"
              placeholderTextColor={TOKENS.text.tertiary}
              value={formUnit}
              onChangeText={setFormUnit}
            />
          </View>
          <View style={styles.halfInput}>
            <Text style={styles.inputLabel}>Unit price (₹)</Text>
            <TextInput
              style={styles.input}
              placeholder="0.00"
              placeholderTextColor={TOKENS.text.tertiary}
              keyboardType="decimal-pad"
              value={formPrice}
              onChangeText={setFormPrice}
            />
          </View>
        </View>
        <Text style={styles.inputLabel}>Location</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Basement store, Rack A"
          placeholderTextColor={TOKENS.text.tertiary}
          value={formLocation}
          onChangeText={setFormLocation}
        />
        <Text style={styles.inputLabel}>Description</Text>
        <TextInput
          style={[styles.input, { minHeight: 70, textAlignVertical: "top" }]}
          placeholder="Optional notes about this item"
          placeholderTextColor={TOKENS.text.tertiary}
          multiline
          value={formDescription}
          onChangeText={setFormDescription}
        />
      </AppSheet>

      {/* ── Item Detail Sheet ── */}
      <AppSheet
        visible={showDetailSheet && !!selectedItem}
        onClose={() => setShowDetailSheet(false)}
        title={selectedItem?.name}
        subtitle={selectedItem ? `${selectedItem.item_code || "No SKU"} · ${selectedItem.category || "Uncategorized"}` : undefined}
      >
        {selectedItem && (
          <>
            <View style={styles.detailStatsRow}>
              <View style={styles.detailStatCard}>
                <Text style={styles.detailStatValue}>
                  {selectedItem.quantity}
                </Text>
                <Text style={styles.detailStatLabel}>Current qty</Text>
              </View>
              <View style={styles.detailStatCard}>
                <Text style={styles.detailStatValue}>
                  {selectedItem.min_threshold || 10}
                </Text>
                <Text style={styles.detailStatLabel}>Min threshold</Text>
              </View>
              <View style={styles.detailStatCard}>
                <Text style={styles.detailStatValue}>
                  {selectedItem.unit || "-"}
                </Text>
                <Text style={styles.detailStatLabel}>Unit</Text>
              </View>
              <View style={styles.detailStatCard}>
                <Text style={styles.detailStatValue}>
                  {formatCurrency(Number(selectedItem.per_unit_cost || 0))}
                </Text>
                <Text style={styles.detailStatLabel}>Unit price</Text>
              </View>
            </View>
            <View
              style={[
                styles.valueBanner,
                { backgroundColor: "rgba(59,130,246,0.12)" },
              ]}
            >
              <Text
                style={[
                  styles.valueBannerLabel,
                  { color: TOKENS.text.secondary },
                ]}
              >
                Total value
              </Text>
              <Text style={[styles.valueBannerValue, { color: TOKENS.acc.blue }]}>
                {formatCurrency(
                  Number(selectedItem.quantity || 0) * Number(selectedItem.per_unit_cost || 0),
                )}
              </Text>
            </View>
            {activeTab !== "old" && (
            <View style={styles.actionBtns}>
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  { backgroundColor: "rgba(16,185,129,0.15)" },
                ]}
                onPress={() => openMovementSheet(selectedItem, "add")}
              >
                <ArrowUpCircle size={20} color={TOKENS.acc.green} />
                <Text style={[styles.actionBtnText, { color: TOKENS.acc.green }]}>
                  Add stock
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  { backgroundColor: "rgba(239,68,68,0.15)" },
                ]}
                onPress={() => openMovementSheet(selectedItem, "remove")}
              >
                <ArrowDownCircle size={20} color={TOKENS.acc.roseSoft} />
                <Text style={[styles.actionBtnText, { color: TOKENS.acc.roseSoft }]}>
                  Remove stock
                </Text>
              </TouchableOpacity>
            </View>
            )}
            {canEditItems && (
            <View style={styles.actionBtns}>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: "rgba(59,130,246,0.15)" }]}
                onPress={() => handleEditItem(selectedItem)}
              >
                <Pencil size={18} color={TOKENS.acc.blue} />
                <Text style={[styles.actionBtnText, { color: TOKENS.acc.blue }]}>Edit</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: "rgba(239,68,68,0.10)" }]}
                onPress={() => handleDeleteItem(selectedItem)}
              >
                <Trash2 size={18} color={TOKENS.acc.rose} />
                <Text style={[styles.actionBtnText, { color: TOKENS.acc.rose }]}>Delete</Text>
              </TouchableOpacity>
            </View>
            )}
            <TouchableOpacity
              style={[
                styles.qrBtn,
                { borderColor: TOKENS.glass.line },
              ]}
              onPress={() => handleShowQR(selectedItem)}
            >
              <QrCode size={18} color={TOKENS.text.secondary} />
              <Text
                style={[styles.qrBtnText, { color: TOKENS.text.secondary }]}
              >
                Show barcode / QR
              </Text>
            </TouchableOpacity>
          </>
        )}
      </AppSheet>

      {/* ── Stock Movement Sheet ── */}
      <AppSheet
        visible={showMovementModal && !!selectedItem}
        onClose={() => {
          setShowMovementModal(false);
          setMoveQty("");
          setMoveNotes("");
          setMoveUnit("base");
        }}
        title={movementType === "add" ? "Add stock" : "Remove stock"}
        footer={
          <TouchableOpacity
            style={[
              styles.submitBtn,
              {
                backgroundColor:
                  movementType === "add" ? "#10B981" : "#EF4444",
              },
              isSubmittingMovement && { opacity: 0.6 },
            ]}
            onPress={handleRecordMovement}
            disabled={isSubmittingMovement}
          >
            {isSubmittingMovement ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.submitBtnText}>
                {movementType === "add" ? "Add stock" : "Remove stock"}
              </Text>
            )}
          </TouchableOpacity>
        }
      >
        {selectedItem && (
          <>
            <View
              style={[
                styles.moveItemBanner,
                {
                  backgroundColor: TOKENS.glass.subtle,
                  borderColor: TOKENS.glass.line,
                },
              ]}
            >
              <Text style={styles.moveItemName}>{selectedItem.name}</Text>
              <Text
                style={[
                  styles.moveItemQty,
                  { color: TOKENS.text.secondary },
                ]}
              >
                Current: {selectedItem.quantity}{" "}
                {selectedItem.unit || "units"}
              </Text>
            </View>
            <View style={styles.movementToggle}>
              <TouchableOpacity
                style={[
                  styles.toggleBtn,
                  movementType === "add"
                    ? {
                        backgroundColor: "rgba(16,185,129,0.18)",
                        borderColor: "rgba(16,185,129,0.30)",
                      }
                    : {
                        backgroundColor: TOKENS.glass.subtle,
                        borderColor: TOKENS.glass.line,
                      },
                ]}
                onPress={() => {
                  haptics.select();
                  setMovementType("add");
                }}
              >
                <ArrowUpCircle
                  size={16}
                  color={
                    movementType === "add"
                      ? TOKENS.acc.green
                      : TOKENS.text.tertiary
                  }
                />
                <Text
                  style={[
                    styles.toggleBtnText,
                    {
                      color:
                        movementType === "add"
                          ? TOKENS.acc.green
                          : TOKENS.text.tertiary,
                    },
                  ]}
                >
                  Add
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.toggleBtn,
                  movementType === "remove"
                    ? {
                        backgroundColor: "rgba(239,68,68,0.18)",
                        borderColor: "rgba(239,68,68,0.30)",
                      }
                    : {
                        backgroundColor: TOKENS.glass.subtle,
                        borderColor: TOKENS.glass.line,
                      },
                ]}
                onPress={() => {
                  haptics.select();
                  setMovementType("remove");
                }}
              >
                <ArrowDownCircle
                  size={16}
                  color={
                    movementType === "remove"
                      ? TOKENS.acc.roseSoft
                      : TOKENS.text.tertiary
                  }
                />
                <Text
                  style={[
                    styles.toggleBtnText,
                    {
                      color:
                        movementType === "remove"
                          ? TOKENS.acc.roseSoft
                          : TOKENS.text.tertiary,
                    },
                  ]}
                >
                  Remove
                </Text>
              </TouchableOpacity>
            </View>
            {(() => {
              const conversion = getUnitConversion(selectedItem.unit);
              if (!conversion) return null;
              return (
                <>
                  <Text style={styles.inputLabel}>Unit</Text>
                  <View style={styles.movementToggle}>
                    {(["base", "sub"] as const).map((u) => (
                      <TouchableOpacity
                        key={u}
                        style={[
                          styles.toggleBtn,
                          moveUnit === u
                            ? { backgroundColor: "rgba(59,130,246,0.18)", borderColor: "rgba(59,130,246,0.35)" }
                            : { backgroundColor: TOKENS.glass.subtle, borderColor: TOKENS.glass.line },
                        ]}
                        onPress={() => {
                          haptics.select();
                          setMoveUnit(u);
                          setMoveQty("");
                        }}
                      >
                        <Text style={[styles.toggleBtnText, { color: moveUnit === u ? TOKENS.acc.blueSoft : TOKENS.text.tertiary }]}>
                          {u === "base" ? conversion.label : conversion.subLabel}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              );
            })()}
            <Text style={styles.inputLabel}>Quantity ({entryUnitLabel(selectedItem.unit, moveUnit)}) *</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter quantity"
              placeholderTextColor={TOKENS.text.tertiary}
              keyboardType="decimal-pad"
              value={moveQty}
              onChangeText={setMoveQty}
            />
            {movementType === "remove" && selectedItem && (
              <Text
                style={[
                  styles.helperText,
                  { color: TOKENS.text.tertiary },
                ]}
              >
                Available: {selectedItem.quantity}{" "}
                {selectedItem.unit || "units"}
              </Text>
            )}
            {(() => {
              // Result preview in the item's own unit (web StockMovementModal).
              const entered = parseFloat(moveQty.replace(",", "."));
              if (!moveQty.trim() || isNaN(entered) || entered <= 0) return null;
              const base = toBaseQuantity(entered, selectedItem.unit, moveUnit);
              const result = movementType === "add" ? selectedItem.quantity + base : Math.max(0, selectedItem.quantity - base);
              const tooMuch = movementType === "remove" && base > selectedItem.quantity;
              const baseUnit = cleanUnitLabel(selectedItem.unit);
              const sign = movementType === "add" ? "+" : "−";
              const subNote = moveUnit === "sub" ? ` (${formatQty(entered)} ${entryUnitLabel(selectedItem.unit, "sub")})` : "";
              return (
                <Text style={[styles.helperText, { color: tooMuch ? TOKENS.acc.roseSoft : TOKENS.text.secondary }]}>
                  {tooMuch
                    ? `Cannot take more than current stock (${selectedItem.quantity} ${baseUnit})`
                    : `Result: ${selectedItem.quantity} ${sign} ${formatQty(base)} = ${formatQty(result)} ${baseUnit}${subNote}`}
                </Text>
              );
            })()}
            <Text style={styles.inputLabel}>Notes / reason</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Optional notes..."
              placeholderTextColor={TOKENS.text.tertiary}
              multiline
              numberOfLines={3}
              value={moveNotes}
              onChangeText={setMoveNotes}
            />
          </>
        )}
      </AppSheet>

      {/* ── QR Sheet ── */}
      <AppSheet
        visible={showQRModal}
        onClose={() => setShowQRModal(false)}
        title="Item QR / Barcode"
      >
        {isLoadingBarcode ? (
          <View style={styles.qrContent}>
            <Skeleton width={160} height={160} borderRadius={20} />
            <Skeleton width={140} height={16} style={{ marginTop: 16 }} />
            <Skeleton width={100} height={12} style={{ marginTop: 8 }} />
          </View>
        ) : barcodeInfo ? (
          <View style={styles.qrContent}>
            <View style={styles.qrPlaceholder}>
              <QrCode size={64} color={TOKENS.text.tertiary} />
              <Text style={[styles.qrItemCode, { color: TOKENS.text.tertiary }]}>
                {barcodeInfo.barcode || selectedItem?.item_code || selectedItem?.id}
              </Text>
            </View>
            <Text style={[styles.qrName, { color: TOKENS.text.primary }]}>
              {barcodeInfo.item_name || selectedItem?.name}
            </Text>
            <Text style={[styles.qrCategory, { color: TOKENS.text.secondary }]}>
              {selectedItem?.category || "Uncategorized"}
            </Text>
            {barcodeInfo.qr_code_data && (
              <Text
                style={[
                  styles.qrCategory,
                  {
                    color: TOKENS.text.tertiary,
                    fontSize: 10,
                    marginTop: 8,
                  },
                ]}
                numberOfLines={2}
              >
                {barcodeInfo.qr_code_data}
              </Text>
            )}
            <View style={styles.qrActions}>
              {activeTab !== "old" && (
              <TouchableOpacity
                style={[styles.qrActionBtn, { backgroundColor: "rgba(59,130,246,0.15)" }]}
                onPress={handleRegenerateBarcode}
                disabled={isLoadingBarcode}
              >
                <RefreshCw size={14} color={TOKENS.acc.blue} />
                <Text style={[styles.qrActionText, { color: TOKENS.acc.blue }]}>
                  Regenerate
                </Text>
              </TouchableOpacity>
              )}
            </View>
          </View>
        ) : (
          <View style={styles.qrContent}>
            <Text style={[styles.qrCategory, { color: TOKENS.text.secondary }]}>
              No barcode info available
            </Text>
            {selectedItem && activeTab !== "old" && (
              <TouchableOpacity
                style={[styles.qrActionBtn, { backgroundColor: "rgba(59,130,246,0.15)", marginTop: 16 }]}
                onPress={handleRegenerateBarcode}
                disabled={isLoadingBarcode}
              >
                <RefreshCw size={14} color={TOKENS.acc.blue} />
                <Text style={[styles.qrActionText, { color: TOKENS.acc.blue }]}>
                  Generate Barcode
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </AppSheet>
      <CurrentStockModal
        visible={showCurrentStock}
        propertyId={propertyId as string}
        items={items}
        onClose={() => setShowCurrentStock(false)}
        onSaved={async (updated) => {
          setShowCurrentStock(false);
          await refetch();
          setReportRefreshKey((k) => k + 1);
          toast.success(`Stock updated for ${updated} item${updated === 1 ? "" : "s"}`);
        }}
      />

      <StockQRSheetModal
        visible={showQRSheet}
        items={items}
        propertyName={propertyName}
        onClose={() => setShowQRSheet(false)}
      />

      <StockItemEditModal
        visible={!!editingItem}
        propertyId={propertyId as string}
        item={editingItem as any}
        onClose={() => setEditingItem(null)}
        onSaved={async () => {
          setEditingItem(null);
          await refetch();
          toast.success("Item updated");
        }}
      />

      <StockSettingsModal
        visible={showStockSettings}
        organizationId={stockSettings?.organizationId ?? null}
        onClose={() => setShowStockSettings(false)}
        onChanged={(changedPropertyId) => {
          if (changedPropertyId === propertyId) {
            setActiveTab("inventory");
            refetch();
            refetchSettings();
          }
        }}
      />

{/* ─── Bulk Import Modal ───────────────────────────────────────────────────────── */}
      <BulkImportModal
        visible={showBulkImportModal}
        onClose={() => setShowBulkImportModal(false)}
        onSuccess={handleBulkImportSuccess}
        propertyId={propertyId as string}
      />

      <StockHistoryModal
        visible={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
        movements={movements}
      />

      {/* ─── Stock Scanner Modal ───────────────────────────────────────────────── */}
      <StockScannerModal
        isOpen={showScannerModal}
        onClose={() => {
          setShowScannerModal(false);
          refetch();
        }}
        propertyId={propertyId as string}
        userId={user?.id}
      />
    </View>
  );
}

// ─── Stock Item Card (memoized for FlashList) ─────────────────────────────────

interface StockItemCardProps {
  item: StockItem;
  onPress: (item: StockItem) => void;
  /** Long-press starts multi-select (only where items can be deleted). */
  onLongPress?: (item: StockItem) => void;
  selectionMode?: boolean;
  selected?: boolean;
  /** Per-row "Download QR" (web: shown when the item has a barcode). */
  onDownloadQr?: (item: StockItem) => void;
  qrBusy?: boolean;
  style?: any;
}

const StockItemCard = React.memo(function StockItemCard({
  item,
  onPress,
  onLongPress,
  selectionMode,
  selected,
  onDownloadQr,
  qrBusy,
  style,
}: StockItemCardProps) {
  const { TOKENS, styles } = useStockStyles();
  const status = getStockStatus(item);
  const palette = STATUS_COLORS[status];

  return (
    <TouchableOpacity
      style={[
        styles.itemCard,
        { borderLeftColor: palette.bg },
        selected && { borderColor: "#3B82F6", borderWidth: 2 },
        style,
      ]}
      onPress={() => onPress(item)}
      onLongPress={onLongPress ? () => onLongPress(item) : undefined}
      activeOpacity={0.85}
      accessibilityState={selectionMode ? { selected: !!selected } : undefined}
    >
      <View style={styles.itemRow}>
        {selectionMode ? (
          selected ? <CheckSquare size={20} color="#3B82F6" /> : <Square size={20} color={TOKENS.text.tertiary} />
        ) : null}
        <View
          style={[styles.itemIconWrap, { backgroundColor: palette.surface }]}
        >
          <Package size={20} color={palette.bg} />
        </View>
        <View style={styles.itemContent}>
          <Text style={styles.itemName} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.itemMeta}>
            {item.item_code || "No SKU"} · {item.category || "Uncategorized"}
          </Text>
        </View>
        <View style={styles.itemRight}>
          <Text style={[styles.qtyValue, { color: palette.text }]}>
            {item.quantity}
          </Text>
          <Text style={styles.itemUnit}>{item.unit || "units"}</Text>
        </View>
        {!selectionMode && onDownloadQr && item.barcode ? (
          <IconButton
            accessibilityLabel={`Download QR for ${item.name}`}
            onPress={() => onDownloadQr(item)}
            disabled={qrBusy}
            size={16}
            style={{ minWidth: 36, minHeight: 36 }}
          >
            {qrBusy ? <ActivityIndicator size="small" color={TOKENS.acc.green} /> : <Download size={16} color={TOKENS.acc.green} />}
          </IconButton>
        ) : null}
        {!selectionMode && <ChevronRight size={16} color={TOKENS.text.tertiary} />}
      </View>
    </TouchableOpacity>
  );
});

// ─── Tinted Glass Card Sub-component ──────────────────────────────────────────

function TintedGlassCard({
  label,
  value,
  subtitle,
  icon,
  tint,
  isCurrency,
  delay = 0,
}: {
  label: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
  tint: "blue" | "green" | "amber" | "rose";
  isCurrency?: boolean;
  delay?: number;
}) {
  const { TOKENS, styles } = useStockStyles();
  const tintDef = TOKENS.tint[tint];

  // Sparkline points for each tint
  const sparklineColors: Record<string, string> = {
    blue: '#3B82F6',
    green: '#10B981',
    amber: '#F59E0B',
    rose: '#EF4444',
  };
  const sparkColor = sparklineColors[tint] || '#3B82F6';

  return (
    <Animated.View
      entering={FadeInUp.delay(delay).duration(500)}
      style={{ flex: 1 }}
    >
      <View style={[styles.tintedCard, TOKENS.shadow.card]}>
        <SafeBlurView
          intensity={40}
          style={StyleSheet.absoluteFill}
          tint={TOKENS.isDark ? "dark" : "light"}
        />
        <LinearGradient
          colors={[
            tintDef.start,
            TOKENS.glass.bg,
            tintDef.end,
            TOKENS.isDark ? "rgba(0,0,0,0.15)" : "rgba(15,23,42,0.03)",
          ]}
          locations={[0, 0.3, 0.7, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.tintedCardInner}>
          {/* Top: icon + label */}
          <View style={styles.tintedCardHeader}>
            <View
              style={[
                styles.tintedIconWrap,
                { backgroundColor: TOKENS.glass.highlight },
              ]}
            >
              {icon}
            </View>
            <Text style={styles.tintedLabel}>{label}</Text>
          </View>
          {/* Bottom: value+subtitle left, sparkline right */}
          <View style={styles.tintedCardBottom}>
            <View style={styles.tintedCardValueCol}>
              <Text
                style={[styles.tintedValue, isCurrency && { fontSize: 20 }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
              >
                {value}
              </Text>
              {subtitle && (
                <Text style={styles.tintedSubtitle} numberOfLines={1}>{subtitle}</Text>
              )}
            </View>
            {/* Decorative sparkline */}
            <View style={styles.sparklineWrap}>
              <View style={[styles.sparklineLine, { backgroundColor: sparkColor + '30' }]}>
                <View style={[
                  styles.sparklineDot,
                  { backgroundColor: sparkColor, left: tint === 'rose' ? '20%' : '80%' as any }
                ]} />
                <View style={[
                  styles.sparklineGlow,
                  { backgroundColor: sparkColor + '40' }
                ]} />
              </View>
            </View>
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const createStyles = (TOKENS: ReturnType<typeof makeTokens>) => StyleSheet.create({
  container: { flex: 1 },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 16,
  },
  loadingText: {
    fontSize: 14,
    fontFamily: "Urbanist-Medium",
    color: TOKENS.text.secondary,
  },

  // Header
  headerWrap: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16 },
  headerTop: { flexDirection: "row", alignItems: "center" },
  headerTitle: {
    fontSize: 20,
    fontFamily: "Poppins-Bold",
    color: TOKENS.text.primary,
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 12,
    fontFamily: "Urbanist-Medium",
    color: TOKENS.text.secondary,
    marginTop: 2,
  },
  headerBackBtn: {
    width: 40,
    height: 40,
    minWidth: 40,
    minHeight: 40,
    borderRadius: 20,
    backgroundColor: TOKENS.glass.line,
    justifyContent: "center",
    alignItems: "center",
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: TOKENS.glass.bg,
    borderWidth: 1,
    borderColor: TOKENS.glass.line,
    justifyContent: "center",
    alignItems: "center",
  },

  // KPI Tinted Glass Cards
  kpiWrap: { paddingHorizontal: 20, gap: 10, marginBottom: 18 },
  kpiRow: { flexDirection: "row", gap: 10 },
  tintedCard: {
    borderRadius: TOKENS.radius.card,
    borderWidth: 1,
    borderColor: TOKENS.glass.border,
    overflow: "hidden",
    minHeight: 106,
  },
  tintedCardInner: { padding: 12, position: "relative", zIndex: 1, flex: 1 },
  tintedCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  tintedIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  tintedLabel: {
    fontFamily: "Urbanist-Bold",
    fontSize: 11,
    color: TOKENS.text.secondary,
    letterSpacing: 0.8,
    textTransform: "capitalize",
  },
  tintedCardBottom: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    flex: 1,
  },
  tintedCardValueCol: {
    flex: 1,
  },
  tintedValue: {
    fontFamily: "Poppins-Bold",
    fontSize: 24,
    color: TOKENS.text.primary,
    letterSpacing: -0.5,
    lineHeight: 28,
  },
  tintedSubtitle: {
    fontFamily: "Urbanist-Medium",
    fontSize: 11,
    color: TOKENS.text.tertiary,
    marginTop: 2,
  },
  sparklineWrap: {
    width: 60,
    height: 30,
    justifyContent: "flex-end",
    alignItems: "center",
    marginBottom: 4,
  },
  sparklineLine: {
    width: "100%",
    height: 2,
    borderRadius: 1,
    position: "relative",
  },
  sparklineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    position: "absolute",
    top: -2,
  },
  sparklineGlow: {
    width: 20,
    height: 12,
    borderRadius: 6,
    position: "absolute",
    top: -5,
    right: 0,
    opacity: 0.5,
  },

  // Search
  searchWrap: { paddingHorizontal: 20, marginBottom: 14 },
  searchRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
  searchInputWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: TOKENS.radius.card,
    borderWidth: 1,
    borderColor: TOKENS.glass.border,
    backgroundColor: TOKENS.glass.bg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Urbanist-Regular",
    color: TOKENS.text.primary,
  },
  filterBtn: {
    width: 46,
    height: 46,
    borderRadius: TOKENS.radius.card,
    borderWidth: 1,
    borderColor: TOKENS.glass.border,
    backgroundColor: TOKENS.glass.bg,
    justifyContent: "center",
    alignItems: "center",
  },
  chipScroll: { paddingRight: 20, gap: 8 },
  categoryChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: TOKENS.radius.chip,
    backgroundColor: TOKENS.glass.bg,
    borderWidth: 1,
    borderColor: TOKENS.glass.line,
  },
  categoryChipActive: {
    backgroundColor: "rgba(59,130,246,0.20)",
    borderColor: "rgba(59,130,246,0.40)",
  },
  categoryChipText: {
    fontSize: 12,
    fontFamily: "Urbanist-Medium",
    color: TOKENS.text.secondary,
  },
  categoryChipTextActive: {
    color: TOKENS.text.primary,
    fontFamily: "Urbanist-Bold",
  },
  activeFilter: { flexDirection: "row", alignItems: "center", gap: 6 },
  inlineIconBtn: { minWidth: 28, minHeight: 28, width: 28, height: 28 },
  activeFilterText: {
    fontSize: 12,
    fontFamily: "Urbanist-Medium",
    color: TOKENS.text.secondary,
  },

  // List
  listContent: { paddingHorizontal: 20, paddingBottom: 120 },
  tabBar: {
    flexDirection: "row",
    marginHorizontal: 20,
    marginBottom: 12,
    padding: 3,
    borderRadius: 14,
    backgroundColor: TOKENS.glass.subtle,
    borderWidth: 1,
    borderColor: TOKENS.glass.line,
  },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 11, alignItems: "center" },
  tabBtnActive: { backgroundColor: "rgba(59,130,246,0.22)" },
  tabText: { fontSize: 13, fontFamily: "Urbanist-Bold", color: TOKENS.text.tertiary },
  tabTextActive: { color: TOKENS.acc.blueSoft },
  toolbar: { flexDirection: "row", gap: 10, marginHorizontal: 20, marginBottom: 12 },
  toolBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "rgba(59,130,246,0.10)",
    borderWidth: 1,
    borderColor: "rgba(59,130,246,0.25)",
  },
  toolBtnText: { fontSize: 13, fontFamily: "Urbanist-Bold", color: TOKENS.acc.blueSoft },
  infoBanner: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
    marginHorizontal: 20,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  infoBannerText: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: "Urbanist-Medium", color: TOKENS.text.secondary },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 60,
    gap: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: "Poppins-Bold",
    color: TOKENS.text.secondary,
  },
  emptySubtitle: {
    fontSize: 13,
    fontFamily: "Urbanist-Regular",
    color: TOKENS.text.tertiary,
    textAlign: "center",
  },

  itemCard: {
    borderRadius: TOKENS.radius.card,
    borderLeftWidth: 3,
    borderWidth: 1,
    borderColor: TOKENS.glass.line,
    backgroundColor: TOKENS.surface,
    overflow: "hidden",
    marginBottom: 10,
    ...TOKENS.shadow.card,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 12,
  },
  itemIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  itemContent: { flex: 1 },
  itemName: {
    fontSize: 15,
    fontFamily: "Poppins-Bold",
    color: TOKENS.text.primary,
    marginBottom: 3,
  },
  itemMeta: {
    fontSize: 11,
    fontFamily: "Urbanist-Regular",
    color: TOKENS.text.tertiary,
  },
  itemRight: { alignItems: "flex-end", marginRight: 4 },
  qtyValue: {
    fontSize: 22,
    fontFamily: "Poppins-Bold",
  },
  itemUnit: {
    fontSize: 10,
    fontFamily: "Urbanist-Regular",
    color: TOKENS.text.tertiary,
    marginTop: 1,
  },

  // Sheets
  inputLabel: {
    fontSize: 11,
    fontFamily: "Urbanist-Bold",
    textTransform: "capitalize",
    letterSpacing: 0.5,
    marginBottom: 6,
    marginTop: 12,
    color: TOKENS.text.secondary,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TOKENS.glass.border,
    backgroundColor: TOKENS.glass.bg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    fontFamily: "Urbanist-Regular",
    color: TOKENS.text.primary,
  },
  textArea: { minHeight: 80, textAlignVertical: "top" },
  rowInputs: { flexDirection: "row", gap: 12 },
  halfInput: { flex: 1 },
  submitBtn: {
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: "center",
    marginTop: 20,
    backgroundColor: "#3B82F6",
  },
  submitBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Poppins-Bold",
  },

  // Detail Sheet
  detailStatsRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  detailStatCard: {
    flex: 1,
    borderRadius: 12,
    padding: 12,
    alignItems: "center",
    backgroundColor: TOKENS.glass.subtle,
    borderWidth: 1,
    borderColor: TOKENS.glass.line,
  },
  detailStatValue: {
    fontSize: 16,
    fontFamily: "Poppins-Bold",
    color: TOKENS.text.primary,
  },
  detailStatLabel: {
    fontSize: 9,
    fontFamily: "Urbanist-Medium",
    textTransform: "capitalize",
    letterSpacing: 0.3,
    color: TOKENS.text.tertiary,
    marginTop: 3,
  },
  valueBanner: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
  },
  valueBannerLabel: {
    fontSize: 12,
    fontFamily: "Urbanist-Medium",
  },
  valueBannerValue: {
    fontSize: 18,
    fontFamily: "Poppins-Bold",
  },
  actionBtns: { flexDirection: "row", gap: 12, marginBottom: 12 },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    paddingVertical: 16,
  },
  actionBtnText: {
    fontSize: 14,
    fontFamily: "Poppins-Bold",
  },
  qrBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 14,
    backgroundColor: TOKENS.glass.subtle,
  },
  qrBtnText: {
    fontSize: 13,
    fontFamily: "Urbanist-Medium",
  },

  // Movement
  moveItemBanner: {
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
  },
  moveItemName: {
    fontSize: 16,
    fontFamily: "Poppins-Bold",
    color: TOKENS.text.primary,
  },
  moveItemQty: {
    fontSize: 12,
    fontFamily: "Urbanist-Medium",
    marginTop: 2,
  },
  movementToggle: { flexDirection: "row", gap: 12, marginBottom: 16 },
  toggleBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    paddingVertical: 14,
    borderWidth: 1,
  },
  toggleBtnText: {
    fontSize: 14,
    fontFamily: "Poppins-Bold",
  },
  helperText: {
    fontSize: 11,
    fontFamily: "Urbanist-Regular",
    marginTop: 4,
    marginBottom: 8,
  },

  // QR Modal
  qrContent: { alignItems: "center", paddingVertical: 20 },
  qrPlaceholder: {
    width: 160,
    height: 160,
    borderRadius: 20,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: TOKENS.glass.border,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 20,
    backgroundColor: TOKENS.glass.subtle,
  },
  qrItemCode: {
    fontSize: 11,
    fontFamily: "Urbanist-Medium",
    marginTop: 10,
    letterSpacing: 1,
  },
  qrName: {
    fontSize: 18,
    fontFamily: "Poppins-Bold",
    marginTop: 4,
  },
  qrCategory: {
    fontSize: 13,
    fontFamily: "Urbanist-Regular",
    marginTop: 4,
  },
  qrActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 16,
  },
  qrActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  qrActionText: {
    fontSize: 12,
    fontFamily: "Urbanist-Bold",
  },
});
