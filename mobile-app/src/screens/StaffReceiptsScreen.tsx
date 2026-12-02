import React, { useCallback, useContext, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, card, pagePadding, fontSize } from '../theme';
import { LoadingScreen } from '../components/LoadingScreen';
import { EmptyState, ErrorState, StatusPill, orderStatusTone, friendlyError } from '../components/ui';
import { AuthContext } from '../context/AuthContext';
import { adminService, AdminOrder } from '../services/adminService';
import { printOrderReceipt, shareOrderReceipt } from '../services/documentService';
import { canWhatsApp, openWhatsApp, orderReceiptMessage } from '../utils/whatsapp';

/** Scoped Receipts portal for non-admin staff accounts holding print/share receipt permissions. */
export const StaffReceiptsScreen: React.FC = () => {
  const { user, refreshProfile } = useContext(AuthContext);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false, q = search) => {
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      await refreshProfile();
      const rows = await adminService.getStaffOrders(
        q.trim() ? { search: q.trim() } : {},
      );
      setOrders(rows);
    } catch (e: any) {
      setError(friendlyError(e?.message || 'Could not load receipts.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [refreshProfile, search]);

  useFocusEffect(
    useCallback(() => {
      void load(orders.length > 0);
    }, [load])
  );

  const hasPrintRight = !!user?.can_print_receipt;
  const hasShareRight = !!user?.can_share_receipt;
  const hasAnyRight = hasPrintRight || hasShareRight;

  const renderOrder = ({ item }: { item: AdminOrder }) => {
    const canPrint = item.receipt_permissions?.can_print_receipt ?? hasPrintRight;
    const canShare = item.receipt_permissions?.can_share_receipt ?? hasShareRight;
    const dateLabel = new Date(item.created_at).toLocaleString('en-PK', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });

    return (
      <View style={styles.orderCard}>
        <View style={styles.orderTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.orderId}>Order #{item.id}</Text>
            <Text style={styles.orderMeta}>{dateLabel}</Text>
          </View>
          <View style={styles.pillRow}>
            <StatusPill label={item.status} tone={orderStatusTone(item.status)} />
            <StatusPill
              label={item.is_paid ? 'Paid' : 'Unpaid'}
              tone={item.is_paid ? 'success' : 'warning'}
            />
          </View>
        </View>

        <Text style={styles.customerName} numberOfLines={1}>
          {item.customer_name || item.guest_name || 'Customer'}
        </Text>
        {!!item.shipping_address && (
          <Text style={styles.addressText} numberOfLines={2}>
            {item.shipping_address}
          </Text>
        )}

        <View style={styles.itemsBox}>
          {item.items.map((it) => (
            <View key={it.id} style={styles.itemRow}>
              <Text style={styles.itemName} numberOfLines={1}>
                {it.quantity}× {it.product_details?.name || 'Item'}
              </Text>
              <Text style={styles.itemPrice}>
                PKR {Number(it.price).toLocaleString('en-PK')}
              </Text>
            </View>
          ))}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue}>
              PKR {Number(item.total_price).toLocaleString('en-PK')}
            </Text>
          </View>
        </View>

        {(canPrint || canShare) && (
          <View style={styles.actionRow}>
            {canPrint && (
              <TouchableOpacity
                style={[styles.btn, styles.printBtn, busyKey !== null && { opacity: 0.6 }]}
                disabled={busyKey !== null}
                onPress={async () => {
                  setBusyKey(`print-${item.id}`);
                  try { await printOrderReceipt(item.id); }
                  finally { setBusyKey(null); }
                }}
              >
                {busyKey === `print-${item.id}` ? (
                  <ActivityIndicator size="small" color={colors.primaryDark} />
                ) : (
                  <Ionicons name="print-outline" size={17} color={colors.primaryDark} />
                )}
                <Text style={styles.printText}>Print</Text>
              </TouchableOpacity>
            )}

            {canShare && (
              <TouchableOpacity
                style={[styles.btn, styles.shareBtn, busyKey !== null && { opacity: 0.6 }]}
                disabled={busyKey !== null}
                onPress={async () => {
                  setBusyKey(`share-${item.id}`);
                  try { await shareOrderReceipt(item.id); }
                  finally { setBusyKey(null); }
                }}
              >
                {busyKey === `share-${item.id}` ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Ionicons name="share-social-outline" size={17} color={colors.white} />
                )}
                <Text style={styles.shareText}>Share PDF</Text>
              </TouchableOpacity>
            )}

            {canShare && canWhatsApp(item.customer_phone || item.guest_phone) && (
              <TouchableOpacity
                style={styles.waBtn}
                onPress={() =>
                  openWhatsApp(
                    item.customer_phone || item.guest_phone,
                    orderReceiptMessage({
                      customerName: item.customer_name || item.guest_name || 'Customer',
                      orderId: item.id,
                      items: item.items,
                      orderTotal: item.total_price,
                      isPaid: item.is_paid,
                      cashReceived: item.cash_received,
                      cashAmount: item.cash_amount,
                      shippingAddress: item.shipping_address,
                    }),
                  )
                }
                accessibilityLabel={`WhatsApp receipt for order #${item.id}`}
              >
                <Ionicons name="logo-whatsapp" size={18} color={colors.ink} />
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.permHeader}>
        <StatusPill
          label={hasPrintRight ? 'Print: Allowed' : 'Print: Off'}
          tone={hasPrintRight ? 'info' : 'neutral'}
          icon="print-outline"
        />
        <StatusPill
          label={hasShareRight ? 'Share: Allowed' : 'Share: Off'}
          tone={hasShareRight ? 'success' : 'neutral'}
          icon="share-social-outline"
        />
      </View>

      <View style={styles.searchBar}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search order #, customer, phone..."
          placeholderTextColor={colors.muted}
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={() => void load(true, search)}
          returnKeyType="search"
        />
        {search.length > 0 && (
          <TouchableOpacity
            onPress={() => {
              setSearch('');
              void load(true, '');
            }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </TouchableOpacity>
        )}
      </View>

      {!hasAnyRight ? (
        <View style={styles.emptyWrap}>
          <EmptyState
            icon="lock-closed-outline"
            title="Receipt access is disabled"
            text="Ask an administrator to grant Print Receipt or Share Receipt permissions for your account."
          />
          <TouchableOpacity style={styles.refreshPermBtn} onPress={() => void load(false)}>
            <Ionicons name="refresh" size={16} color={colors.white} />
            <Text style={styles.refreshPermText}>Refresh Permissions</Text>
          </TouchableOpacity>
        </View>
      ) : loading ? (
        <LoadingScreen message="Loading receipts..." />
      ) : error && orders.length === 0 ? (
        <ErrorState
          title="Could not load receipts"
          message={error}
          onRetry={() => void load(false)}
        />
      ) : (
        <>
          {error ? (
            <TouchableOpacity style={styles.inlineErrorBox} onPress={() => void load(true)}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
              <Text style={styles.inlineErrorText} numberOfLines={2}>
                {error} (Tap to retry)
              </Text>
            </TouchableOpacity>
          ) : null}
          <FlatList
            data={orders}
            keyExtractor={(o) => String(o.id)}
            renderItem={renderOrder}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void load(true);
                }}
                colors={[colors.primary]}
                tintColor={colors.primary}
              />
            }
            ListEmptyComponent={
              <EmptyState
                icon="receipt-outline"
                title="No matching orders"
                text="Try clearing your search or pull down to refresh."
              />
            }
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
          />
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  permHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: pagePadding,
    paddingTop: 12,
    paddingBottom: 8,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: pagePadding,
    marginBottom: 8,
    paddingHorizontal: 12,
    height: 44,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
  },
  searchInput: { flex: 1, fontSize: fontSize.sm, color: colors.ink },
  list: { padding: pagePadding, paddingBottom: 110, gap: 12 },
  orderCard: { ...card, padding: 14 },
  orderTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 6 },
  orderId: { fontSize: fontSize.md, fontWeight: '800', color: colors.ink },
  orderMeta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' },
  customerName: { fontSize: fontSize.sm, fontWeight: '700', color: colors.ink },
  addressText: { fontSize: 12.5, color: colors.textSecondary, marginTop: 2, lineHeight: 17 },
  itemsBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.lineSoft,
  },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  itemName: { flex: 1, fontSize: 13, color: colors.textSecondary, marginRight: 8 },
  itemPrice: { fontSize: 13, fontWeight: '600', color: colors.ink },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  totalLabel: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  totalValue: { fontSize: 15, fontWeight: '800', color: colors.ink },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  btn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  printBtn: {
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  printText: { fontSize: 13, fontWeight: '800', color: colors.primaryDark },
  shareBtn: { backgroundColor: colors.primary },
  shareText: { fontSize: 13, fontWeight: '800', color: colors.white },
  waBtn: {
    width: 44,
    minHeight: 42,
    borderRadius: radius.md,
    backgroundColor: colors.whatsapp,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: pagePadding,
  },
  refreshPermBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: radius.pill,
    marginTop: 4,
  },
  refreshPermText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '800',
  },
  inlineErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: pagePadding,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerLine,
  },
  inlineErrorText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.danger,
  },
});
