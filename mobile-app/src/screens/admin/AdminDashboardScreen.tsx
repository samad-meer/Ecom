import { colors, radius, shadow } from '../../theme';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { LoadingScreen } from '../../components/LoadingScreen';
import { ErrorState, friendlyError } from '../../components/ui';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { useRefetchOnFocus } from '../../hooks/useRefetchOnFocus';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { adminService, AdminSummary } from '../../services/adminService';
import { RootStackParamList } from '../../types/navigation';
import { RangeKey, RANGES, describeRange, parseIsoDate, rangeToDates, isoDate } from '../../utils/dateRange';
import { CalendarModal } from '../../components/CalendarModal';

type Nav = NativeStackNavigationProp<RootStackParamList>;

interface StatusTileProps {
  label: string;
  value: number;
  icon: keyof typeof Ionicons.glyphMap;
  accent: string;
  tint: string;
  subtitle?: string;
  featured?: boolean;
  onPress?: () => void;
}

function StatusTile({
  label, value, icon, accent, tint, subtitle, featured, onPress,
}: StatusTileProps) {
  return (
    <TouchableOpacity
      style={[
        featured ? styles.featuredTile : styles.statusTile,
        !featured && { borderLeftWidth: 3.5, borderLeftColor: accent },
      ]}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={onPress ? 0.78 : 1}
    >
      <View style={styles.tileTopRow}>
        <View style={[styles.tileIconWrap, { backgroundColor: tint }]}>
          <Ionicons name={icon} size={18} color={accent} />
        </View>
        {onPress ? (
          <View style={styles.tileArrowPill}>
            <Ionicons name="chevron-forward" size={14} color={colors.muted} />
          </View>
        ) : null}
      </View>
      <Text style={featured ? styles.featuredValue : styles.tileValue} numberOfLines={1}>
        {value.toLocaleString('en-PK')}
      </Text>
      <View style={styles.tileBottomRow}>
        <Text style={styles.tileLabel} numberOfLines={1}>{label}</Text>
        {subtitle ? (
          <Text style={[styles.tileShare, { color: accent }]} numberOfLines={1}>{subtitle}</Text>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

export const AdminDashboardScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  // Online payments waiting for the office. Null until known, and stays null for
  // staff who may not see the ledger, so the tile simply does not appear.
  const [claims, setClaims] = useState<{ count: number; total: string | number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [range, setRange] = useState<RangeKey>('today');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [calendarTarget, setCalendarTarget] = useState<'from' | 'to' | null>(null);

  const customError = useMemo(() => {
    if (range !== 'custom') return '';
    if (!customFrom.trim() || !customTo.trim()) return '';
    const from = parseIsoDate(customFrom);
    const to = parseIsoDate(customTo);
    if (!from) return 'Start date must look like YYYY-MM-DD.';
    if (!to) return 'End date must look like YYYY-MM-DD.';
    if (from > to) return 'Start date is after the end date.';
    return '';
  }, [range, customFrom, customTo]);

  const customReady =
    !!customFrom.trim() && !!customTo.trim() && !customError;

  const { from, to } = useMemo(() => {
    if (range !== 'custom') return rangeToDates(range);
    return customReady
      ? { from: customFrom.trim(), to: customTo.trim() }
      : { from: '', to: '' };
  }, [range, customReady, customFrom, customTo]);

  const awaitingDates = range === 'custom' && !customReady;

  const load = useCallback(async () => {
    if (awaitingDates) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setError(null);
    const params = { date_from: from || undefined, date_to: to || undefined };
    // The figures as they were last time, at once; the fresh ones replace them.
    const saved = adminService.peekSummary(params);
    if (saved) {
      setSummary(saved);
      setLoading(false);
    }
    // Both requests at once. They used to run one after the other, which added
    // a whole extra round trip to every dashboard open.
    const [summaryResult, claimsResult] = await Promise.allSettled([
      adminService.getSummary(params),
      adminService.getPaymentClaims({ status: 'waiting', limit: 1 }),
    ]);
    if (summaryResult.status === 'fulfilled') {
      setSummary(summaryResult.value);
    } else {
      const e: any = summaryResult.reason;
      console.error('Dashboard load error:', e);
      setError(e?.message || 'Could not load the dashboard.');
    }
    setClaims(claimsResult.status === 'fulfilled'
      ? { count: claimsResult.value.count, total: claimsResult.value.total_amount }
      : null);
    setLoading(false);
    setRefreshing(false);
  }, [awaitingDates, from, to]);

  useEffect(() => { load(); }, [load]);
  useRefetchOnFocus(() => load());

  const onRefresh = () => { setRefreshing(true); load(); };

  if (loading) {
    return <LoadingScreen message="Loading dashboard…" />;
  }

  const retry = () => { setRefreshing(true); load(); };
  const showStats = !(error && !summary);
  const todayLabel = new Date().toLocaleDateString('en-PK', { weekday: 'short', day: 'numeric', month: 'short' });
  const rangeLabel = RANGES.find(r => r.key === range)?.label ?? 'Period';
  const periodDates = awaitingDates ? '' : describeRange(range, { from, to });
  const periodCaption = awaitingDates
    ? `${rangeLabel} · pick both dates`
    : `${rangeLabel}${periodDates ? ` · ${periodDates}` : ''}`;

  const totalOrders = summary?.total ?? 0;
  const totalRevenue = summary?.revenue ?? 0;
  const deliveredOrders = summary?.delivered ?? 0;
  const pendingOrders = summary?.pending ?? 0;
  const processingOrders = summary?.processing ?? 0;
  const shippedOrders = summary?.shipped ?? 0;
  const cancelledOrders = summary?.cancelled ?? 0;
  const paidOrders = summary?.paid_count ?? 0;
  const unpaidOrders = summary?.unpaid_count ?? 0;

  const fulfillmentPct = totalOrders > 0 ? Math.round((deliveredOrders / totalOrders) * 100) : 0;
  const avgOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;
  const paidTotal = paidOrders + unpaidOrders;
  const paidPct = paidTotal > 0 ? Math.round((paidOrders / paidTotal) * 100) : 0;

  const navigateOrders = (extra: Record<string, unknown> = {}) => {
    (navigation as any).navigate('AdminTabs', {
      screen: 'AdminOrders',
      params: {
        initialStatus: 'All',
        initialDateFrom: from || undefined,
        initialDateTo: to || undefined,
        ...extra,
      },
    });
  };

  return (
    <KeyboardAwareScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          colors={[colors.primary]}
          tintColor={colors.primary}
        />
      }
    >
      {/* Top Bar */}
      <View style={styles.header}>
        <View style={styles.headerText}>
          <View style={styles.eyebrowRow}>
            <View style={styles.liveDot} />
            <Text style={styles.eyebrowText}>OPERATIONS OVERVIEW</Text>
          </View>
          <Text style={styles.name} numberOfLines={1}>Business Pulse</Text>
        </View>
        <View style={styles.headerBadge}>
          <Ionicons name="calendar-outline" size={14} color={colors.primary} />
          <Text style={styles.headerBadgeText}>{todayLabel}</Text>
        </View>
      </View>

      {error && (
        summary ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={20} color={colors.danger} />
            <Text style={styles.errorBannerText}>{friendlyError(error)}</Text>
            <TouchableOpacity onPress={retry} accessibilityLabel="Try again">
              <Text style={styles.errorBannerRetry}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ErrorState title="Could not load the dashboard" message={error} onRetry={retry} />
        )
      )}

      {/* Online payments verification banner */}
      {claims && (
        <TouchableOpacity
          style={[styles.needsCard, claims.count === 0 && styles.needsCardCalm]}
          onPress={() => navigation.navigate('AdminPaymentClaims')}
          activeOpacity={0.85}
          accessibilityLabel={claims.count > 0 ? `${claims.count} online payments waiting. Review` : 'Online payments. All checked'}
        >
          <View style={[styles.needsIconBox, claims.count === 0 && styles.needsIconBoxCalm]}>
            <Ionicons
              name={claims.count > 0 ? 'wallet' : 'checkmark-done'}
              size={22}
              color={claims.count > 0 ? colors.sun : colors.success}
            />
          </View>
          <View style={styles.needsText}>
            <Text style={[styles.needsLabel, claims.count === 0 && { color: colors.mintText }]}>
              {claims.count > 0 ? 'ONLINE PAYMENTS WAITING' : 'ONLINE PAYMENTS'}
            </Text>
            {claims.count > 0 ? (
              <Text style={styles.needsValue}>
                {claims.count}
                <Text style={styles.needsAmount}>
                  {'  ·  '}PKR {Number(claims.total).toLocaleString('en-PK', { maximumFractionDigits: 0 })}
                </Text>
              </Text>
            ) : (
              <Text style={[styles.needsValue, { fontSize: 19 }]}>All verified &amp; settled</Text>
            )}
          </View>
          <View style={[styles.needsButton, claims.count === 0 && styles.needsButtonCalm]}>
            <Text style={[styles.needsButtonText, claims.count === 0 && { color: colors.mintText }]}>
              {claims.count > 0 ? 'Review' : 'History'}
            </Text>
            <Ionicons name="arrow-forward" size={14} color={claims.count > 0 ? colors.sun : colors.mintText} />
          </View>
        </TouchableOpacity>
      )}

      {/* Segmented Period Filter */}
      <View style={styles.segmentedWrap}>
        {RANGES.map(r => {
          const active = range === r.key;
          return (
            <TouchableOpacity
              key={r.key}
              style={[styles.segmentChip, active && styles.segmentChipActive]}
              onPress={() => {
                setRange(r.key);
                if (r.key === 'custom' && !customFrom) {
                  setCalendarTarget('from');
                }
              }}
              activeOpacity={0.8}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]} numberOfLines={1}>
                {r.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {range === 'custom' && (
        <View style={styles.customBlock}>
          <View style={styles.customRow}>
            <TouchableOpacity
              style={[styles.customDateField, !!customError && styles.customInputInvalid]}
              onPress={() => setCalendarTarget('from')}
              activeOpacity={0.7}
              accessibilityLabel="Select start date"
            >
              <Ionicons name="calendar" size={16} color={colors.primary} />
              <Text
                style={[styles.customDateText, !customFrom && styles.customDatePlaceholder]}
                numberOfLines={1}
              >
                {customFrom || 'Start Date'}
              </Text>
              {customFrom ? (
                <TouchableOpacity
                  onPress={(e) => {
                    e.stopPropagation();
                    setCustomFrom('');
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Clear start date"
                >
                  <Ionicons name="close-circle" size={16} color={colors.muted} />
                </TouchableOpacity>
              ) : null}
            </TouchableOpacity>

            <Ionicons name="arrow-forward" size={16} color={colors.primary} />

            <TouchableOpacity
              style={[styles.customDateField, !!customError && styles.customInputInvalid]}
              onPress={() => setCalendarTarget('to')}
              activeOpacity={0.7}
              accessibilityLabel="Select end date"
            >
              <Ionicons name="calendar" size={16} color={colors.primary} />
              <Text
                style={[styles.customDateText, !customTo && styles.customDatePlaceholder]}
                numberOfLines={1}
              >
                {customTo || 'End Date'}
              </Text>
              {customTo ? (
                <TouchableOpacity
                  onPress={(e) => {
                    e.stopPropagation();
                    setCustomTo('');
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Clear end date"
                >
                  <Ionicons name="close-circle" size={16} color={colors.muted} />
                </TouchableOpacity>
              ) : null}
            </TouchableOpacity>
          </View>
          {customError ? (
            <Text style={styles.customError}>{customError}</Text>
          ) : awaitingDates ? (
            <Text style={styles.customHint}>Tap each box above to open the calendar and choose dates.</Text>
          ) : null}
        </View>
      )}

      {showStats && (
        <>
          {/* Dark Navy Executive Revenue & Orders Hero */}
          <View style={styles.heroCard}>
            <View style={styles.heroGlowBlue} pointerEvents="none" />
            <View style={styles.heroGlowCyan} pointerEvents="none" />
            <View style={styles.heroGlowGold} pointerEvents="none" />

            <View style={styles.heroTopRow}>
              <View style={styles.heroPeriodPill}>
                <View style={styles.heroPeriodDot} />
                <Text style={styles.heroPeriodText} numberOfLines={1}>{periodCaption}</Text>
              </View>
              <TouchableOpacity
                style={styles.heroLinkBtn}
                onPress={() => navigateOrders({ initialStatus: 'All' })}
                activeOpacity={0.8}
              >
                <Text style={styles.heroLinkText}>Orders</Text>
                <Ionicons name="arrow-forward" size={13} color={colors.sun} />
              </TouchableOpacity>
            </View>

            <Text style={styles.heroRevenueLabel}>TOTAL PERIOD REVENUE</Text>
            <Text style={styles.heroRevenueValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
              PKR {totalRevenue.toLocaleString('en-PK')}
            </Text>

            {/* 3-metric executive KPI dock inside hero */}
            <View style={styles.heroMetricsDock}>
              <TouchableOpacity
                style={styles.heroMetricItem}
                activeOpacity={0.8}
                onPress={() => navigateOrders({ initialStatus: 'All' })}
              >
                <Text style={styles.heroMetricVal} numberOfLines={1}>{totalOrders}</Text>
                <Text style={styles.heroMetricLbl}>Total Orders</Text>
              </TouchableOpacity>

              <View style={styles.heroMetricDivider} />

              <View style={styles.heroMetricItem}>
                <Text style={styles.heroMetricVal} numberOfLines={1}>
                  {totalOrders > 0 ? `${fulfillmentPct}%` : '—'}
                </Text>
                <Text style={styles.heroMetricLbl}>Delivered</Text>
              </View>

              <View style={styles.heroMetricDivider} />

              <View style={styles.heroMetricItem}>
                <Text style={styles.heroMetricVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                  {totalOrders > 0 ? `PKR ${avgOrderValue.toLocaleString('en-PK')}` : '—'}
                </Text>
                <Text style={styles.heroMetricLbl}>Avg Ticket</Text>
              </View>
            </View>
          </View>

          {/* Today snapshot comparison strip when zoomed out */}
          {range !== 'today' && (
            <TouchableOpacity
              style={styles.todayStrip}
              activeOpacity={0.8}
              onPress={() => {
                const today = isoDate(new Date());
                (navigation as any).navigate('AdminTabs', {
                  screen: 'AdminOrders',
                  params: { initialStatus: 'All', initialDateFrom: today, initialDateTo: today },
                });
              }}
            >
              <View style={styles.todayStripBadge}>
                <Ionicons name="today-outline" size={15} color={colors.primary} />
              </View>
              <Text style={styles.todayStripText} numberOfLines={1}>
                Today: <Text style={styles.todayStripBold}>{summary?.today_orders ?? 0} orders</Text> · PKR{' '}
                {(summary?.today_revenue ?? 0).toLocaleString('en-PK')}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.primary} />
            </TouchableOpacity>
          )}

          {/* Order Status Pipeline & Breakdown */}
          <View style={styles.sectionHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Order Pipeline</Text>
              <Text style={styles.sectionCaption}>Orders within {periodCaption}</Text>
            </View>
            <View style={styles.rateBadge}>
              <Ionicons name="checkmark-done-circle-outline" size={14} color={colors.success} />
              <Text style={styles.rateBadgeText}>
                {totalOrders > 0 ? `${fulfillmentPct}% fulfilled` : 'No orders'}
              </Text>
            </View>
          </View>

          {/* Visual multi-segment pipeline bar */}
          <View style={styles.pipelineBarCard}>
            <View style={styles.pipelineTrack}>
              {totalOrders > 0 ? (
                <>
                  {deliveredOrders > 0 && (
                    <View style={[styles.pipelineSeg, { flex: deliveredOrders, backgroundColor: colors.success }]} />
                  )}
                  {shippedOrders > 0 && (
                    <View style={[styles.pipelineSeg, { flex: shippedOrders, backgroundColor: colors.info }]} />
                  )}
                  {processingOrders > 0 && (
                    <View style={[styles.pipelineSeg, { flex: processingOrders, backgroundColor: colors.primary }]} />
                  )}
                  {pendingOrders > 0 && (
                    <View style={[styles.pipelineSeg, { flex: pendingOrders, backgroundColor: colors.warning }]} />
                  )}
                  {cancelledOrders > 0 && (
                    <View style={[styles.pipelineSeg, { flex: cancelledOrders, backgroundColor: colors.danger }]} />
                  )}
                </>
              ) : (
                <View style={[styles.pipelineSeg, { flex: 1, backgroundColor: colors.lineSoft }]} />
              )}
            </View>
          </View>

          {/* Top Highlight Row: Total & Delivered */}
          <View style={styles.featuredRow}>
            <StatusTile
              featured
              label="Total Orders"
              value={totalOrders}
              subtitle="100%"
              icon="layers"
              accent={colors.primary}
              tint={colors.primaryTint}
              onPress={() => navigateOrders({ initialStatus: 'All' })}
            />
            <StatusTile
              featured
              label="Delivered"
              value={deliveredOrders}
              subtitle={totalOrders > 0 ? `${fulfillmentPct}%` : undefined}
              icon="checkmark-circle"
              accent={colors.success}
              tint={colors.successBg}
              onPress={() => navigateOrders({ initialStatus: 'Delivered' })}
            />
          </View>

          {/* 2x2 Status Grid: Pending, Processing, Shipped, Cancelled */}
          <View style={styles.statusGrid2Col}>
            <StatusTile
              label="Pending"
              value={pendingOrders}
              icon="time"
              accent={colors.warning}
              tint={colors.warningBg}
              onPress={() => navigateOrders({ initialStatus: 'Pending' })}
            />
            <StatusTile
              label="Processing"
              value={processingOrders}
              icon="sync"
              accent={colors.primaryDark}
              tint={colors.primaryTint}
              onPress={() => navigateOrders({ initialStatus: 'Processing' })}
            />
            <StatusTile
              label="Shipped"
              value={shippedOrders}
              icon="car"
              accent={colors.info}
              tint={colors.infoBg}
              onPress={() => navigateOrders({ initialStatus: 'Shipped' })}
            />
            <StatusTile
              label="Cancelled"
              value={cancelledOrders}
              icon="close-circle"
              accent={colors.danger}
              tint={colors.dangerBg}
              onPress={() => navigateOrders({ initialStatus: 'Cancelled' })}
            />
          </View>

          {/* Payment Collection Card */}
          <View style={styles.sectionHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Payment Collection</Text>
              <Text style={styles.sectionCaption}>Settlement split within {periodCaption}</Text>
            </View>
            {paidTotal > 0 && (
              <View style={[styles.rateBadge, { backgroundColor: colors.primaryTint }]}>
                <Text style={[styles.rateBadgeText, { color: colors.primaryDark }]}>
                  {paidPct}% paid
                </Text>
              </View>
            )}
          </View>

          <View style={styles.paymentsCard}>
            {/* Split bar */}
            <View style={styles.paymentBarTrack}>
              {paidTotal > 0 ? (
                <>
                  {paidOrders > 0 && (
                    <View style={[styles.pipelineSeg, { flex: paidOrders, backgroundColor: colors.success }]} />
                  )}
                  {unpaidOrders > 0 && (
                    <View style={[styles.pipelineSeg, { flex: unpaidOrders, backgroundColor: colors.danger }]} />
                  )}
                </>
              ) : (
                <View style={[styles.pipelineSeg, { flex: 1, backgroundColor: colors.lineSoft }]} />
              )}
            </View>

            <View style={styles.paymentSplitRow}>
              <TouchableOpacity
                style={[styles.paymentHalfCard, styles.paymentPaidCard]}
                activeOpacity={0.8}
                onPress={() => navigateOrders({ initialStatus: 'All', initialPaid: true })}
              >
                <View style={styles.paymentTopRow}>
                  <View style={[styles.tileIconWrap, { backgroundColor: colors.white }]}>
                    <Ionicons name="card" size={18} color={colors.success} />
                  </View>
                  <Ionicons name="chevron-forward" size={15} color={colors.success} />
                </View>
                <Text style={[styles.paymentCount, { color: colors.success }]}>
                  {paidOrders.toLocaleString('en-PK')}
                </Text>
                <Text style={styles.paymentLabel}>Paid Orders</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.paymentHalfCard, styles.paymentUnpaidCard]}
                activeOpacity={0.8}
                onPress={() => navigateOrders({ initialStatus: 'All', initialPaid: false })}
              >
                <View style={styles.paymentTopRow}>
                  <View style={[styles.tileIconWrap, { backgroundColor: colors.white }]}>
                    <Ionicons name="alert-circle" size={18} color={colors.danger} />
                  </View>
                  <Ionicons name="chevron-forward" size={15} color={colors.danger} />
                </View>
                <Text style={[styles.paymentCount, { color: colors.danger }]}>
                  {unpaidOrders.toLocaleString('en-PK')}
                </Text>
                <Text style={styles.paymentLabel}>Unpaid Orders</Text>
              </TouchableOpacity>
            </View>
          </View>
        </>
      )}

      {/* Quick Actions Command Dock */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>Quick Actions</Text>
      </View>
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.actionBtn, styles.actionBtnPrimary]}
          activeOpacity={0.82}
          onPress={() => navigation.navigate('AdminCreateOrder')}
        >
          <View style={[styles.actionIconBox, { backgroundColor: colors.primary }]}>
            <Ionicons name="add" size={22} color={colors.white} />
          </View>
          <Text style={styles.actionLabel}>New Order</Text>
          <Text style={styles.actionSub}>Create bill</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionBtn}
          activeOpacity={0.82}
          onPress={() => (navigation as any).navigate('AdminTabs', { screen: 'AdminOrders' })}
        >
          <View style={[styles.actionIconBox, { backgroundColor: colors.primaryTint }]}>
            <Ionicons name="receipt-outline" size={20} color={colors.primaryDark} />
          </View>
          <Text style={styles.actionLabel}>All Orders</Text>
          <Text style={styles.actionSub}>Track queue</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionBtn}
          activeOpacity={0.82}
          onPress={() => (navigation as any).navigate('AdminTabs', { screen: 'AdminCustomers' })}
        >
          <View style={[styles.actionIconBox, { backgroundColor: colors.warningBg }]}>
            <Ionicons name="people-outline" size={20} color={colors.warning} />
          </View>
          <Text style={styles.actionLabel}>Customers</Text>
          <Text style={styles.actionSub}>Balances</Text>
        </TouchableOpacity>
      </View>

      <View style={{ height: 32 }} />

      <CalendarModal
        visible={calendarTarget !== null}
        onClose={() => setCalendarTarget(null)}
        title={calendarTarget === 'from' ? 'Select Start Date' : 'Select End Date'}
        selectedDate={calendarTarget === 'from' ? customFrom : customTo}
        minDate={calendarTarget === 'to' && customFrom ? customFrom : undefined}
        onSelectDate={(date) => {
          if (calendarTarget === 'from') {
            setCustomFrom(date);
            if (!customTo || customTo < date) {
              setCustomTo(date);
            }
          } else if (calendarTarget === 'to') {
            setCustomTo(date);
          }
        }}
      />
    </KeyboardAwareScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
  },
  headerText: { flex: 1, minWidth: 0 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  liveDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.success },
  eyebrowText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1, color: colors.muted },
  name: { fontSize: 21, fontWeight: '900', color: colors.ink, letterSpacing: -0.3 },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    ...shadow.card,
  },
  headerBadgeText: { fontSize: 12.5, fontWeight: '800', color: colors.ink },

  errorBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, marginBottom: 12, padding: 14,
    backgroundColor: colors.dangerBg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.dangerLine,
  },
  errorBannerText: { flex: 1, fontSize: 13.5, color: colors.ink, lineHeight: 19 },
  errorBannerRetry: { fontSize: 14, fontWeight: '800', color: colors.primary, paddingHorizontal: 4 },

  needsCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    marginHorizontal: 16, marginBottom: 14, padding: 14,
    backgroundColor: colors.sun, borderRadius: 20,
    borderWidth: 1, borderColor: '#F3BE22',
    ...shadow.card,
  },
  needsCardCalm: {
    backgroundColor: colors.mint,
    borderColor: '#A9E2C8',
  },
  needsIconBox: {
    width: 44, height: 44, borderRadius: 14,
    backgroundColor: colors.ink,
    alignItems: 'center', justifyContent: 'center',
  },
  needsIconBoxCalm: {
    backgroundColor: colors.white,
  },
  needsText: { flex: 1, minWidth: 0 },
  needsLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.9, color: colors.ink },
  needsValue: { fontSize: 22, fontWeight: '900', color: colors.ink, marginTop: 2, letterSpacing: -0.3 },
  needsAmount: { fontSize: 14.5, fontWeight: '800' },
  needsButton: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: colors.ink, paddingHorizontal: 13, height: 38, borderRadius: 12,
  },
  needsButtonCalm: { backgroundColor: colors.white },
  needsButtonText: { color: colors.sun, fontSize: 13, fontWeight: '800' },

  // ── Segmented Period Bar ──────────────────────────────────────────────────
  segmentedWrap: {
    flexDirection: 'row',
    marginHorizontal: 16,
    padding: 4,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow.card,
  },
  segmentChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  segmentChipActive: {
    backgroundColor: colors.ink,
  },
  segmentText: { fontSize: 12, fontWeight: '700', color: colors.muted },
  segmentTextActive: { color: colors.white, fontWeight: '800' },

  customBlock: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 2,
  },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  customDateField: {
    flex: 1,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    ...shadow.card,
  },
  customDateText: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.ink },
  customDatePlaceholder: { fontWeight: '500', color: colors.muted },
  customInputInvalid: { borderColor: colors.danger, backgroundColor: colors.dangerBg },
  customError: { fontSize: 12, color: colors.danger, marginTop: 6 },
  customHint: { fontSize: 12, color: colors.muted, marginTop: 6 },

  // ── Executive Navy Revenue Hero ───────────────────────────────────────────
  heroCard: {
    backgroundColor: colors.ink,
    marginHorizontal: 16,
    borderRadius: 24,
    padding: 18,
    marginTop: 14,
    marginBottom: 16,
    overflow: 'hidden',
    ...shadow.float,
  },
  heroGlowBlue: {
    position: 'absolute', width: 220, height: 220, borderRadius: 110,
    backgroundColor: 'rgba(31, 111, 235, 0.35)',
    top: -90, right: -60,
  },
  heroGlowCyan: {
    position: 'absolute', width: 140, height: 140, borderRadius: 70,
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    bottom: -55, left: -35,
  },
  heroGlowGold: {
    position: 'absolute', width: 70, height: 70, borderRadius: 35,
    backgroundColor: 'rgba(255, 210, 63, 0.12)',
    top: 12, left: -24,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 14,
  },
  heroPeriodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  heroPeriodDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#38BDF8' },
  heroPeriodText: { fontSize: 11.5, fontWeight: '700', color: colors.white, flexShrink: 1 },
  heroLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,210,63,0.14)',
  },
  heroLinkText: { fontSize: 11.5, fontWeight: '800', color: colors.sun },
  heroRevenueLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: 'rgba(185, 212, 255, 0.85)',
  },
  heroRevenueValue: {
    fontSize: 33,
    fontWeight: '900',
    color: colors.white,
    letterSpacing: -0.8,
    marginTop: 2,
    marginBottom: 16,
    fontVariant: ['tabular-nums'],
  },
  heroMetricsDock: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: 16,
    paddingVertical: 11,
  },
  heroMetricItem: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  heroMetricVal: {
    fontSize: 17,
    fontWeight: '900',
    color: colors.white,
    fontVariant: ['tabular-nums'],
  },
  heroMetricLbl: {
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(220, 232, 250, 0.78)',
    marginTop: 2,
  },
  heroMetricDivider: {
    width: 1,
    height: 26,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },

  todayStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: -4,
    marginBottom: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow.card,
  },
  todayStripBadge: {
    width: 28, height: 28, borderRadius: 9,
    backgroundColor: colors.primaryTint,
    alignItems: 'center', justifyContent: 'center',
  },
  todayStripText: { flex: 1, fontSize: 13, color: colors.textSecondary, fontWeight: '600' },
  todayStripBold: { fontWeight: '800', color: colors.ink },

  // ── Section Headers ───────────────────────────────────────────────────────
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  sectionCaption: { fontSize: 12, color: colors.muted, marginTop: 1 },
  rateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.successBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  rateBadgeText: { fontSize: 11.5, fontWeight: '800', color: colors.success },

  // ── Pipeline Bar & Status Grid ────────────────────────────────────────────
  pipelineBarCard: {
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 8,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pipelineTrack: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    gap: 2,
    backgroundColor: colors.lineSoft,
  },
  pipelineSeg: {
    height: '100%',
    borderRadius: 3,
  },
  featuredRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 10,
  },
  featuredTile: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    ...shadow.card,
  },
  featuredValue: {
    fontSize: 28,
    fontWeight: '900',
    color: colors.ink,
    marginTop: 10,
    fontVariant: ['tabular-nums'],
  },
  statusGrid2Col: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 20,
  },
  statusTile: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    ...shadow.card,
  },
  tileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tileIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileArrowPill: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileValue: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.ink,
    marginTop: 10,
    fontVariant: ['tabular-nums'],
  },
  tileBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginTop: 2,
  },
  tileLabel: { fontSize: 13, fontWeight: '700', color: colors.textSecondary, flexShrink: 1 },
  tileShare: { fontSize: 12, fontWeight: '800' },

  // ── Payments Card ─────────────────────────────────────────────────────────
  paymentsCard: {
    marginHorizontal: 16,
    marginBottom: 20,
    padding: 14,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow.card,
  },
  paymentBarTrack: {
    flexDirection: 'row',
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
    gap: 3,
    backgroundColor: colors.lineSoft,
    marginBottom: 12,
  },
  paymentSplitRow: { flexDirection: 'row', gap: 10 },
  paymentHalfCard: {
    flex: 1,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
  },
  paymentPaidCard: {
    backgroundColor: colors.successBg,
    borderColor: '#BBE7D1',
  },
  paymentUnpaidCard: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerLine,
  },
  paymentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  paymentCount: {
    fontSize: 24,
    fontWeight: '900',
    marginTop: 10,
    fontVariant: ['tabular-nums'],
  },
  paymentLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 2,
  },

  // ── Quick Actions ─────────────────────────────────────────────────────────
  actionsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 8,
  },
  actionBtn: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    ...shadow.card,
  },
  actionBtnPrimary: {
    backgroundColor: colors.primaryTint,
    borderColor: colors.primarySoft,
  },
  actionIconBox: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  actionLabel: { fontSize: 13, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  actionSub: { fontSize: 11, fontWeight: '600', color: colors.muted, marginTop: 2, textAlign: 'center' },
});
