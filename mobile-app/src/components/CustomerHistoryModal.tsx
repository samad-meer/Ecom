import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fontSize, pagePadding } from '../theme';
import { StatusPill, orderStatusTone, friendlyError } from './ui';
import { getRiderCustomerHistory, RiderCustomerHistory } from '../services/orderService';
import { canWhatsApp, customerHistoryMessage, openWhatsApp } from '../utils/whatsapp';

interface Props {
  visible: boolean;
  onClose: () => void;
  customerId: number | null | undefined;
  customerName: string;
  currentOrderId?: number;
  currentOrderTotal?: number | string;
  canWhatsAppCustomer?: boolean;
  onPermissionDenied?: () => void;
}

const fmtMoney = (v: number | string | null | undefined) =>
  `PKR ${Math.abs(Number(v ?? 0)).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;

export const CustomerHistoryModal: React.FC<Props> = ({
  visible,
  onClose,
  customerId,
  customerName,
  currentOrderId,
  currentOrderTotal,
  canWhatsAppCustomer = false,
  onPermissionDenied,
}) => {
  const [data, setData] = useState<RiderCustomerHistory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!customerId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getRiderCustomerHistory(customerId);
      setData(res);
    } catch (e: any) {
      const msg = String(e?.message || 'Could not load customer history.');
      setError(friendlyError(msg));
      if (/permission|disabled/i.test(msg)) {
        onPermissionDenied?.();
      }
    } finally {
      setLoading(false);
    }
  }, [customerId, onPermissionDenied]);

  useEffect(() => {
    if (visible && customerId) {
      void load();
    } else if (!visible) {
      setError(null);
    }
  }, [visible, customerId, load]);

  const prevBal = Number(data?.customer.remaining_previous_balance ?? 0);
  const onlineWaiting = Number(data?.customer.online_waiting ?? 0);
  const currTotal = Number(currentOrderTotal ?? 0);
  const totalWithCurrent = Math.max(0, prevBal + currTotal);

  const buildShareText = () => {
    if (!data) return '';
    return customerHistoryMessage({
      customerName: data.customer.name || customerName,
      customerCode: data.customer.customer_code,
      remainingPreviousBalance: data.customer.remaining_previous_balance,
      currentOrderId,
      currentOrderTotal,
      bottlesHeld: data.customer.bottles_held,
      recentOrders: data.recent_orders,
      recentPayments: data.recent_payments,
    });
  };

  const handleTellViaSheet = async () => {
    const text = buildShareText();
    if (!text) return;
    try {
      await Share.share({ message: text });
    } catch {
      // cancelled or unsupported
    }
  };

  const handleTellViaWhatsApp = () => {
    if (!data?.customer.phone_number) return;
    openWhatsApp(data.customer.phone_number, buildShareText());
  };

  const showWhatsApp =
    canWhatsAppCustomer && !!data?.customer.phone_number && canWhatsApp(data.customer.phone_number);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title} numberOfLines={1}>
                {data?.customer.name || customerName}
              </Text>
              <Text style={styles.subtitle}>
                Customer History &amp; Previous Balance
                {data?.customer.customer_code ? ` · ${data.customer.customer_code}` : ''}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close history">
              <Ionicons name="close" size={20} color={colors.ink} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.loadingText}>Loading customer orders &amp; balance...</Text>
            </View>
          ) : error ? (
            <View style={styles.centerBox}>
              <Ionicons name="lock-closed-outline" size={32} color={colors.danger} />
              <Text style={styles.errorTitle}>Unavailable</Text>
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={load}>
                <Text style={styles.retryText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : data ? (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
              {/* Remaining balance summary card */}
              <View
                style={[
                  styles.balanceCard,
                  prevBal > 0
                    ? styles.balanceDue
                    : prevBal < 0
                      ? styles.balanceCredit
                      : styles.balanceSettled,
                ]}
              >
                <Text style={styles.balanceLabel}>
                  {prevBal > 0
                    ? 'REMAINING PREVIOUS BALANCE (DUE)'
                    : prevBal < 0
                      ? 'PREVIOUS ACCOUNT CREDIT'
                      : 'PREVIOUS BALANCE'}
                </Text>
                <Text
                  style={[
                    styles.balanceAmount,
                    { color: prevBal > 0 ? colors.danger : prevBal < 0 ? colors.success : colors.ink },
                  ]}
                >
                  {prevBal === 0 ? 'Settled (PKR 0)' : fmtMoney(prevBal)}
                </Text>

                {currentOrderId != null && (
                  <View style={styles.calcBox}>
                    <View style={styles.calcRow}>
                      <Text style={styles.calcLabel}>Current Order #{currentOrderId}</Text>
                      <Text style={styles.calcVal}>{fmtMoney(currTotal)}</Text>
                    </View>
                    <View style={[styles.calcRow, styles.calcTotalRow]}>
                      <Text style={styles.calcTotalLabel}>Total Payable Together</Text>
                      <Text style={styles.calcTotalVal}>{fmtMoney(totalWithCurrent)}</Text>
                    </View>
                  </View>
                )}

                <View style={styles.metaStatsRow}>
                  <View style={styles.metaChip}>
                    <Ionicons name="water-outline" size={14} color={colors.primaryDark} />
                    <Text style={styles.metaChipText}>{data.customer.bottles_held} bottles held</Text>
                  </View>
                  <View style={styles.metaChip}>
                    <Ionicons name="receipt-outline" size={14} color={colors.primaryDark} />
                    <Text style={styles.metaChipText}>
                      {data.customer.delivered_orders}/{data.customer.total_orders} delivered
                    </Text>
                  </View>
                  {onlineWaiting > 0 && (
                    <View style={[styles.metaChip, { backgroundColor: colors.warningBg }]}>
                      <Ionicons name="time-outline" size={14} color={colors.warningText} />
                      <Text style={[styles.metaChipText, { color: colors.warningText }]}>
                        Online pending {fmtMoney(onlineWaiting)}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              {/* Share / Tell customer buttons */}
              <View style={styles.shareRow}>
                <TouchableOpacity style={styles.shareBtn} onPress={handleTellViaSheet} activeOpacity={0.85}>
                  <Ionicons name="share-social-outline" size={17} color={colors.white} />
                  <Text style={styles.shareBtnText}>Tell / Share Summary</Text>
                </TouchableOpacity>
                {showWhatsApp && (
                  <TouchableOpacity style={styles.waBtn} onPress={handleTellViaWhatsApp} activeOpacity={0.85}>
                    <Ionicons name="logo-whatsapp" size={18} color={colors.ink} />
                    <Text style={styles.waBtnText}>WhatsApp</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Recent orders with items and payments */}
              <Text style={styles.sectionTitle}>
                Recent Orders ({data.recent_orders.length})
              </Text>
              {data.recent_orders.length === 0 ? (
                <Text style={styles.emptySection}>No past orders found for this customer.</Text>
              ) : (
                data.recent_orders.map((o) => {
                  const dateLabel = new Date(o.created_at).toLocaleString('en-PK', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  });
                  const cashAmt = Number(o.cash_amount || 0);
                  const paymentSummary = o.is_paid
                    ? 'Paid Online'
                    : o.cash_received && cashAmt > 0
                      ? `Cash Paid: ${fmtMoney(cashAmt)}`
                      : 'Credit / Unpaid';
                  return (
                    <View key={o.id} style={styles.orderCard}>
                      <View style={styles.orderTop}>
                        <View>
                          <Text style={styles.orderId}>
                            Order #{o.id}{o.id === currentOrderId ? ' (Current)' : ''}
                          </Text>
                          <Text style={styles.orderDate}>{dateLabel}</Text>
                        </View>
                        <View style={styles.orderPills}>
                          <StatusPill label={o.delivery_status || o.status} tone={orderStatusTone(o.status)} />
                          <StatusPill
                            label={paymentSummary}
                            tone={o.is_paid || (o.cash_received && cashAmt > 0) ? 'success' : 'warning'}
                          />
                        </View>
                      </View>
                      <View style={styles.itemsList}>
                        {o.items.map((it) => (
                          <View key={it.id} style={styles.itemRow}>
                            <Text style={styles.itemName} numberOfLines={1}>
                              {it.quantity}× {it.product_name}
                            </Text>
                            <Text style={styles.itemPrice}>{fmtMoney(it.price)}</Text>
                          </View>
                        ))}
                      </View>
                      <View style={styles.orderTotalRow}>
                        <Text style={styles.orderTotalLabel}>Order Total</Text>
                        <Text style={styles.orderTotalVal}>{fmtMoney(o.total_price)}</Text>
                      </View>
                    </View>
                  );
                })
              )}

              {/* Recent payments */}
              {data.recent_payments.length > 0 && (
                <>
                  <Text style={[styles.sectionTitle, { marginTop: 14 }]}>
                    Recent Payments ({data.recent_payments.length})
                  </Text>
                  {data.recent_payments.map((p) => (
                    <View key={p.id} style={styles.paymentRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.paymentTitle}>
                          {p.entry_type_display || 'Payment'}
                          {p.receipt_number ? ` · ${p.receipt_number}` : ''}
                        </Text>
                        <Text style={styles.paymentSub}>
                          {p.entry_date}{p.description ? ` · ${p.description}` : ''}
                        </Text>
                      </View>
                      <Text style={styles.paymentAmount}>+{fmtMoney(p.amount)}</Text>
                    </View>
                  ))}
                </>
              )}
            </ScrollView>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(10,31,68,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: pagePadding,
    paddingTop: pagePadding,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  title: { fontSize: fontSize.lg, fontWeight: '800', color: colors.ink },
  subtitle: { fontSize: fontSize.xs, color: colors.muted, marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.lineSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerBox: { paddingVertical: 40, alignItems: 'center', gap: 10 },
  loadingText: { fontSize: fontSize.sm, color: colors.muted },
  errorTitle: { fontSize: fontSize.md, fontWeight: '800', color: colors.ink },
  errorText: { fontSize: fontSize.sm, color: colors.danger, textAlign: 'center' },
  retryBtn: {
    marginTop: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  retryText: { color: colors.white, fontWeight: '800', fontSize: fontSize.sm },
  scroll: { paddingTop: 14, paddingBottom: 24 },
  balanceCard: {
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
  },
  balanceDue: { backgroundColor: colors.dangerBg, borderColor: colors.dangerLine },
  balanceCredit: { backgroundColor: colors.successBg, borderColor: colors.success },
  balanceSettled: { backgroundColor: colors.surfaceTint, borderColor: colors.line },
  balanceLabel: { fontSize: 11, fontWeight: '800', color: colors.textSecondary, letterSpacing: 0.6 },
  balanceAmount: { fontSize: 26, fontWeight: '900', marginTop: 4 },
  calcBox: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(10,31,68,0.12)',
    gap: 4,
  },
  calcRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  calcLabel: { fontSize: 13, color: colors.textSecondary },
  calcVal: { fontSize: 13, fontWeight: '700', color: colors.ink },
  calcTotalRow: { marginTop: 2, paddingTop: 4, borderTopWidth: 1, borderTopColor: 'rgba(10,31,68,0.12)' },
  calcTotalLabel: { fontSize: 14, fontWeight: '800', color: colors.ink },
  calcTotalVal: { fontSize: 15, fontWeight: '900', color: colors.primaryDark },
  metaStatsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  metaChipText: { fontSize: 11.5, fontWeight: '700', color: colors.primaryDark },
  shareRow: { flexDirection: 'row', gap: 8, marginTop: 12, marginBottom: 14 },
  shareBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 12,
  },
  shareBtnText: { color: colors.white, fontWeight: '800', fontSize: 13 },
  waBtn: {
    minHeight: 42,
    borderRadius: radius.md,
    backgroundColor: colors.whatsapp,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  waBtnText: { color: colors.ink, fontWeight: '800', fontSize: 13 },
  sectionTitle: { fontSize: fontSize.md, fontWeight: '800', color: colors.ink, marginBottom: 8 },
  emptySection: { fontSize: fontSize.sm, color: colors.muted, marginBottom: 10 },
  orderCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceTint,
    padding: 12,
    marginBottom: 10,
  },
  orderTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  orderId: { fontSize: 14, fontWeight: '800', color: colors.ink },
  orderDate: { fontSize: 11.5, color: colors.muted, marginTop: 2 },
  orderPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, justifyContent: 'flex-end', maxWidth: '62%' },
  itemsList: {
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.lineSoft,
    gap: 2,
  },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  itemName: { flex: 1, fontSize: 12.5, color: colors.textSecondary },
  itemPrice: { fontSize: 12.5, fontWeight: '600', color: colors.ink },
  orderTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  orderTotalLabel: { fontSize: 12.5, fontWeight: '700', color: colors.textSecondary },
  orderTotalVal: { fontSize: 13.5, fontWeight: '800', color: colors.ink },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceTint,
    marginBottom: 8,
  },
  paymentTitle: { fontSize: 13, fontWeight: '700', color: colors.ink },
  paymentSub: { fontSize: 11.5, color: colors.muted, marginTop: 2 },
  paymentAmount: { fontSize: 14, fontWeight: '800', color: colors.success },
});
