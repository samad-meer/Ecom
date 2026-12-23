import { colors, radius, card, pagePadding } from '../../theme';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Modal, RefreshControl, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp, useRoute } from '@react-navigation/native';
import { LoadingScreen } from '../../components/LoadingScreen';
import { KeyboardAwareScrollView, SheetScrollView } from '../../components/KeyboardAwareScrollView';
import { EmptyState, ErrorState, StatusPill, friendlyError, Tone } from '../../components/ui';
import {
  adminService, LedgerEntry, LedgerStatement, Receivable, ReceivableList, ReceivableStatus,
  StatementFilters,
} from '../../services/adminService';
import { onWriteSynced } from '../../offline/outbox';
import {
  printCustomerStatement, printPaymentReceipt, shareCustomerStatement, sharePaymentReceipt,
} from '../../services/documentService';
import { useAuth } from '../../context/AuthContext';
import { useBrand } from '../../context/BrandContext';
import { CalendarModal } from '../../components/CalendarModal';
import { isoDate } from '../../utils/dateRange';
import {
  countMoreFilters, EMPTY_MORE_FILTERS, ManualEntrySheet, MoreFilters, ReceivableFilterSheet,
  VoidEntrySheet,
} from './LedgerSheets';
import {
  balanceReminderMessage, canWhatsApp, openWhatsApp, paymentReceivedMessage,
} from '../../utils/whatsapp';
import { RootStackParamList } from '../../types/navigation';

// Cash-only business, so the method is fixed rather than chosen.
const PAYMENT_METHOD = 'Cash';

/** Money for display. Balances arriving here are already owed-positive. */
const fmt = (value: string | number | null | undefined) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '—';
  return `PKR ${Math.abs(n).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
};

/** The figure alone, for places that set the PKR unit in a smaller size. */
const num = (value: string | number | null | undefined) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '—';
  return Math.abs(n).toLocaleString('en-PK', { maximumFractionDigits: 0 });
};

/** An owed-positive balance as the word, pill tone and amount colour to show. */
const balanceLook = (owed: number, words: { owes: string; credit: string }):
  { label: string; tone: Tone; color: string } => {
  if (owed > 0) return { label: words.owes, tone: 'danger', color: colors.danger };
  if (owed < 0) return { label: words.credit, tone: 'success', color: colors.success };
  return { label: 'Settled', tone: 'neutral', color: colors.textSecondary };
};

const STATUS_CHIPS: { key: ReceivableStatus; label: string }[] = [
  { key: 'owing', label: 'Owing' },
  { key: 'credit', label: 'In credit' },
  { key: 'settled', label: 'Settled' },
  { key: 'all', label: 'Everyone' },
];

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  tabBar: {
    flexDirection: 'row', gap: 8,
    paddingHorizontal: pagePadding, paddingTop: 12, paddingBottom: 4,
  },
  tab: {
    flex: 1, height: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line,
  },
  tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabDisabled: { opacity: 0.6 },
  tabText: { fontSize: 14, fontWeight: '800', color: colors.ink },
  tabTextActive: { color: colors.white },

  searchBar: { paddingHorizontal: pagePadding, paddingTop: 10, gap: 8, flexShrink: 0 },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, paddingHorizontal: 14,
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.ink },
  clearBtn: { padding: 4 },
  filterRowWrap: {
    flexDirection: 'row', alignItems: 'center', flexShrink: 0,
    paddingRight: pagePadding, paddingTop: 10, paddingBottom: 12,
  },
  filterScroll: { flexGrow: 0, flexShrink: 0 },
  filterRow: { flexDirection: 'row', gap: 8, paddingLeft: pagePadding, paddingRight: 8 },
  moreBtn: {
    height: 40, minWidth: 44, paddingHorizontal: 10, borderRadius: radius.pill,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface,
  },
  moreBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  moreBadge: { fontSize: 13, fontWeight: '800', color: colors.white },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  clearAllBtn: { alignSelf: 'center', padding: 12 },
  filterChip: {
    height: 40, paddingHorizontal: 18, borderRadius: radius.pill, justifyContent: 'center',
    borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface,
  },
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterChipText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  filterChipTextActive: { color: colors.white },

  list: { paddingHorizontal: pagePadding, paddingBottom: 24, flexGrow: 1 },

  // Receivable cards
  totalCard: {
    ...card, padding: 16, marginBottom: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  },
  totalLabel: { fontSize: 14, fontWeight: '700', color: colors.textSecondary, marginBottom: 4 },
  totalCount: { fontSize: 14, fontWeight: '700', color: colors.muted, textAlign: 'right' },
  row: { ...card, padding: 16, marginBottom: 12 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 20, fontWeight: '800' },
  rowInfo: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '800', color: colors.ink },
  sub: { fontSize: 14, color: colors.textSecondary },
  subMuted: { fontSize: 12, color: colors.muted },
  rowFooter: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.lineSoft,
  },
  amountUnit: { fontSize: 12, fontWeight: '700', color: colors.muted },
  amountLg: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  amountXl: { fontSize: 24, fontWeight: '800', letterSpacing: -0.3 },

  // Statement
  headerCard: { ...card, padding: 16, gap: 4, marginBottom: 12 },
  headerName: { fontSize: 20, fontWeight: '800', color: colors.ink },
  headerMeta: { fontSize: 14, color: colors.textSecondary },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  pillBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 12,
    borderRadius: radius.pill, backgroundColor: colors.primaryTint,
  },
  pillBtnText: { fontSize: 13, fontWeight: '800', color: colors.ink },
  stmtFilters: { ...card, padding: 12, marginBottom: 14, gap: 8 },
  stmtFilterHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  stmtFilterTitle: { fontSize: 14, fontWeight: '800', color: colors.ink },
  stmtChipRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 2 },
  smallChip: {
    height: 34, paddingHorizontal: 12, borderRadius: radius.pill, justifyContent: 'center',
    borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface,
  },
  smallChipText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateBtn: {
    flex: 1, height: 40, borderRadius: radius.md, paddingHorizontal: 12,
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surfaceTint,
  },
  dateBtnText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  periodLine: { fontSize: 12, color: colors.textSecondary, paddingHorizontal: 4 },
  summaryRow: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  summaryCard: { ...card, flex: 1, padding: 16, gap: 6 },
  summaryValue: { fontSize: 24, fontWeight: '800', color: colors.ink, letterSpacing: -0.3 },
  summaryLabel: { fontSize: 14, fontWeight: '700', color: colors.textSecondary },

  entryCard: { ...card, padding: 16, marginBottom: 12 },
  entryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  entryDate: { fontSize: 12, color: colors.muted },
  entryDoc: { fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: 2 },
  entryItem: { fontSize: 14, color: colors.textSecondary, marginTop: 2 },
  entryAmountCol: { alignItems: 'flex-end', gap: 2 },
  entryAmount: { fontSize: 16, fontWeight: '800' },
  entryAmountWord: { fontSize: 12, fontWeight: '700', color: colors.muted },
  entryBalance: { fontSize: 12, color: colors.muted, textAlign: 'right' },
  entryFooter: {
    flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8,
    marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.lineSoft,
  },
  linkBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 4,
  },
  linkText: { fontSize: 14, fontWeight: '800', color: colors.primary },

  actionBar: { flexDirection: 'row', gap: 10, paddingHorizontal: pagePadding, paddingTop: 8, paddingBottom: 16 },
  actionBtn: {
    flex: 1, height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, borderRadius: radius.md,
  },
  payBtn: { backgroundColor: colors.primary },
  shareBtn: { backgroundColor: colors.whatsapp },
  actionText: { fontSize: 14, fontWeight: '800', color: colors.white },
  shareText: { fontSize: 14, fontWeight: '800', color: colors.ink },
});

const inline = StyleSheet.create({
  box: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: pagePadding, marginBottom: 12, padding: 12,
    backgroundColor: colors.dangerBg, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.dangerLine,
  },
  textCol: { flex: 1, gap: 2 },
  title: { fontSize: 14, fontWeight: '800', color: colors.danger },
  text: { fontSize: 14, color: colors.ink },
  btn: {
    height: 40, paddingHorizontal: 14, borderRadius: radius.pill,
    backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center',
  },
  btnText: { fontSize: 14, fontWeight: '800', color: colors.white },
});

/** A failed refresh while good data is still on screen: say why, offer a retry. */
function InlineError({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return (
    <View style={inline.box}>
      <Ionicons name="alert-circle" size={22} color={colors.danger} />
      <View style={inline.textCol}>
        <Text style={inline.title}>{title}</Text>
        <Text style={inline.text}>{friendlyError(message)}</Text>
      </View>
      <TouchableOpacity style={inline.btn} onPress={onRetry} accessibilityLabel="Try again">
        <Text style={inline.btnText}>Retry</Text>
      </TouchableOpacity>
    </View>
  );
}

const sheet = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(10,31,68,0.45)', justifyContent: 'flex-end' },
  body: {
    backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    padding: 20, paddingBottom: 34, maxHeight: '90%',
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  title: { fontSize: 20, fontWeight: '800', color: colors.ink },
  closeBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.lineSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  fromBox: {
    padding: 14, borderRadius: radius.md, backgroundColor: colors.surfaceTint,
    borderWidth: 1, borderColor: colors.line, gap: 8,
  },
  fromLabel: { fontSize: 12, fontWeight: '700', color: colors.muted },
  fromName: { fontSize: 16, fontWeight: '800', color: colors.ink },
  label: { fontSize: 14, fontWeight: '700', color: colors.textSecondary, marginBottom: 6, marginTop: 16 },
  input: {
    height: 50, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md,
    paddingHorizontal: 14, fontSize: 16, color: colors.ink, backgroundColor: colors.surfaceTint,
  },
  amountInput: { height: 58, fontSize: 24, fontWeight: '800' },
  submit: {
    marginTop: 24, height: 54, backgroundColor: colors.primary, borderRadius: radius.md,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  submitText: { color: colors.white, fontSize: 16, fontWeight: '800' },
});

// ─── Record payment sheet ─────────────────────────────────────────────────────

function RecordPaymentSheet({
  visible, customer, onClose, onRecorded,
}: {
  visible: boolean;
  customer: { id: number; name: string; phone?: string | null } | null;
  onClose: () => void;
  onRecorded: (entry: LedgerEntry) => void;
}) {
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setAmount(''); setReference(''); setNotes('');
    }
  }, [visible]);

  const submit = async () => {
    const value = parseFloat(amount);
    if (!Number.isFinite(value) || value <= 0) {
      Alert.alert('Invalid amount', 'Enter an amount greater than zero.');
      return;
    }
    if (!customer) return;

    setSaving(true);
    try {
      const result = await adminService.recordPayment({
        customer_id: customer.id,
        amount: value.toFixed(2),
        payment_method: PAYMENT_METHOD,
        reference: reference.trim(),
        notes: notes.trim(),
      }, customer.name);
      if (result.queued) {
        // No receipt number exists until the server records it, so there is
        // nothing to share yet.
        onClose();
        Alert.alert(
          'Payment saved on this phone',
          `${fmt(value.toFixed(2))} from ${customer.name}. There is no internet right now; `
          + 'it will be recorded automatically when the signal is back, and the receipt can be sent from the statement then.',
        );
        return;
      }
      const entry = result.data;
      onRecorded(entry);
      onClose();

      // balance_after is stored credit-positive; the message wants owed.
      const owed = -Number(entry.balance_after ?? 0);
      Alert.alert(
        'Payment recorded',
        `Receipt ${entry.receipt_number}\n${fmt(entry.amount)} received.`,
        [
          { text: 'Done', style: 'cancel' },
          {
            text: 'Send receipt',
            onPress: () => sharePaymentReceipt(entry.id, entry.receipt_number),
          },
          ...(canWhatsApp(customer.phone) ? [{
            text: 'WhatsApp',
            onPress: () => openWhatsApp(customer.phone, paymentReceivedMessage({
              customerName: customer.name,
              amount: entry.amount,
              receiptNumber: entry.receipt_number,
              balanceAfter: owed,
            })),
          }] : []),
        ],
      );
    } catch (e: any) {
      Alert.alert('Could not record payment', friendlyError(e?.message));
    } finally {
      setSaving(false);
    }
  };

  if (!customer) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={sheet.overlay}>
        <View style={sheet.body}>
          <View style={sheet.header}>
            <Text style={sheet.title}>Record Payment</Text>
            <TouchableOpacity onPress={onClose} style={sheet.closeBtn} accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <SheetScrollView keyboardShouldPersistTaps="handled">
            <View style={sheet.fromBox}>
              <Text style={sheet.fromLabel}>Received from</Text>
              <Text style={sheet.fromName}>{customer.name}</Text>
              <StatusPill label={`Paid by ${PAYMENT_METHOD}`} tone="neutral" icon="cash-outline" />
            </View>

            <Text style={sheet.label}>Amount (PKR) *</Text>
            <TextInput
              style={[sheet.input, sheet.amountInput]}
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={colors.muted}
              autoFocus
            />

            <Text style={sheet.label}>Reference (voucher / slip no.)</Text>
            <TextInput
              style={sheet.input} value={reference} onChangeText={setReference}
              placeholder="Optional" placeholderTextColor={colors.muted}
            />

            <Text style={sheet.label}>Notes</Text>
            <TextInput
              style={sheet.input} value={notes} onChangeText={setNotes}
              placeholder="Optional" placeholderTextColor={colors.muted}
            />

            <TouchableOpacity
              style={[sheet.submit, saving && { opacity: 0.6 }]}
              onPress={submit}
              disabled={saving}
            >
              {saving
                ? <ActivityIndicator color={colors.white} />
                : <><Ionicons name="checkmark-circle" size={20} color={colors.white} />
                    <Text style={sheet.submitText}>Record Payment</Text></>}
            </TouchableOpacity>
          </SheetScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ─── Receivables tab ──────────────────────────────────────────────────────────

function ReceivablesTab({ onOpen }: { onOpen: (r: Receivable) => void }) {
  const [rows, setRows] = useState<Receivable[]>([]);
  const [summary, setSummary] = useState<ReceivableList['summary'] | null>(null);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customer, setCustomer] = useState('');
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState<ReceivableStatus>('owing');
  const [more, setMore] = useState<MoreFilters>(EMPTY_MORE_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [areas, setAreas] = useState<string[]>([]);
  // Typed searches wait for a pause in typing; chips apply at once.
  const [typed, setTyped] = useState({ customer: '', address: '' });
  // A slow answer to an old search must not overwrite the current list.
  const requestId = useRef(0);

  useEffect(() => {
    adminService.getAreas()
      .then(list => setAreas(list.filter(a => a.is_active).map(a => a.name)))
      .catch(() => setAreas([]));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = { customer: customer.trim(), address: address.trim() };
      setTyped(prev => (prev.customer === next.customer && prev.address === next.address ? prev : next));
    }, 350);
    return () => clearTimeout(timer);
  }, [customer, address]);

  const load = useCallback(async (isRefresh = false) => {
    const id = ++requestId.current;
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      const data = await adminService.getReceivables({
        customer: typed.customer || undefined,
        address: typed.address || undefined,
        status,
        area: more.area || undefined,
        min_balance: more.minBalance || undefined,
        max_balance: more.maxBalance || undefined,
        bottles: more.bottles || undefined,
        no_payment_days: more.noPaymentDays ?? undefined,
        sort: more.sort,
        limit: 500,
      });
      if (id !== requestId.current) return;
      setRows(data.results || []);
      setSummary(data.summary ?? null);
      setCount(data.count ?? (data.results || []).length);
    } catch (e: any) {
      if (id !== requestId.current) return;
      // Whatever is on screen stays; the reason shows above it.
      setError(e?.message || 'Could not load balances.');
    } finally {
      if (id === requestId.current) { setLoading(false); setRefreshing(false); }
    }
  }, [typed, status, more]);

  useEffect(() => { load(); }, [load]);

  const totalOwed = summary
    ? Number(summary.total_owed)
    : rows.reduce((sum, r) => sum + Math.max(Number(r.balance), 0), 0);
  const totalCredit = summary ? Number(summary.total_credit) : 0;
  const moreCount = countMoreFilters(more);
  const narrowed = !!(typed.customer || typed.address) || moreCount > 0 || status !== 'owing';

  const clearAll = () => {
    setCustomer(''); setAddress(''); setStatus('owing'); setMore(EMPTY_MORE_FILTERS);
  };

  const renderRow = ({ item }: { item: Receivable }) => {
    const balance = Number(item.balance);
    const look = balanceLook(balance, { owes: 'Owes', credit: 'In credit' });
    const place = [item.address, item.area && !(item.address || '').includes(item.area) ? item.area : '']
      .filter(Boolean).join(' · ');
    return (
      <TouchableOpacity style={styles.row} onPress={() => onOpen(item)} activeOpacity={0.85}>
        <View style={styles.rowTop}>
          <View style={[styles.avatar, { backgroundColor: balance > 0 ? colors.dangerBg : balance < 0 ? colors.successBg : colors.primaryTint }]}>
            <Text style={[styles.avatarText, { color: balance > 0 || balance < 0 ? look.color : colors.primary }]}>
              {(item.name || item.username).charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={styles.rowInfo}>
            <Text style={styles.name} numberOfLines={1}>{item.name || item.username}</Text>
            <Text style={styles.sub} numberOfLines={1}>
              {item.customer_code ? `#${item.customer_code} · ` : ''}{item.phone || 'No phone'}
            </Text>
            {!!place && (
              <View style={styles.placeRow}>
                <Ionicons name="location-outline" size={13} color={colors.muted} />
                <Text style={styles.subMuted} numberOfLines={1}>{place}</Text>
              </View>
            )}
            {item.bottles_held !== 0 && (
              <Text style={styles.subMuted}>{item.bottles_held} bottle(s) held</Text>
            )}
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </View>
        <View style={styles.rowFooter}>
          <View style={{ gap: 4 }}>
            <StatusPill label={look.label} tone={look.tone} />
            <Text style={styles.subMuted}>
              {item.last_payment_date ? `Last paid ${item.last_payment_date}` : 'Never paid'}
            </Text>
          </View>
          <Text style={[styles.amountLg, { color: look.color }]}>
            <Text style={styles.amountUnit}>PKR </Text>{num(balance)}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  const searchBox = (
    icon: keyof typeof Ionicons.glyphMap, value: string, onChange: (v: string) => void,
    placeholder: string, label: string,
  ) => (
    <View style={styles.searchBox}>
      <Ionicons name={icon} size={18} color={colors.muted} />
      <TextInput
        style={styles.searchInput}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        value={value}
        onChangeText={onChange}
        accessibilityLabel={label}
      />
      {value.length > 0 && (
        <TouchableOpacity
          onPress={() => onChange('')}
          style={styles.clearBtn}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityLabel={`Clear ${label.toLowerCase()}`}
        >
          <Ionicons name="close-circle" size={18} color={colors.muted} />
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.searchBar}>
        {searchBox('search', customer, setCustomer, 'Customer: name, code, phone…', 'Customer search')}
        {searchBox('location-outline', address, setAddress, 'Address: house, block, street, area…', 'Address search')}
      </View>

      {/* flexShrink 0: the list below is taller than the screen and would
          otherwise squash this row. */}
      <View style={styles.filterRowWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterScroll}
          contentContainerStyle={styles.filterRow}
        >
          {STATUS_CHIPS.map(c => (
            <TouchableOpacity
              key={c.key}
              style={[styles.filterChip, status === c.key && styles.filterChipActive]}
              onPress={() => setStatus(c.key)}
            >
              <Text style={[styles.filterChipText, status === c.key && styles.filterChipTextActive]}>
                {c.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <TouchableOpacity
          style={[styles.moreBtn, moreCount > 0 && styles.moreBtnActive]}
          onPress={() => setFiltersOpen(true)}
          accessibilityLabel={`More filters${moreCount ? `, ${moreCount} on` : ''}`}
        >
          <Ionicons name="options-outline" size={18} color={moreCount > 0 ? colors.white : colors.ink} />
          {moreCount > 0 && <Text style={styles.moreBadge}>{moreCount}</Text>}
        </TouchableOpacity>
      </View>

      {loading ? (
        <LoadingScreen message="Loading balances…" />
      ) : error && rows.length === 0 ? (
        <ErrorState title="Could not load balances" message={error} onRetry={() => load()} />
      ) : (
        <>
          {error ? (
            <InlineError title="Could not refresh balances" message={error} onRetry={() => load(true)} />
          ) : null}
          <FlatList
            style={{ flex: 1 }}
            data={rows}
            keyExtractor={r => String(r.id)}
            renderItem={renderRow}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => { setRefreshing(true); load(true); }}
                colors={[colors.primary]}
                tintColor={colors.primary}
              />
            }
            ListHeaderComponent={
              rows.length > 0 ? (
                <View style={styles.totalCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.totalLabel}>Total outstanding</Text>
                    <Text style={[styles.amountXl, { color: totalOwed > 0 ? colors.danger : colors.textSecondary }]}>
                      <Text style={styles.amountUnit}>PKR </Text>{num(totalOwed)}
                    </Text>
                    {totalCredit > 0 && (
                      <Text style={[styles.subMuted, { color: colors.success, fontWeight: '700' }]}>
                        PKR {num(totalCredit)} in credit
                      </Text>
                    )}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={styles.totalCount}>{count} customer(s)</Text>
                    {narrowed && (
                      <TouchableOpacity onPress={clearAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                        <Text style={styles.linkText}>Clear filters</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ) : null
            }
            ListEmptyComponent={
              <View>
                <EmptyState
                  icon={narrowed ? 'funnel-outline' : 'checkmark-done-outline'}
                  title={narrowed ? 'No customers match' : 'Nobody owes anything'}
                  text={narrowed
                    ? 'Try a different name or address, or clear a filter.'
                    : 'Customers with an unpaid balance will appear here.'}
                />
                {narrowed && (
                  <TouchableOpacity style={styles.clearAllBtn} onPress={clearAll}>
                    <Text style={styles.linkText}>Clear all filters</Text>
                  </TouchableOpacity>
                )}
              </View>
            }
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
          />
        </>
      )}

      <ReceivableFilterSheet
        visible={filtersOpen}
        value={more}
        areas={areas}
        onApply={setMore}
        onClose={() => setFiltersOpen(false)}
      />
    </View>
  );
}

// ─── Statement tab ────────────────────────────────────────────────────────────

type PeriodKey = 'all' | 'month' | 'last_month' | '3_months' | 'year' | 'custom';

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'all', label: 'All time' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: '3_months', label: '3 months' },
  { key: 'year', label: 'This year' },
  { key: 'custom', label: 'Custom' },
];

/** A preset period as the dates the server filters by. Local dates, not UTC. */
function periodDates(key: PeriodKey): { start?: string; end?: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (key) {
    case 'month': return { start: isoDate(new Date(y, m, 1)), end: isoDate(now) };
    case 'last_month': return { start: isoDate(new Date(y, m - 1, 1)), end: isoDate(new Date(y, m, 0)) };
    case '3_months': return { start: isoDate(new Date(y, m - 2, 1)), end: isoDate(now) };
    case 'year': return { start: isoDate(new Date(y, 0, 1)), end: isoDate(now) };
    default: return {};
  }
}

const KIND_CHIPS: { key: '' | 'charges' | 'payments'; label: string }[] = [
  { key: '', label: 'Everything' },
  { key: 'charges', label: 'Charges' },
  { key: 'payments', label: 'Payments' },
];

const SOURCE_CHIPS: { key: '' | 'shop' | 'plant' | 'manual'; label: string }[] = [
  { key: '', label: 'All sources' },
  { key: 'shop', label: 'Shop orders' },
  { key: 'plant', label: 'Plant deliveries' },
  { key: 'manual', label: 'Manual' },
];

function ChipRow<T extends string>({
  options, value, onChange,
}: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.filterScroll}
      contentContainerStyle={styles.stmtChipRow}
    >
      {options.map(o => (
        <TouchableOpacity
          key={o.key || 'any'}
          style={[styles.smallChip, value === o.key && styles.filterChipActive]}
          onPress={() => onChange(o.key)}
        >
          <Text style={[styles.smallChipText, value === o.key && styles.filterChipTextActive]}>{o.label}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

function StatementTab({
  customerId, customerName, reloadSignal, onPay, onAdjust, onVoid,
}: {
  customerId: number;
  customerName: string;
  /** Bumped after a payment, adjustment or void; refreshes without losing filters. */
  reloadSignal: number;
  onPay: (c: { id: number; name: string; phone?: string | null }) => void;
  onAdjust: (c: { id: number; name: string }) => void;
  onVoid: (entry: LedgerEntry) => void;
}) {
  const { user } = useAuth();
  const { name: businessName } = useBrand();
  const [data, setData] = useState<LedgerStatement | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [printing, setPrinting] = useState(false);

  const [period, setPeriod] = useState<PeriodKey>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [calendarFor, setCalendarFor] = useState<'start' | 'end' | null>(null);
  const [kind, setKind] = useState<'' | 'charges' | 'payments'>('');
  const [source, setSource] = useState<'' | 'shop' | 'plant' | 'manual'>('');

  const range = period === 'custom'
    ? { start: customStart || undefined, end: customEnd || undefined }
    : periodDates(period);
  const filters: StatementFilters = {
    ...range,
    kind: kind || undefined,
    source: source || undefined,
  };
  const filterKey = JSON.stringify(filters);
  const filtered = filterKey !== '{}';

  // A slow answer for an old filter must not replace the current one.
  const requestId = useRef(0);
  const load = useCallback(async (mode: 'first' | 'refresh' | 'filter' = 'first') => {
    const id = ++requestId.current;
    if (mode === 'first') setLoading(true);
    if (mode === 'filter') setFiltering(true);
    setError(null);
    try {
      const next = await adminService.getStatement(customerId, JSON.parse(filterKey));
      if (id === requestId.current) setData(next);
    } catch (e: any) {
      if (id === requestId.current) setError(e?.message || 'Could not load the statement.');
    } finally {
      if (id === requestId.current) { setLoading(false); setRefreshing(false); setFiltering(false); }
    }
  }, [customerId, filterKey]);

  // First load shows the full-screen spinner; a filter change keeps the
  // statement on screen and swaps it when the answer arrives.
  const firstLoad = useRef(true);
  useEffect(() => {
    load(firstLoad.current ? 'first' : 'filter');
    firstLoad.current = false;
  }, [load]);

  const lastSignal = useRef(reloadSignal);
  useEffect(() => {
    if (lastSignal.current === reloadSignal) return;
    lastSignal.current = reloadSignal;
    load('refresh');
  }, [reloadSignal, load]);

  if (loading) return <LoadingScreen message="Loading statement…" />;
  if (!data) {
    return (
      <ErrorState title="Could not load the statement" message={error} onRetry={() => load()} />
    );
  }

  const balance = Number(data.closing_balance);
  const look = balanceLook(balance, { owes: 'Outstanding', credit: 'In credit' });
  const customer = { id: customerId, name: customerName, phone: data.customer.phone };
  const isFullAdmin =
    user?.user_type === 'admin' ||
    (!!user?.is_staff && user?.user_type !== 'staff' && user?.user_type !== 'delivery_boy');
  const canPrintReceipt = isFullAdmin || !!user?.can_print_receipt;
  const canShareReceipt = isFullAdmin || !!user?.can_share_receipt;
  const periodLabel = range.start || range.end
    ? `${range.start || 'Beginning'} → ${range.end || 'today'}`
    : 'All time';

  const sendReminder = () => openWhatsApp(customer.phone, balanceReminderMessage({
    businessName,
    customerName,
    balance,
    bottlesHeld: data.closing_stock,
  }));

  const renderEntry = ({ item }: { item: LedgerEntry }) => {
    const isCredit = Number(item.amount) > 0;
    return (
      <View style={[styles.entryCard, item.is_reversed && { opacity: 0.6 }]}>
        <View style={styles.entryTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.entryDate}>{item.entry_date}</Text>
            <Text style={styles.entryDoc}>{item.document_label}</Text>
            {!!(item.item_label || item.description) && (
              <Text style={styles.entryItem}>
                {item.item_label || item.description}
                {item.quantity ? `  ·  ${Number(item.quantity)} × ${fmt(item.unit_price)}` : ''}
              </Text>
            )}
          </View>
          <View style={styles.entryAmountCol}>
            <Text style={[styles.entryAmount, { color: isCredit ? colors.success : colors.danger }]}>
              {isCredit ? '−' : '+'}{fmt(item.amount)}
            </Text>
            <Text style={styles.entryAmountWord}>{isCredit ? 'Credit' : 'Charge'}</Text>
            <Text style={styles.entryBalance}>Bal {fmt(item.running_balance)}</Text>
          </View>
        </View>

        <View style={styles.entryFooter}>
          <StatusPill label={item.source.toUpperCase()} tone="neutral" />
          {item.bottles_out !== 0 && (
            <StatusPill label={`OUT ${item.bottles_out}`} tone="neutral" />
          )}
          {item.bottles_in !== 0 && (
            <StatusPill label={`EMPTY ${item.bottles_in}`} tone="neutral" />
          )}
          {item.is_reversed && (
            <StatusPill label="VOIDED" tone="danger" />
          )}
          {item.is_reversal && (
            <StatusPill label="REVERSAL" tone="warning" />
          )}
          <View style={{ flex: 1 }} />
          {!!item.receipt_number && !item.is_reversed && canPrintReceipt && (
            <TouchableOpacity
              style={styles.linkBtn}
              onPress={() => printPaymentReceipt(item.id, item.receipt_number)}
            >
              <Ionicons name="print-outline" size={16} color={colors.primary} />
              <Text style={styles.linkText}>Print</Text>
            </TouchableOpacity>
          )}
          {!!item.receipt_number && !item.is_reversed && canShareReceipt && (
            <TouchableOpacity
              style={styles.linkBtn}
              onPress={() => sharePaymentReceipt(item.id, item.receipt_number)}
            >
              <Ionicons name="share-outline" size={16} color={colors.primary} />
              <Text style={styles.linkText}>Receipt</Text>
            </TouchableOpacity>
          )}
          {item.can_void && (
            <TouchableOpacity
              style={styles.linkBtn}
              onPress={() => onVoid(item)}
              accessibilityLabel={`Void ${item.document_label}`}
            >
              <Ionicons name="ban-outline" size={16} color={colors.danger} />
              <Text style={[styles.linkText, { color: colors.danger }]}>Void</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      {/* A failed refresh keeps the statement on screen and says why. */}
      {error ? (
        <View style={{ paddingTop: 12 }}>
          <InlineError title="Could not refresh the statement" message={error} onRetry={() => load('refresh')} />
        </View>
      ) : null}
      <FlatList
        style={{ flex: 1 }}
        data={data.results}
        keyExtractor={e => String(e.id)}
        renderItem={renderEntry}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load('refresh'); }}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
        ListHeaderComponent={
          <View style={{ paddingTop: 12 }}>
            <View style={styles.headerCard}>
              <Text style={styles.headerName}>{data.customer.name}</Text>
              <Text style={styles.headerMeta}>
                {data.customer.customer_code ? `Code ${data.customer.customer_code} · ` : ''}
                {data.customer.phone || 'No phone'}
              </Text>
              {!!data.customer.address && (
                <Text style={styles.headerMeta}>{data.customer.address}</Text>
              )}
              <View style={styles.headerActions}>
                <TouchableOpacity style={styles.pillBtn} onPress={() => onAdjust(customer)}>
                  <Ionicons name="create-outline" size={16} color={colors.primary} />
                  <Text style={styles.pillBtnText}>Adjust balance</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pillBtn, printing && { opacity: 0.6 }]}
                  disabled={printing}
                  onPress={async () => {
                    setPrinting(true);
                    await printCustomerStatement(customerId, customerName, filters);
                    setPrinting(false);
                  }}
                >
                  <Ionicons name="print-outline" size={16} color={colors.primary} />
                  <Text style={styles.pillBtnText}>Print</Text>
                </TouchableOpacity>
                {canWhatsApp(customer.phone) && (
                  <TouchableOpacity style={styles.pillBtn} onPress={sendReminder}>
                    <Ionicons name="logo-whatsapp" size={16} color={colors.success} />
                    <Text style={styles.pillBtnText}>Reminder</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
            <View style={styles.summaryRow}>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryLabel}>Balance</Text>
                <Text style={[styles.summaryValue, { color: look.color }]}>
                  <Text style={styles.amountUnit}>PKR </Text>{num(balance)}
                </Text>
                <StatusPill label={look.label} tone={look.tone} />
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryLabel}>Bottles held</Text>
                <Text style={styles.summaryValue}>{data.closing_stock}</Text>
                <StatusPill label="With customer" tone="primary" icon="water-outline" />
              </View>
            </View>

            {/* Filters */}
            <View style={styles.stmtFilters}>
              <View style={styles.stmtFilterHead}>
                <Text style={styles.stmtFilterTitle}>Show</Text>
                {filtering && <ActivityIndicator size="small" color={colors.primary} />}
                <View style={{ flex: 1 }} />
                {filtered && (
                  <TouchableOpacity
                    onPress={() => { setPeriod('all'); setCustomStart(''); setCustomEnd(''); setKind(''); setSource(''); }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.linkText}>Clear</Text>
                  </TouchableOpacity>
                )}
              </View>
              <ChipRow options={PERIODS} value={period} onChange={setPeriod} />
              {period === 'custom' && (
                <View style={styles.dateRow}>
                  <TouchableOpacity style={styles.dateBtn} onPress={() => setCalendarFor('start')}>
                    <Ionicons name="calendar-outline" size={16} color={colors.primary} />
                    <Text style={styles.dateBtnText}>{customStart || 'From'}</Text>
                  </TouchableOpacity>
                  <Text style={styles.subMuted}>→</Text>
                  <TouchableOpacity style={styles.dateBtn} onPress={() => setCalendarFor('end')}>
                    <Ionicons name="calendar-outline" size={16} color={colors.primary} />
                    <Text style={styles.dateBtnText}>{customEnd || 'To'}</Text>
                  </TouchableOpacity>
                </View>
              )}
              <ChipRow options={KIND_CHIPS} value={kind} onChange={setKind} />
              <ChipRow options={SOURCE_CHIPS} value={source} onChange={setSource} />
              {filtered && (
                <Text style={styles.periodLine}>
                  {periodLabel} · charged {fmt(data.totals.debit)} · received {fmt(data.totals.credit)}
                </Text>
              )}
            </View>
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            icon="document-text-outline"
            title={filtered ? 'Nothing in this view' : 'No ledger entries yet'}
            text={filtered
              ? 'Try a wider period or clear the filters.'
              : 'Orders, payments and bottle returns for this customer will be listed here.'}
          />
        }
        contentContainerStyle={styles.list}
      />

      <View style={styles.actionBar}>
        <TouchableOpacity style={[styles.actionBtn, styles.payBtn]} onPress={() => onPay(customer)}>
          <Ionicons name="cash-outline" size={18} color={colors.white} />
          <Text style={styles.actionText}>Record Payment</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.actionBtn, styles.shareBtn, sharing && { opacity: 0.6 }]}
          disabled={sharing}
          onPress={async () => {
            setSharing(true);
            await shareCustomerStatement(customerId, customerName, filters);
            setSharing(false);
          }}
        >
          {sharing
            ? <ActivityIndicator color={colors.ink} size="small" />
            : <><Ionicons name="share-social-outline" size={18} color={colors.ink} />
                <Text style={styles.shareText}>Send Statement</Text></>}
        </TouchableOpacity>
      </View>

      <CalendarModal
        visible={calendarFor !== null}
        onClose={() => setCalendarFor(null)}
        title={calendarFor === 'start' ? 'Statement from' : 'Statement to'}
        selectedDate={(calendarFor === 'start' ? customStart : customEnd) || undefined}
        minDate={calendarFor === 'end' && customStart ? customStart : undefined}
        maxDate={calendarFor === 'start' && customEnd ? customEnd : undefined}
        onSelectDate={(d) => {
          if (calendarFor === 'start') setCustomStart(d); else setCustomEnd(d);
          setCalendarFor(null);
        }}
      />
    </View>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

type Tab = 'receivables' | 'statement';

export const AdminLedgerScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, 'AdminLedger'>>();
  const [tab, setTab] = useState<Tab>(route.params?.customerId ? 'statement' : 'receivables');
  const [selected, setSelected] = useState<{ id: number; name: string; phone?: string | null } | null>(
    route.params?.customerId
      ? { id: route.params.customerId, name: route.params.customerName || 'Customer' }
      : null,
  );
  const [payFor, setPayFor] = useState<{ id: number; name: string; phone?: string | null } | null>(null);
  const [adjustFor, setAdjustFor] = useState<{ id: number; name: string } | null>(null);
  const [voiding, setVoiding] = useState<LedgerEntry | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // A payment saved offline shows in the statement once the server records it.
  useEffect(() => onWriteSynced((item) => {
    if (item.kind === 'payment') setReloadKey(k => k + 1);
  }), []);

  const openCustomer = (r: Receivable) => {
    setSelected({ id: r.id, name: r.name || r.username, phone: r.phone });
    setTab('statement');
  };

  return (
    <View style={styles.container}>
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tab, tab === 'receivables' && styles.tabActive]}
          onPress={() => setTab('receivables')}
        >
          <Ionicons name="wallet-outline" size={18}
                    color={tab === 'receivables' ? colors.white : colors.ink} />
          <Text style={[styles.tabText, tab === 'receivables' && styles.tabTextActive]}>
            Receivables
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, tab === 'statement' && styles.tabActive, !selected && styles.tabDisabled]}
          onPress={() => selected && setTab('statement')}
          disabled={!selected}
        >
          <Ionicons name="document-text-outline" size={18}
                    color={tab === 'statement' ? colors.white : selected ? colors.ink : colors.muted} />
          <Text style={[
            styles.tabText,
            tab === 'statement' && styles.tabTextActive,
            !selected && { color: colors.muted },
          ]}>
            Statement
          </Text>
        </TouchableOpacity>
      </View>

      {tab === 'receivables' || !selected ? (
        <ReceivablesTab onOpen={openCustomer} />
      ) : (
        <StatementTab
          key={selected.id}
          customerId={selected.id}
          customerName={selected.name}
          reloadSignal={reloadKey}
          onPay={setPayFor}
          onAdjust={setAdjustFor}
          onVoid={setVoiding}
        />
      )}

      <ManualEntrySheet
        visible={!!adjustFor}
        customer={adjustFor}
        onClose={() => setAdjustFor(null)}
        onPosted={() => setReloadKey(k => k + 1)}
      />
      <VoidEntrySheet
        entry={voiding}
        onClose={() => setVoiding(null)}
        onVoided={() => setReloadKey(k => k + 1)}
      />

      <RecordPaymentSheet
        visible={!!payFor}
        customer={payFor}
        onClose={() => setPayFor(null)}
        onRecorded={() => setReloadKey(k => k + 1)}
      />
    </View>
  );
};
