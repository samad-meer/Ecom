import { colors, radius, card, pagePadding } from '../theme';
import React, { useEffect, useState, useContext, useMemo, useRef, useCallback } from 'react';
import { View, Text, FlatList, StyleSheet, TouchableOpacity, RefreshControl, ScrollView, Vibration, ActivityIndicator } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Ionicons } from '@expo/vector-icons';
import { LoadingScreen } from '../components/LoadingScreen';
import { TrackingStatusBanner } from '../components/TrackingStatusBanner';
import { ErrorState, EmptyState, StatusPill, orderStatusTone, friendlyError } from '../components/ui';
import { toMapPin } from '../utils/maps';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { MainTabParamList } from '../types/navigation';
import { getOrders, getDeliveryOrders, getDeliveryStatuses, peekDeliveryOrders, peekOrders, Order, DeliveryStatus } from '../services/orderService';
import { upsertRow, useWithPending, WithPending } from '../offline/pending';
import { PendingChip } from '../components/OfflineBanner';
import { useLanguage } from '../context/LanguageContext';
import { AuthContext } from '../context/AuthContext';
import { useFocusEffect } from '@react-navigation/native';
import { canWhatsApp, openWhatsApp, orderDispatchMessage } from '../utils/whatsapp';
import { printOrderReceipt, shareOrderReceipt } from '../services/documentService';
import { callNumber, canCall } from '../utils/phone';
import { CalendarModal } from '../components/CalendarModal';
import { CustomerHistoryModal } from '../components/CustomerHistoryModal';
import { isoDate } from '../utils/dateRange';

type Props = BottomTabScreenProps<MainTabParamList, 'Orders'>;

const STATUS_FILTERS = ['All', 'Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'] as const;
type StatusFilter = typeof STATUS_FILTERS[number];

/** "1,200" rather than "1200.00"; a value that is not a number is shown as sent. */
const money = (value: string | number | null | undefined) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return String(value ?? '');
  return n.toLocaleString('en-PK', { maximumFractionDigits: 2 });
};

const formatDateChip = (iso: string) => {
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return iso;
  const today = isoDate(new Date());
  if (iso === today) return 'Today';
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
};

export const OrderHistoryScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useLanguage();
  const { user, refreshProfile } = useContext(AuthContext);
  const [receiptBusy, setReceiptBusy] = useState<string | null>(null);
  const [historyTarget, setHistoryTarget] = useState<{
    customerId: number;
    customerName: string;
    orderId: number;
    orderTotal: string | number;
    canWhatsApp: boolean;
  } | null>(null);
  // Open on the list as it was last time (kept on the phone), then refresh it.
  // Before, every visit started from a spinner for the whole round trip.
  const [serverOrders, setOrders] = useState<Order[]>(() =>
    (user?.user_type === 'delivery_boy' ? peekDeliveryOrders() : peekOrders()) ?? [],
  );
  const [loading, setLoading] = useState(() => serverOrders.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  // The reason the last load failed. Kept apart from `orders` so a failed
  // refresh leaves the previous list on screen instead of blanking it.
  const [error, setError] = useState<string | null>(null);
  const [deliveryStatuses, setDeliveryStatuses] = useState<DeliveryStatus[]>([]);
  const [selectedFilter, setSelectedFilter] = useState<StatusFilter>('All');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [riderStatusFilter, setRiderStatusFilter] = useState<'all' | 'to_deliver' | 'delivered'>('all');
  const isDeliveryBoy = user?.user_type === 'delivery_boy';
  // Deliveries and orders saved on this phone but not sent yet, laid over the
  // server's list. When one is sent, the server's copy of that order replaces it.
  const orders: WithPending<Order>[] = useWithPending(
    serverOrders,
    isDeliveryBoy ? { update: 'rider-delivery' } : { create: 'customer-order' },
    (_item, data) => setOrders((prev) => upsertRow(prev, data)),
  );
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const previousOrderIdsRef = useRef<Set<number>>(new Set());

  const fetchOrders = useCallback(async (silent = false) => {
    if (!silent) setError(null);
    try {
      const data = isDeliveryBoy ? await getDeliveryOrders() : await getOrders();
      if (Array.isArray(data)) {
        // When rider gets a newly assigned order, alert with haptic buzz
        if (isDeliveryBoy && previousOrderIdsRef.current.size > 0) {
          const hasNew = data.some(
            (o) => !previousOrderIdsRef.current.has(o.id) && o.status !== 'Delivered' && o.status !== 'Cancelled'
          );
          if (hasNew) {
            try {
              Vibration.vibrate([0, 300, 150, 300]);
            } catch {
              // Ignore if vibration unsupported
            }
          }
        }
        previousOrderIdsRef.current = new Set(data.map((o) => o.id));
        setOrders(data);
        setError(null);
      }
    } catch (e: any) {
      if (!silent) {
        console.error('Error fetching orders:', e);
        setError(e?.message || 'Could not load your orders.');
      }
    } finally {
      if (!silent) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [isDeliveryBoy]);

  const fetchDeliveryStatuses = useCallback(async () => {
    if (!isDeliveryBoy) return;
    try {
      const statuses = await getDeliveryStatuses();
      setDeliveryStatuses(statuses);
    } catch (error) {
      console.error('Error fetching delivery statuses:', error);
    }
  }, [isDeliveryBoy]);

  const handleManualRefresh = useCallback(async () => {
    setManualRefreshing(true);
    setRefreshing(true);
    try {
      await Promise.allSettled([fetchOrders(), fetchDeliveryStatuses()]);
    } finally {
      setManualRefreshing(false);
    }
  }, [fetchOrders, fetchDeliveryStatuses]);

  // Set header refresh button
  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          onPress={handleManualRefresh}
          style={styles.headerRefreshBtn}
          accessibilityRole="button"
          accessibilityLabel="Refresh orders"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          {manualRefreshing ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="refresh" size={20} color={colors.ink} />
          )}
        </TouchableOpacity>
      ),
    });
  }, [navigation, handleManualRefresh, manualRefreshing]);

  // Push notification listener: whenever an order/assignment notification arrives, auto-refresh immediately!
  useEffect(() => {
    let sub: any = null;
    try {
      sub = Notifications.addNotificationReceivedListener(() => {
        fetchOrders(true);
        fetchDeliveryStatuses();
      });
    } catch {
      // Ignore
    }
    return () => {
      if (sub && typeof sub.remove === 'function') {
        sub.remove();
      }
    };
  }, [fetchOrders, fetchDeliveryStatuses]);

  // Screen focus & interval auto-polling (every 10 seconds for rider)
  useFocusEffect(
    useCallback(() => {
      void refreshProfile();
      fetchOrders();
      fetchDeliveryStatuses();

      let interval: NodeJS.Timeout | null = null;
      if (isDeliveryBoy) {
        // Automatically check for newly assigned orders every 10 seconds
        interval = setInterval(() => {
          fetchOrders(true);
        }, 10000);
      }

      return () => {
        if (interval) clearInterval(interval);
      };
    }, [isDeliveryBoy, fetchOrders, fetchDeliveryStatuses, refreshProfile])
  );

  const onRefresh = () => {
    handleManualRefresh();
  };

  const getDeliveryStatusColor = (deliveryStatusName: string) => {
    const status = deliveryStatuses.find(s => s.name === deliveryStatusName);
    if (status) {
      return { bg: status.background_color, text: status.color, border: status.border_color };
    }
    return { bg: colors.primaryTint, text: colors.primary, border: colors.primary };
  };

  const filteredOrders = useMemo(() => {
    const list = orders.filter(o => {
      // 1. Date filter (if active)
      if (selectedDate) {
        const orderDate = isoDate(new Date(o.created_at));
        if (orderDate !== selectedDate) return false;
      }

      // 2. Rider status filter
      if (isDeliveryBoy) {
        const isDelivered = o.delivery_status === 'Delivered' || o.status === 'Delivered';
        if (riderStatusFilter === 'to_deliver' && isDelivered) return false;
        if (riderStatusFilter === 'delivered' && !isDelivered) return false;
        return true;
      }

      // 3. Customer status filter
      if (selectedFilter !== 'All' && o.status !== selectedFilter) {
        return false;
      }
      return true;
    });

    // Pinned orders ALWAYS sort to the top for the rider so they deliver first
    if (isDeliveryBoy) {
      return [...list].sort((a, b) => {
        if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) {
          return a.is_pinned ? -1 : 1;
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
    }

    return list;
  }, [orders, selectedDate, selectedFilter, riderStatusFilter, isDeliveryBoy]);

  // Counts for rider quick chips
  const riderCounts = useMemo(() => {
    const pool = selectedDate
      ? orders.filter(o => isoDate(new Date(o.created_at)) === selectedDate)
      : orders;
    const toDeliver = pool.filter(o => o.delivery_status !== 'Delivered' && o.status !== 'Delivered').length;
    const delivered = pool.filter(o => o.delivery_status === 'Delivered' || o.status === 'Delivered').length;
    return { all: pool.length, toDeliver, delivered };
  }, [orders, selectedDate]);

  const renderRiderFilterChips = () => {
    const todayStr = isoDate(new Date());
    const dYesterday = new Date();
    dYesterday.setDate(dYesterday.getDate() - 1);
    const yesterdayStr = isoDate(dYesterday);
    const isToday = selectedDate === todayStr;
    const isYesterday = selectedDate === yesterdayStr;

    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterBar}
        contentContainerStyle={styles.filterBarContent}
      >
        {/* Date: All (Today & Yesterday) */}
        <TouchableOpacity
          style={[styles.filterChip, selectedDate === null && styles.filterChipActiveYellow]}
          onPress={() => setSelectedDate(null)}
          accessibilityRole="button"
        >
          <Text style={[styles.filterChipText, selectedDate === null && styles.filterChipTextActiveDark]}>
            All
          </Text>
        </TouchableOpacity>

        {/* Date: Today quick chip */}
        <TouchableOpacity
          style={[styles.filterChip, isToday && styles.filterChipActiveYellow]}
          onPress={() => setSelectedDate(isToday ? null : todayStr)}
          accessibilityRole="button"
        >
          <Ionicons
            name="today-outline"
            size={14}
            color={isToday ? colors.ink : colors.muted}
            style={{ marginRight: 4 }}
          />
          <Text style={[styles.filterChipText, isToday && styles.filterChipTextActiveDark]}>
            Today
          </Text>
        </TouchableOpacity>

        {/* Date: Yesterday quick chip */}
        <TouchableOpacity
          style={[styles.filterChip, isYesterday && styles.filterChipActiveYellow]}
          onPress={() => setSelectedDate(isYesterday ? null : yesterdayStr)}
          accessibilityRole="button"
        >
          <Ionicons
            name="time-outline"
            size={14}
            color={isYesterday ? colors.ink : colors.muted}
            style={{ marginRight: 4 }}
          />
          <Text style={[styles.filterChipText, isYesterday && styles.filterChipTextActiveDark]}>
            Yesterday
          </Text>
        </TouchableOpacity>

        {/* Date: Pick Date using responsive Calendar Modal */}
        <TouchableOpacity
          style={[
            styles.filterChip,
            selectedDate && !isToday && !isYesterday ? styles.filterChipActiveYellow : styles.calendarChip,
          ]}
          onPress={() => setCalendarVisible(true)}
          accessibilityRole="button"
        >
          <Ionicons
            name="calendar"
            size={14}
            color={selectedDate && !isToday && !isYesterday ? colors.ink : colors.primary}
            style={{ marginRight: 4 }}
          />
          <Text
            style={[
              styles.filterChipText,
              selectedDate && !isToday && !isYesterday && styles.filterChipTextActiveDark,
              !selectedDate && { color: colors.primary, fontWeight: '700' },
            ]}
          >
            {selectedDate && !isToday && !isYesterday ? formatDateChip(selectedDate) : 'Pick Date'}
          </Text>
          {selectedDate && (
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                setSelectedDate(null);
              }}
              style={styles.chipClearBtn}
              accessibilityLabel="Clear date filter"
            >
              <Ionicons name="close-circle" size={16} color={colors.ink} />
            </TouchableOpacity>
          )}
        </TouchableOpacity>

        <View style={styles.chipDivider} />

        {/* Status: All */}
        <TouchableOpacity
          style={[styles.filterChip, riderStatusFilter === 'all' && styles.filterChipActive]}
          onPress={() => setRiderStatusFilter('all')}
          accessibilityRole="button"
        >
          <Text style={[styles.filterChipText, riderStatusFilter === 'all' && styles.filterChipTextActive]}>
            All ({riderCounts.all})
          </Text>
        </TouchableOpacity>

        {/* Status: To Deliver */}
        <TouchableOpacity
          style={[styles.filterChip, riderStatusFilter === 'to_deliver' && styles.filterChipActive]}
          onPress={() => setRiderStatusFilter('to_deliver')}
          accessibilityRole="button"
        >
          <Ionicons
            name="time-outline"
            size={14}
            color={riderStatusFilter === 'to_deliver' ? colors.white : colors.warning}
            style={{ marginRight: 4 }}
          />
          <Text style={[styles.filterChipText, riderStatusFilter === 'to_deliver' && styles.filterChipTextActive]}>
            To Deliver ({riderCounts.toDeliver})
          </Text>
        </TouchableOpacity>

        {/* Status: Delivered */}
        <TouchableOpacity
          style={[styles.filterChip, riderStatusFilter === 'delivered' && styles.filterChipActive]}
          onPress={() => setRiderStatusFilter('delivered')}
          accessibilityRole="button"
        >
          <Ionicons
            name="checkmark-circle-outline"
            size={14}
            color={riderStatusFilter === 'delivered' ? colors.white : colors.success}
            style={{ marginRight: 4 }}
          />
          <Text style={[styles.filterChipText, riderStatusFilter === 'delivered' && styles.filterChipTextActive]}>
            Delivered ({riderCounts.delivered})
          </Text>
        </TouchableOpacity>

        {/* Quick Refresh Chip */}
        <TouchableOpacity
          style={styles.refreshChip}
          onPress={handleManualRefresh}
          disabled={manualRefreshing}
          accessibilityRole="button"
          accessibilityLabel="Refresh orders list"
        >
          {manualRefreshing ? (
            <ActivityIndicator size="small" color={colors.primaryDark} />
          ) : (
            <>
              <Ionicons name="refresh" size={13} color={colors.primaryDark} style={{ marginRight: 4 }} />
              <Text style={styles.refreshChipText}>Refresh</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    );
  };

  const renderCustomerFilterChips = () => {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterBar}
        contentContainerStyle={styles.filterBarContent}
      >
        {/* Date Filter Chip */}
        <TouchableOpacity
          style={[
            styles.filterChip,
            selectedDate !== null ? styles.filterChipActiveYellow : styles.calendarChip,
          ]}
          onPress={() => setCalendarVisible(true)}
          accessibilityRole="button"
        >
          <Ionicons
            name="calendar"
            size={14}
            color={selectedDate ? colors.ink : colors.primary}
            style={{ marginRight: 4 }}
          />
          <Text
            style={[
              styles.filterChipText,
              selectedDate !== null && styles.filterChipTextActiveDark,
              !selectedDate && { color: colors.primary, fontWeight: '700' },
            ]}
          >
            {selectedDate ? formatDateChip(selectedDate) : 'Date'}
          </Text>
          {selectedDate && (
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                setSelectedDate(null);
              }}
              style={styles.chipClearBtn}
              accessibilityLabel="Clear date filter"
            >
              <Ionicons name="close-circle" size={16} color={colors.ink} />
            </TouchableOpacity>
          )}
        </TouchableOpacity>

        <View style={styles.chipDivider} />

        {/* Status filters */}
        {STATUS_FILTERS.map(filter => {
          const active = selectedFilter === filter;
          const count = filter !== 'All'
            ? (selectedDate
                ? orders.filter(o => o.status === filter && isoDate(new Date(o.created_at)) === selectedDate).length
                : orders.filter(o => o.status === filter).length)
            : 0;
          return (
            <TouchableOpacity
              key={filter}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => setSelectedFilter(filter)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {filter}
                {count > 0 ? ` (${count})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}

        {/* Quick Refresh Chip */}
        <TouchableOpacity
          style={styles.refreshChip}
          onPress={handleManualRefresh}
          disabled={manualRefreshing}
          accessibilityRole="button"
          accessibilityLabel="Refresh orders list"
        >
          {manualRefreshing ? (
            <ActivityIndicator size="small" color={colors.primaryDark} />
          ) : (
            <>
              <Ionicons name="refresh" size={13} color={colors.primaryDark} style={{ marginRight: 4 }} />
              <Text style={styles.refreshChipText}>Refresh</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    );
  };

  const renderFilterChips = () => {
    return isDeliveryBoy ? renderRiderFilterChips() : renderCustomerFilterChips();
  };

  /**
   * The rider's card. Ordered by what someone standing on a doorstep needs, not
   * by what the record looks like: where to go first, which order it is, what
   * the office told them, then the contents, and only then the bookkeeping.
   */
  const renderRiderOrder = ({ item }: { item: Order }) => {
    const pin = toMapPin(item.shipping_latitude, item.shipping_longitude);
    const isDelivered = item.delivery_status === 'Delivered' || item.status === 'Delivered';
    // Submitting is what closes an order, and the timestamp is what records it.
    // Orders closed under the older flow sit on a status like 'Not Responding'
    // but are just as final, so they must not still offer "Manage Delivery" —
    // the server rejects every write to them.
    const isSubmitted = isDelivered || !!(item as any).delivery_status_updated_at;
    const received = Number(item.cash_amount ?? 0);

    const statusColor = item.delivery_status
      ? getDeliveryStatusColor(item.delivery_status)
      : null;
    // The rider serializer sends a `customer` block built for this screen;
    // guest phone-in orders carry their number on the order itself instead.
    const customerName: string = (item as any).customer?.name || item.user || 'Customer';
    const customerPhone: string | null =
      (item as any).customer?.phone_number ?? (item as any).guest_phone ?? null;
    const itemCount = item.items.reduce((n, p) => n + p.quantity, 0);

    const riderCanCall = (item as any).delivery_settings?.rider_can_call ?? true;
    const riderCanWhatsApp = (item as any).delivery_settings?.rider_can_whatsapp ?? true;
    const allowCall = canCall(customerPhone) && riderCanCall;
    const allowWhatsApp = canWhatsApp(customerPhone) && riderCanWhatsApp;
    const canPrintReceipt =
      (item as any).receipt_permissions?.can_print_receipt ?? !!user?.can_print_receipt;
    const canShareReceipt =
      (item as any).receipt_permissions?.can_share_receipt ?? !!user?.can_share_receipt;
    const canViewCustomerHistory =
      ((item as any).can_view_customer_history ??
        (((item as any).delivery_settings?.rider_can_view_customer_history ?? true) &&
          (user?.can_view_customer_history ?? true))) &&
      (item as any).customer?.history_allowed !== false;
    const customerId: number | null = (item as any).customer?.id ?? null;
    const prevBalanceNum =
      canViewCustomerHistory && (item as any).customer?.account_balance != null
        ? Number((item as any).customer.account_balance)
        : null;

    return (
      <TouchableOpacity
        style={[styles.riderCard, item.is_pinned && styles.riderCardPinned]}
        onPress={() => (navigation as any).navigate('DeliveryOrderDetail', { order: item })}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`Order #${item.id}, ${item.shipping_address || 'No address'}${item.is_pinned ? ' (Priority Deliver First)' : ''}`}
      >
        {/* A status-coloured spine down the left edge. Riders scan a list of
            near-identical cards, and colour is readable at arm's length in a
            way a small badge is not. */}
        <View
          style={[
            styles.riderSpine,
            { backgroundColor: item.is_pinned ? '#D97706' : (isDelivered ? colors.success : statusColor?.border || colors.primary) },
          ]}
        />

        {/* Order number as a banner welded to the right edge. */}
        <View style={[styles.riderBanner, item.is_pinned && styles.riderBannerPinned]}>
          {item.is_pinned && (
            <Ionicons name="pin" size={13} color={colors.white} style={{ marginRight: 4 }} />
          )}
          <Text style={styles.riderBannerHash}>#</Text>
          <Text style={styles.riderBannerId}>{item.id}</Text>
        </View>

        <View style={styles.riderBody}>
          {/* 1 — Address. The whole job starts with getting to the right gate.
              Padded clear of the banner so long addresses never run under it. */}
          <View style={styles.riderAddressRow}>
            <Ionicons name="location" size={18} color={item.is_pinned ? '#D97706' : colors.primary} style={{ marginTop: 2 }} />
            <Text style={styles.riderAddress} numberOfLines={3}>
              {item.shipping_address || t('no_address', 'No address on this order')}
            </Text>
          </View>
          {(item as WithPending<Order>)._pending ? (
            <View style={{ marginBottom: 8 }}>
              <PendingChip flag={(item as WithPending<Order>)._pending} />
            </View>
          ) : null}

          {/* Status badges: Priority Deliver First, Map Pin, and Delivery Status */}
          {(item.is_pinned || !!pin || (!!item.delivery_status && !!statusColor)) && (
            <View style={styles.riderChipRow}>
              {item.is_pinned && (
                <View style={styles.riderPriorityBadge}>
                  <Ionicons name="pin" size={12} color="#D97706" />
                  <Text style={styles.riderPriorityText}>Deliver First</Text>
                </View>
              )}
              {!!pin && <StatusPill label="Map Pin" tone="info" icon="location" />}
              {!!item.delivery_status && statusColor && (
                <View style={[
                  styles.riderStatusChip,
                  { backgroundColor: statusColor.bg, borderColor: statusColor.border },
                ]}>
                  <View style={[styles.riderStatusDot, { backgroundColor: statusColor.border }]} />
                  <Text style={[styles.riderStatusText, { color: statusColor.text }]}>
                    {item.delivery_status}
                  </Text>
                </View>
              )}
            </View>
          )}

          {/* Contact. Respects admin settings for call and WhatsApp. */}
          {(allowCall || allowWhatsApp) && (
            <View style={styles.riderContactRow}>
              <Ionicons name="call-outline" size={16} color={colors.muted} />
              <Text style={styles.riderPhone}>{customerPhone}</Text>
              {allowCall && (
                <TouchableOpacity
                  style={[styles.riderContactBtn, styles.riderCallBtn]}
                  onPress={() => callNumber(customerPhone)}
                  accessibilityRole="button"
                  accessibilityLabel={`Call ${customerName}`}
                  hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                >
                  <Ionicons name="call" size={18} color={colors.white} />
                </TouchableOpacity>
              )}
              {allowWhatsApp && (
                <TouchableOpacity
                  style={[styles.riderContactBtn, styles.riderWaBtn]}
                  onPress={() => openWhatsApp(
                    customerPhone,
                    orderDispatchMessage({
                      customerName,
                      orderId: item.id,
                      items: item.items,
                      orderTotal: item.total_price,
                      previousBalance: canViewCustomerHistory ? (item as any).customer?.account_balance : null,
                      isPaid: (item as any).is_paid,
                      shippingAddress: item.shipping_address,
                    }),
                  )}
                  accessibilityRole="button"
                  accessibilityLabel={`WhatsApp ${customerName}`}
                  hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                >
                  <Ionicons name="logo-whatsapp" size={18} color={colors.ink} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* 3 — What the office told the rider about this drop. */}
          {!!item.delivery_notes && (
            <View style={styles.riderNoteBox}>
              <Ionicons name="chatbubble-ellipses" size={16} color={colors.warningText} />
              <Text style={styles.riderNoteText}>{item.delivery_notes}</Text>
            </View>
          )}

          {/* 4 — Order detail, boxed so it reads as one block rather than
              loose rows competing with the address above it. */}
          <View style={styles.riderItemsBox}>
            {item.items.map((product) => (
              <View key={product.id} style={styles.riderItemRow}>
                <View style={styles.riderQtyPill}>
                  <Text style={styles.riderQtyText}>{product.quantity}</Text>
                </View>
                <Text style={styles.riderItemName} numberOfLines={1}>
                  {product.product_details?.name || t('unknown_product', 'Unknown Product')}
                </Text>
                <Text style={styles.riderItemPrice}>PKR {product.price}</Text>
              </View>
            ))}
            <View style={styles.riderTotalRow}>
              <Text style={styles.riderTotalLabel}>
                {t('total_amount', 'Total')} · {itemCount} {itemCount === 1 ? 'item' : 'items'}
              </Text>
              <Text style={styles.riderTotalValue}>PKR {item.total_price}</Text>
            </View>
          </View>

          {/* 5, 7 — Date, and what the rider actually collected. Shown as a dash
              rather than "PKR 0" until something is collected: zero is a real
              answer here (an unpaid drop) and must not look like "not yet". */}
          <View style={styles.riderFooterRow}>
            <View style={styles.riderDateWrap}>
              <Ionicons name="calendar-outline" size={14} color={colors.muted} />
              <Text style={styles.riderDate}>
                {new Date(item.created_at).toLocaleDateString()}
              </Text>
            </View>
            <View style={styles.riderReceivedWrap}>
              <Text style={styles.riderReceivedLabel}>Received</Text>
              <Text style={[styles.riderReceivedValue, item.cash_received && styles.riderReceivedPaid]}>
                {item.cash_received ? `PKR ${received.toFixed(0)}` : '—'}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.primary} style={{ marginLeft: 4 }} />
            </View>
          </View>

          {/* Dynamic customer history / balance & receipt actions granted by admin */}
          {canViewCustomerHistory && !!customerId && (
            <TouchableOpacity
              style={styles.riderHistoryBtn}
              onPress={() =>
                setHistoryTarget({
                  customerId,
                  customerName,
                  orderId: item.id,
                  orderTotal: item.total_price,
                  canWhatsApp: riderCanWhatsApp,
                })
              }
              activeOpacity={0.85}
            >
              <Ionicons name="time-outline" size={16} color={colors.primaryDark} />
              <Text style={styles.riderHistoryBtnText} numberOfLines={1}>
                {prevBalanceNum !== null && prevBalanceNum > 0
                  ? `History & Prev Due: PKR ${prevBalanceNum.toLocaleString('en-PK')}`
                  : prevBalanceNum !== null && prevBalanceNum < 0
                    ? `History & Credit: PKR ${Math.abs(prevBalanceNum).toLocaleString('en-PK')}`
                    : 'View Customer History & Balance'}
              </Text>
              <Ionicons name="chevron-forward" size={15} color={colors.primaryDark} />
            </TouchableOpacity>
          )}

          {(canPrintReceipt || canShareReceipt) && (
            <View style={styles.riderReceiptRow}>
              {canPrintReceipt && (
                <TouchableOpacity
                  style={[styles.riderReceiptBtn, styles.riderPrintBtn, receiptBusy !== null && { opacity: 0.6 }]}
                  disabled={receiptBusy !== null}
                  onPress={async () => {
                    setReceiptBusy(`print-${item.id}`);
                    try { await printOrderReceipt(item.id); }
                    finally { setReceiptBusy(null); }
                  }}
                >
                  {receiptBusy === `print-${item.id}` ? (
                    <ActivityIndicator size="small" color={colors.primaryDark} />
                  ) : (
                    <Ionicons name="print-outline" size={16} color={colors.primaryDark} />
                  )}
                  <Text style={styles.riderPrintText}>Print Receipt</Text>
                </TouchableOpacity>
              )}
              {canShareReceipt && (
                <TouchableOpacity
                  style={[styles.riderReceiptBtn, styles.riderShareBtn, receiptBusy !== null && { opacity: 0.6 }]}
                  disabled={receiptBusy !== null}
                  onPress={async () => {
                    setReceiptBusy(`share-${item.id}`);
                    try { await shareOrderReceipt(item.id); }
                    finally { setReceiptBusy(null); }
                  }}
                >
                  {receiptBusy === `share-${item.id}` ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <Ionicons name="share-social-outline" size={16} color={colors.white} />
                  )}
                  <Text style={styles.riderShareText}>Share Receipt</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* A submitted delivery is final — status pill if finished. */}
          {isSubmitted && (
            <View style={styles.riderDoneRow}>
              <Ionicons name="checkmark-circle" size={18} color={colors.success} />
              <Text style={styles.riderDoneText}>
                {isDelivered ? 'Delivered — no further changes' : 'Submitted — no further changes'}
              </Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  const renderCustomerOrder = ({ item }: { item: Order }) => (
    <View style={styles.orderCard}>
      <View style={styles.orderHeader}>
        <View style={styles.orderHeaderText}>
          <Text style={styles.orderId}>
            {/* An order saved offline has no number until the server gives it one. */}
            {item.id < 0 ? 'New order' : `${t('order_number', 'Order #')}${item.id}`}
          </Text>
          <Text style={styles.orderDate}>{new Date(item.created_at).toLocaleDateString()}</Text>
          <PendingChip flag={(item as WithPending<Order>)._pending} />
        </View>
        <StatusPill
          label={t(`status_${item.status.toLowerCase()}`, item.status)}
          tone={orderStatusTone(item.status)}
        />
      </View>

      <View style={styles.productsBox}>
        {item.items.map((product) => (
          <View key={product.id} style={styles.productRow}>
            <Text style={styles.productText} numberOfLines={2}>
              {product.quantity} x {product.product_details?.name || t('unknown_product', 'Unknown Product')}
            </Text>
            <Text style={styles.productPrice}>PKR {product.price}</Text>
          </View>
        ))}
      </View>

      <View style={styles.totalRow}>
        <Text style={styles.totalLabel}>{t('total_amount', 'Total Amount')}</Text>
        <Text style={styles.totalAmount}>PKR {money(item.total_price)}</Text>
      </View>
    </View>
  );

  const renderOrder = ({ item }: { item: Order }) =>
    isDeliveryBoy ? renderRiderOrder({ item }) : renderCustomerOrder({ item });

  if (loading && orders.length === 0) {
    return <LoadingScreen message="Loading orders…" />;
  }

  const showEmpty = filteredOrders.length === 0;
  // Nothing to show and the reason is a failed request, not an empty history:
  // "no orders" here would read as the customer having never ordered.
  const failedWithNothing = !!error && orders.length === 0;

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      colors={[colors.primary]}
      tintColor={colors.primary}
      title="Pull to refresh"
      titleColor={colors.textSecondary}
    />
  );

  return (
    <View style={styles.container}>
      {!failedWithNothing && renderFilterChips()}

      {/* Riders are tracked in the background, so they get told so on the very
          screen they work from — not buried in a settings page. */}
      {isDeliveryBoy && <TrackingStatusBanner />}

      {/* A refresh that failed keeps the list below; this says why it may be old. */}
      {!!error && orders.length > 0 && (
        <View style={styles.errorBanner}>
          <Ionicons name="cloud-offline-outline" size={18} color={colors.danger} />
          <View style={styles.errorBannerBody}>
            <Text style={styles.errorBannerText}>{friendlyError(error)}</Text>
            <TouchableOpacity style={styles.errorBannerBtn} onPress={onRefresh} accessibilityLabel="Try again">
              <Text style={styles.errorBannerLink}>Try again</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {failedWithNothing ? (
        <ScrollView contentContainerStyle={styles.emptyContainer} refreshControl={refreshControl}>
          <ErrorState title="Could not load your orders" message={error} onRetry={onRefresh} />
        </ScrollView>
      ) : showEmpty ? (
        <ScrollView contentContainerStyle={styles.emptyContainer} refreshControl={refreshControl}>
          <EmptyState
            icon={isDeliveryBoy ? 'bicycle-outline' : 'receipt-outline'}
            title={
              orders.length === 0
                ? isDeliveryBoy
                  ? t('no_delivery_orders', 'No delivery orders assigned')
                  : t('no_orders', 'No orders found')
                : selectedDate
                  ? `No orders on ${formatDateChip(selectedDate)}`
                  : isDeliveryBoy
                    ? `No ${riderStatusFilter === 'to_deliver' ? 'pending' : 'delivered'} orders`
                    : `No ${selectedFilter.toLowerCase()} orders`
            }
            text={
              orders.length === 0
                ? isDeliveryBoy
                  ? 'New deliveries from the office will show up here. Pull down to check again.'
                  : 'Your orders will appear here once you place one.'
                : selectedDate
                  ? 'There are no orders matching this date filter. Tap below to clear the date filter.'
                  : 'Try another filter to see your other orders.'
            }
          />
          {!isDeliveryBoy && orders.length === 0 && (
            <TouchableOpacity style={styles.shopNowButton} onPress={() => navigation.navigate('Home')}>
              <Text style={styles.shopNowText}>{t('start_shopping', 'Start Shopping')}</Text>
            </TouchableOpacity>
          )}
          {selectedDate !== null && (
            <TouchableOpacity style={styles.clearFilterButton} onPress={() => setSelectedDate(null)}>
              <Text style={styles.clearFilterText}>Clear date filter</Text>
            </TouchableOpacity>
          )}
          {selectedFilter !== 'All' && selectedDate === null && (
            <TouchableOpacity style={styles.clearFilterButton} onPress={() => setSelectedFilter('All')}>
              <Text style={styles.clearFilterText}>Show all orders</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      ) : (
        <FlatList
          data={filteredOrders}
          renderItem={renderOrder}
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={styles.listContent}
          refreshControl={refreshControl}
        />
      )}

      {/* Responsive Calendar Modal */}
      <CalendarModal
        visible={calendarVisible}
        onClose={() => setCalendarVisible(false)}
        selectedDate={selectedDate || undefined}
        onSelectDate={(date) => {
          setSelectedDate(date);
          setCalendarVisible(false);
        }}
        title={isDeliveryBoy ? 'Filter Deliveries by Date' : 'Filter Orders by Date'}
        quickPresets={true}
      />

      <CustomerHistoryModal
        visible={historyTarget !== null}
        onClose={() => setHistoryTarget(null)}
        customerId={historyTarget?.customerId}
        customerName={historyTarget?.customerName || 'Customer'}
        currentOrderId={historyTarget?.orderId}
        currentOrderTotal={historyTarget?.orderTotal}
        canWhatsAppCustomer={historyTarget?.canWhatsApp}
        onPermissionDenied={() => { void refreshProfile(); void fetchOrders(true); }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },

  headerRefreshBtn: {
    marginRight: 14,
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 40,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    backgroundColor: colors.primaryTint,
  },
  refreshChipText: {
    fontSize: 13,
    color: colors.primaryDark,
    fontWeight: '800',
  },

  // Filters sit straight on the page, not on a white band.
  filterBar: {
    flexGrow: 0,
  },
  filterBarContent: {
    paddingHorizontal: pagePadding,
    paddingVertical: 12,
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    height: 40,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipActiveYellow: {
    backgroundColor: colors.sun,
    borderColor: colors.sun,
  },
  filterChipText: {
    fontSize: 14,
    color: colors.ink,
    fontWeight: '700',
  },
  filterChipTextActive: {
    color: colors.white,
  },
  filterChipTextActiveDark: {
    color: colors.ink,
    fontWeight: '800',
  },
  calendarChip: {
    borderColor: colors.primarySoft,
    backgroundColor: colors.primaryTint,
  },
  chipClearBtn: {
    marginLeft: 6,
    padding: 2,
  },
  chipDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.line,
    alignSelf: 'center',
    marginHorizontal: 4,
  },
  listContent: {
    paddingHorizontal: pagePadding,
    paddingTop: 4,
    // The floating WhatsApp button sits over the lower right of this screen for
    // customers and riders. Without this clearance the last card, and a rider's
    // "Manage Delivery" button on it, can end up underneath with nothing left
    // to scroll.
    paddingBottom: 96,
  },

  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginHorizontal: pagePadding,
    marginBottom: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerLine,
  },
  errorBannerBody: { flex: 1, gap: 4 },
  errorBannerText: { fontSize: 14, color: colors.danger, lineHeight: 20 },
  // 40px tall so the link is easy to hit; text alone would be about 20.
  errorBannerBtn: { minHeight: 40, justifyContent: 'center', alignSelf: 'flex-start' },
  errorBannerLink: { fontSize: 14, fontWeight: '800', color: colors.primaryDark },

  // ── Customer card ─────────────────────────────────────────────────────────
  orderCard: {
    ...card,
    padding: 16,
    marginBottom: 12,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 12,
  },
  orderHeaderText: { flex: 1 },
  orderId: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.ink,
  },
  orderDate: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  productsBox: {
    backgroundColor: colors.surfaceTint,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  productRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  productText: {
    fontSize: 14,
    color: colors.textSecondary,
    flex: 1,
  },
  productPrice: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  totalAmount: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.ink,
  },

  // ── Empty and error states ────────────────────────────────────────────────
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  shopNowButton: {
    backgroundColor: colors.primary,
    height: 48,
    paddingHorizontal: 24,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  shopNowText: {
    color: colors.white,
    fontWeight: '800',
    fontSize: 16,
  },
  clearFilterButton: {
    marginTop: 12,
    height: 46,
    paddingHorizontal: 22,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearFilterText: {
    color: colors.primary,
    fontWeight: '800',
    fontSize: 14,
  },

  // ── Rider card ────────────────────────────────────────────────────────────
  riderCard: {
    ...card,
    marginBottom: 12,
    // Clips the spine and the banner to the rounded corners.
    overflow: 'hidden',
  },
  riderCardPinned: {
    borderWidth: 2,
    borderColor: '#F59E0B',
    shadowColor: '#F59E0B',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 4,
  },
  riderSpine: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  // Welded to the top-right corner: square where it meets the card edges,
  // rounded only on the inward corner, so it reads as a banner rather than a
  // floating pill.
  riderBanner: {
    position: 'absolute', top: 0, right: 0, zIndex: 1,
    flexDirection: 'row', alignItems: 'baseline',
    backgroundColor: colors.ink,
    paddingLeft: 14, paddingRight: 18, paddingTop: 8, paddingBottom: 9,
    borderBottomLeftRadius: 20,
  },
  riderBannerPinned: {
    backgroundColor: '#D97706',
  },
  riderPriorityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: radius.pill,
  },
  riderPriorityText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#B45309',
  },
  riderBannerHash: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '700' },
  riderBannerId: {
    color: colors.white, fontSize: 16, fontWeight: '800',
    letterSpacing: 0.3, fontVariant: ['tabular-nums'],
  },
  riderBody: { paddingLeft: 20, paddingRight: 16, paddingTop: 16, paddingBottom: 16 },

  riderAddressRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    // Clear of the banner so a long address never runs under it.
    paddingRight: 84,
  },
  riderAddress: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink, lineHeight: 22 },
  riderChipRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  riderStatusChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingVertical: 4, paddingHorizontal: 10,
    borderRadius: radius.pill, borderWidth: 1,
  },
  riderStatusDot: { width: 6, height: 6, borderRadius: 3 },
  riderStatusText: { fontSize: 12, fontWeight: '800' },

  riderContactRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  riderPhone: {
    flex: 1, fontSize: 14, color: colors.textSecondary,
    fontWeight: '700', letterSpacing: 0.3, fontVariant: ['tabular-nums'],
  },
  riderContactBtn: {
    width: 40, height: 40, borderRadius: radius.md,
    alignItems: 'center', justifyContent: 'center',
  },
  riderCallBtn: { backgroundColor: colors.primary },
  riderWaBtn: { backgroundColor: colors.whatsapp },

  riderNoteBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    marginTop: 12, padding: 12, borderRadius: radius.md,
    backgroundColor: colors.warningBg, borderWidth: 1, borderColor: colors.warningLine,
  },
  riderNoteText: { flex: 1, fontSize: 14, color: colors.warningText, lineHeight: 20 },

  riderItemsBox: {
    marginTop: 12, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: colors.surfaceTint, borderWidth: 1, borderColor: colors.line,
  },
  riderItemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  riderQtyPill: {
    minWidth: 28, height: 24, borderRadius: radius.sm, paddingHorizontal: 6,
    backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center',
  },
  riderQtyText: { fontSize: 12, fontWeight: '800', color: colors.primaryDark },
  riderItemName: { flex: 1, fontSize: 14, color: colors.textSecondary },
  riderItemPrice: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  riderTotalRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginTop: 8, paddingTop: 10,
    borderTopWidth: 1, borderTopColor: colors.line,
  },
  riderTotalLabel: { fontSize: 14, color: colors.textSecondary, fontWeight: '700' },
  riderTotalValue: { fontSize: 20, fontWeight: '800', color: colors.ink },

  riderFooterRow: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', gap: 8, marginTop: 14,
  },
  riderDateWrap: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  riderDate: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  riderReceivedWrap: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  riderReceivedLabel: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  riderReceivedValue: { fontSize: 16, fontWeight: '800', color: colors.muted },
  riderReceivedPaid: { color: colors.success },

  riderDoneRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginTop: 14, minHeight: 46, paddingHorizontal: 12, borderRadius: radius.md,
    backgroundColor: colors.successBg,
  },
  riderDoneText: { fontSize: 14, fontWeight: '800', color: colors.success },
  riderReceiptRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  riderReceiptBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  riderPrintBtn: {
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  riderPrintText: { fontSize: 13, fontWeight: '800', color: colors.primaryDark },
  riderShareBtn: { backgroundColor: colors.primary },
  riderShareText: { fontSize: 13, fontWeight: '800', color: colors.white },
  riderHistoryBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.infoBg,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  riderHistoryBtnText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  riderManageBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: colors.primary, height: 50, borderRadius: radius.md, marginTop: 14,
  },
  updateButtonText: {
    color: colors.white,
    fontWeight: '800',
    fontSize: 16,
  },
});
