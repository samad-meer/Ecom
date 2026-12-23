import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  StyleSheet,
  RefreshControl,
  ScrollView,
  Modal,
  Platform,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space, fontSize, card, pagePadding } from '../../theme';
import { API_URL } from '../../constants/config';
import { authedFetch, getAuthToken } from '../../services/authService';
import { LoadingScreen } from '../../components/LoadingScreen';
import { EmptyState, ErrorState, StatusPill, Tone, friendlyError } from '../../components/ui';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ActivityEntry {
  id: number;
  timestamp: string;
  actor_id?: number | null;
  actor_name: string;
  /** admin | staff | rider | customer | guest (older rows may be blank) */
  actor_role?: string;
  /** app | web | '' */
  source?: string;
  category: string;
  action: string;
  target_type: string;
  target_id: number | null;
  target_label: string;
  details: Record<string, unknown>;
}

// ─── Config ───────────────────────────────────────────────────────────────────

interface CategoryLook {
  tone: Tone;
  icon: keyof typeof Ionicons.glyphMap;
  fg: string;
  bg: string;
}

const CATEGORY_LOOK: Record<string, CategoryLook> = {
  order: { tone: 'primary', icon: 'receipt-outline', fg: colors.primaryDark, bg: colors.primaryTint },
  rider: { tone: 'success', icon: 'bicycle-outline', fg: colors.success, bg: colors.successBg },
  customer: { tone: 'info', icon: 'person-outline', fg: colors.info, bg: colors.infoBg },
  user: { tone: 'warning', icon: 'person-circle-outline', fg: colors.warningText, bg: colors.warningBg },
  settings: { tone: 'neutral', icon: 'settings-outline', fg: colors.textSecondary, bg: colors.lineSoft },
  data: { tone: 'danger', icon: 'alert-circle-outline', fg: colors.danger, bg: colors.dangerBg },
  product: { tone: 'primary', icon: 'pricetag-outline', fg: colors.primaryDark, bg: colors.primaryTint },
  shopping: { tone: 'info', icon: 'search-outline', fg: colors.info, bg: colors.infoBg },
  error: { tone: 'danger', icon: 'bug-outline', fg: colors.danger, bg: colors.dangerBg },
  screen: { tone: 'neutral', icon: 'phone-portrait-outline', fg: colors.textSecondary, bg: colors.lineSoft },
  network: { tone: 'warning', icon: 'cloud-offline-outline', fg: colors.warningText, bg: colors.warningBg },
};

const FALLBACK_LOOK: CategoryLook = {
  tone: 'neutral',
  icon: 'ellipse-outline',
  fg: colors.textSecondary,
  bg: colors.lineSoft,
};

const LIMIT = 40;

/** Local-date ISO string — toISOString() would shift by timezone. */
const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

type RangeKey = 'today' | 'week' | 'month' | 'all';

const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'all', label: 'All' },
];

function rangeToDates(key: RangeKey): { from: string; to: string } {
  const now = new Date();
  const today = isoDate(now);
  if (key === 'today') return { from: today, to: today };
  if (key === 'week') {
    const day = (now.getDay() + 6) % 7;   // week starts Monday
    const monday = new Date(now);
    monday.setDate(now.getDate() - day);
    return { from: isoDate(monday), to: today };
  }
  if (key === 'month') {
    return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
  }
  return { from: '', to: '' };
}

const CATEGORIES: { label: string; value: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { label: 'All', value: '', icon: 'apps-outline' },
  { label: 'Orders', value: 'order', icon: 'receipt-outline' },
  { label: 'Riders', value: 'rider', icon: 'bicycle-outline' },
  { label: 'Customers', value: 'customer', icon: 'person-outline' },
  { label: 'Users', value: 'user', icon: 'person-circle-outline' },
  { label: 'Settings', value: 'settings', icon: 'settings-outline' },
  { label: 'Products', value: 'product', icon: 'pricetag-outline' },
  { label: 'Shopping', value: 'shopping', icon: 'search-outline' },
  // Not part of "All": one person's visits are shown with the rest of what
  // they did, from the People list.
  { label: 'Screens', value: 'screen', icon: 'phone-portrait-outline' },
  { label: 'Errors', value: 'error', icon: 'bug-outline' },
  { label: 'Connection', value: 'network', icon: 'cloud-offline-outline' },
  { label: 'Issues', value: 'data', icon: 'alert-circle-outline' },
];

/** Tabs that mean "something needs looking at": red when not empty. */
const URGENT_CATEGORIES = new Set(['data', 'error']);

/** Who did it. A second row of chips, combined with the category. */
const ROLES: { label: string; value: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { label: 'Everyone', value: '', icon: 'people-outline' },
  { label: 'Customers', value: 'customer', icon: 'person-outline' },
  { label: 'Riders', value: 'rider', icon: 'bicycle-outline' },
  { label: 'Staff', value: 'staff', icon: 'briefcase-outline' },
  { label: 'Admins', value: 'admin', icon: 'shield-checkmark-outline' },
  { label: 'Not signed in', value: 'guest', icon: 'help-circle-outline' },
];

const ROLE_NAMES: Record<string, string> = {
  admin: 'Admin', staff: 'Staff', rider: 'Rider', customer: 'Customer', guest: 'Not signed in',
};
const SOURCE_NAMES: Record<string, string> = { app: 'App', web: 'Website' };

/** "Bilal Ahmed · Customer · App" — who, as what, from where. */
function whoText(item: ActivityEntry): string {
  return [
    item.actor_name || (item.actor_role === 'guest' ? 'Not signed in' : 'System'),
    item.actor_role && item.actor_role !== 'guest' ? ROLE_NAMES[item.actor_role] : '',
    item.source ? SOURCE_NAMES[item.source] : '',
  ].filter(Boolean).join(' · ');
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTs(ts: string): string {
  const d = new Date(ts);
  return d.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatFullTs(ts: string): string {
  const d = new Date(ts);
  return d.toLocaleString('en-PK', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", then the date. */
function timeAgo(ts: string | null | undefined): string {
  if (!ts) return '';
  const minutes = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatTs(ts);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function detailsText(details: Record<string, unknown> | null | undefined): string {
  return Object.entries(details ?? {})
    .filter(([k]) => k !== 'stack')
    .map(([k, v]) => `${k}: ${v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');
}

function categoryLabel(category: string): string {
  const known = CATEGORIES.find((c) => c.value === category && c.value !== '');
  if (known) return known.label;
  return category ? category.charAt(0).toUpperCase() + category.slice(1) : '';
}

function formatKey(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// ─── Row component ────────────────────────────────────────────────────────────

function ActivityRow({ item, onPress }: { item: ActivityEntry; onPress: () => void }) {
  const look = CATEGORY_LOOK[item.category] ?? FALLBACK_LOOK;
  const extra = detailsText(item.details);
  const label = categoryLabel(item.category);
  return (
    <TouchableOpacity
      style={row.card}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`Activity log: ${item.action}`}
    >
      <View style={[row.iconCircle, { backgroundColor: look.bg }]}>
        <Ionicons name={look.icon} size={22} color={look.fg} />
      </View>
      <View style={row.body}>
        <View style={row.headerRow}>
          <Text style={row.action} numberOfLines={1}>{item.action}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.muted} />
        </View>
        {item.target_label ? (
          <Text style={row.target} numberOfLines={1}>{item.target_label}</Text>
        ) : null}
        {extra ? <Text style={row.details} numberOfLines={2}>{extra}</Text> : null}
        <View style={row.footer}>
          {label ? <StatusPill label={label} tone={look.tone} style={row.pill} /> : null}
          <Text style={row.meta}>
            {whoText(item)} · {formatTs(item.timestamp)}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const row = StyleSheet.create({
  card: {
    ...card,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    padding: space.lg,
    marginBottom: space.md,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  action: { flex: 1, fontSize: fontSize.md, fontWeight: '800', color: colors.ink },
  target: { fontSize: fontSize.sm, color: colors.textSecondary, marginTop: 2 },
  details: { fontSize: fontSize.xs, color: colors.muted, marginTop: 4, lineHeight: 17 },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.sm,
    rowGap: space.xs,
    marginTop: space.sm,
  },
  pill: { alignSelf: 'center' },
  meta: { fontSize: fontSize.xs, color: colors.muted },
});

// ─── Detail Modal Component ───────────────────────────────────────────────────

function ActivityDetailModal({
  item,
  onClose,
  onShowPerson,
}: {
  item: ActivityEntry | null;
  onClose: () => void;
  onShowPerson: (id: number, name: string) => void;
}) {
  if (!item) return null;
  const look = CATEGORY_LOOK[item.category] ?? FALLBACK_LOOK;
  const label = categoryLabel(item.category);
  const detailEntries = Object.entries(item.details ?? {});

  return (
    <Modal
      visible={Boolean(item)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={detailModal.overlay}
        activeOpacity={1}
        onPress={onClose}
      >
        <TouchableOpacity
          style={detailModal.sheet}
          activeOpacity={1}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={detailModal.handle} />

          {/* Header */}
          <View style={detailModal.header}>
            <View style={[detailModal.iconCircle, { backgroundColor: look.bg }]}>
              <Ionicons name={look.icon} size={24} color={look.fg} />
            </View>
            <View style={detailModal.headerTextCol}>
              <Text style={detailModal.title}>{item.action}</Text>
              <Text style={detailModal.subtitle}>{whoText(item)}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={detailModal.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={20} color={colors.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView style={detailModal.scroll} contentContainerStyle={detailModal.scrollContent} showsVerticalScrollIndicator={false}>
            {/* Meta info card */}
            <View style={detailModal.card}>
              <View style={detailModal.metaRow}>
                <Text style={detailModal.metaLabel}>Category</Text>
                {label ? <StatusPill label={label} tone={look.tone} /> : <Text style={detailModal.metaValue}>General</Text>}
              </View>

              <View style={detailModal.divider} />

              <View style={detailModal.metaRow}>
                <Text style={detailModal.metaLabel}>Date & Time</Text>
                <Text style={detailModal.metaValue}>{formatFullTs(item.timestamp)}</Text>
              </View>

              {item.target_label ? (
                <>
                  <View style={detailModal.divider} />
                  <View style={detailModal.metaRow}>
                    <Text style={detailModal.metaLabel}>Target Reference</Text>
                    <Text style={[detailModal.metaValue, { fontWeight: '700' }]}>{item.target_label}</Text>
                  </View>
                </>
              ) : null}

              {item.target_type ? (
                <>
                  <View style={detailModal.divider} />
                  <View style={detailModal.metaRow}>
                    <Text style={detailModal.metaLabel}>Target Type</Text>
                    <Text style={detailModal.metaValue}>{item.target_type}</Text>
                  </View>
                </>
              ) : null}

              {item.target_id ? (
                <>
                  <View style={detailModal.divider} />
                  <View style={detailModal.metaRow}>
                    <Text style={detailModal.metaLabel}>Target ID</Text>
                    <Text style={detailModal.metaValue}>#{item.target_id}</Text>
                  </View>
                </>
              ) : null}
            </View>

            {/* Details Section */}
            <View style={detailModal.card}>
              <Text style={detailModal.sectionTitle}>Details & Metadata</Text>
              {detailEntries.length === 0 ? (
                <Text style={detailModal.emptyDetailsText}>No additional metadata recorded for this action.</Text>
              ) : (
                detailEntries.map(([k, v]) => {
                  const valStr = typeof v === 'object' && v !== null ? JSON.stringify(v, null, 2) : String(v ?? '—');
                  const isLong = valStr.length > 35 || valStr.includes('\n');
                  return (
                    <View key={k} style={detailModal.detailItem}>
                      <Text style={detailModal.detailKey}>{formatKey(k)}</Text>
                      {isLong ? (
                        <View style={detailModal.detailLongBox}>
                          <Text style={detailModal.detailLongText} selectable>{valStr}</Text>
                        </View>
                      ) : (
                        <Text style={detailModal.detailValue} selectable>{valStr}</Text>
                      )}
                    </View>
                  );
                })
              )}
            </View>
          </ScrollView>

          {/* Close button */}
          <View style={detailModal.footer}>
            {item.actor_id ? (
              <TouchableOpacity
                style={detailModal.secondaryBtn}
                onPress={() => onShowPerson(item.actor_id as number, item.actor_name || 'this person')}
                activeOpacity={0.8}
              >
                <Ionicons name="person-outline" size={16} color={colors.primaryDark} />
                <Text style={detailModal.secondaryBtnText}>Show only {item.actor_name || 'this person'}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={detailModal.actionBtn} onPress={onClose} activeOpacity={0.8}>
              <Text style={detailModal.actionBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const detailModal = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(10,31,68,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
    maxHeight: '85%',
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    alignSelf: 'center',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
  },
  title: {
    fontSize: fontSize.md,
    fontWeight: '800',
    color: colors.ink,
  },
  subtitle: {
    fontSize: fontSize.xs,
    color: colors.muted,
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.lineSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    gap: 14,
    paddingBottom: 16,
  },
  card: {
    backgroundColor: colors.surfaceTint,
    borderRadius: radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.line,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  metaLabel: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  metaValue: {
    fontSize: fontSize.sm,
    fontWeight: '600',
    color: colors.ink,
  },
  divider: {
    height: 1,
    backgroundColor: colors.line,
    marginVertical: 8,
  },
  sectionTitle: {
    fontSize: fontSize.sm,
    fontWeight: '800',
    color: colors.ink,
    marginBottom: 10,
  },
  emptyDetailsText: {
    fontSize: fontSize.xs,
    color: colors.muted,
    fontStyle: 'italic',
  },
  detailItem: {
    marginBottom: 10,
  },
  detailKey: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 3,
  },
  detailValue: {
    fontSize: fontSize.sm,
    color: colors.ink,
    fontWeight: '600',
  },
  detailLongBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 10,
    marginTop: 2,
  },
  detailLongText: {
    fontSize: fontSize.xs,
    color: colors.ink,
    lineHeight: 18,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  footer: {
    paddingTop: 10,
    gap: 8,
  },
  secondaryBtn: {
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primaryTint,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryBtnText: {
    fontSize: fontSize.sm,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  actionBtn: {
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: {
    fontSize: fontSize.sm,
    fontWeight: '800',
    color: colors.white,
  },
});

// ─── Insights sheet ───────────────────────────────────────────────────────────

interface Insights {
  top_searches: { query: string; count: number; no_results: number }[];
  searches_with_no_results: { query: string; count: number }[];
  top_viewed: { product_id: number | null; product: string; count: number }[];
  top_ordered: { product_id: number | null; product: string; quantity: number; orders: number }[];
  /** Older servers leave these out. */
  top_added?: { product_id: number | null; product: string; count: number; people: number }[];
  abandoned_carts?: {
    count: number;
    people: {
      actor_id: number;
      name: string;
      phone: string;
      products: string[];
      adds: number;
      last_add_at: string;
      last_order_at: string | null;
    }[];
  };
  errors: { count: number; people: number; top: { error: string; count: number }[] };
  active_people: Record<string, number>;
  /** How many customers reached each step towards an order. Older servers leave these out. */
  funnel?: { step: string; people: number }[];
  top_screens?: { screen: string; count: number; people: number }[];
  connection?: {
    count: number;
    people: number;
    by_action: Record<string, number>;
    top_requests: { request: string; count: number }[];
  };
}

/** What each kind of connection trouble means, for the insights sheet. */
const CONNECTION_MEANING: Record<string, string> = {
  'No Internet': 'spells without signal on the phone',
  'Could Not Reach Server': 'the phone had signal, the server did not answer',
  'Server Too Slow': 'the app gave up waiting for an answer',
};

interface InsightRow {
  label: string;
  value: string;
  note?: string;
  /** Grey rather than red: information, not a warning. */
  noteQuiet?: boolean;
  onPress?: () => void;
  /** Shows a call button. */
  phone?: string;
}

function InsightSection({
  title,
  icon,
  rows,
  empty,
}: {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  rows: InsightRow[];
  empty: string;
}) {
  return (
    <View style={ins.card}>
      <View style={ins.titleRow}>
        <Ionicons name={icon} size={16} color={colors.primaryDark} />
        <Text style={ins.title}>{title}</Text>
      </View>
      {rows.length === 0 ? (
        <Text style={ins.empty}>{empty}</Text>
      ) : (
        rows.map((r, i) => (
          <TouchableOpacity
            key={`${r.label}-${i}`}
            style={ins.row}
            onPress={r.onPress}
            disabled={!r.onPress}
            activeOpacity={0.7}
          >
            <View style={ins.rowText}>
              <Text style={ins.label} numberOfLines={2}>{r.label}</Text>
              {r.note ? <Text style={[ins.note, r.noteQuiet && ins.noteQuiet]}>{r.note}</Text> : null}
            </View>
            <Text style={ins.value}>{r.value}</Text>
            {r.phone ? (
              <TouchableOpacity
                style={ins.callBtn}
                onPress={() => Linking.openURL(`tel:${r.phone}`)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={`Call ${r.label}`}
              >
                <Ionicons name="call-outline" size={16} color={colors.primaryDark} />
              </TouchableOpacity>
            ) : null}
          </TouchableOpacity>
        ))
      )}
    </View>
  );
}

/**
 * What the log adds up to for the chosen dates: how far customers get towards
 * an order, what people search for (and do not find), what sells, what gets
 * looked at, which screens are used, who was active, errors, and connection
 * trouble.
 */
function InsightsModal({
  visible,
  range,
  onClose,
  onShowPerson,
}: {
  visible: boolean;
  range: RangeKey;
  onClose: () => void;
  onShowPerson: (id: number, name: string) => void;
}) {
  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true);
    setError(null);
    const { from, to } = rangeToDates(range);
    const sp = new URLSearchParams();
    if (from) sp.set('date_from', from);
    if (to) sp.set('date_to', to);
    authedFetch(`${API_URL}/activities/insights/?${sp}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`The server could not load the insights (error ${res.status}).`);
        return res.json();
      })
      .then((d: Insights) => { if (active) setData(d); })
      .catch((e) => { if (active) setError(friendlyError(e?.message)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [visible, range]);

  const rangeLabel = RANGES.find((r) => r.key === range)?.label ?? '';
  const people = data?.active_people ?? {};

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={detailModal.overlay} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity style={detailModal.sheet} activeOpacity={1} onPress={(e) => e.stopPropagation()}>
          <View style={detailModal.handle} />
          <View style={detailModal.header}>
            <View style={[detailModal.iconCircle, { backgroundColor: colors.primaryTint }]}>
              <Ionicons name="stats-chart-outline" size={24} color={colors.primaryDark} />
            </View>
            <View style={detailModal.headerTextCol}>
              <Text style={detailModal.title}>Insights</Text>
              <Text style={detailModal.subtitle}>{rangeLabel === 'All' ? 'All time' : rangeLabel}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={detailModal.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={20} color={colors.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView style={detailModal.scroll} contentContainerStyle={detailModal.scrollContent} showsVerticalScrollIndicator={false}>
            {loading && !data ? (
              <ActivityIndicator style={{ padding: 32 }} color={colors.primary} />
            ) : error && !data ? (
              <Text style={ins.error}>{error}</Text>
            ) : data ? (
              <>
                <View style={ins.peopleRow}>
                  {(['customer', 'rider', 'staff', 'admin'] as const).map((r) => (
                    <View key={r} style={ins.peopleTile}>
                      <Text style={ins.peopleNumber}>{people[r] ?? 0}</Text>
                      <Text style={ins.peopleLabel}>{ROLES.find((x) => x.value === r)?.label} active</Text>
                    </View>
                  ))}
                </View>
                {data.funnel ? (
                  <InsightSection
                    title="How far customers got"
                    icon="funnel-outline"
                    empty="No visits reported yet. They appear once customers use the latest app or the website."
                    rows={data.funnel.some((x) => x.people > 0) ? data.funnel.map((x, i) => {
                      const first = data.funnel?.[0]?.people ?? 0;
                      return {
                        label: x.step,
                        value: plural(x.people, 'person', 'people'),
                        note: i > 0 && first > 0 ? `${Math.round((x.people / first) * 100)}% of those who opened the shop` : undefined,
                        noteQuiet: true,
                      };
                    }) : []}
                  />
                ) : null}
                <InsightSection
                  title="Most searched"
                  icon="search-outline"
                  empty="No searches yet. They appear once customers use the app update that reports them."
                  rows={data.top_searches.map((x) => ({
                    label: x.query,
                    value: `${x.count}×`,
                    note: x.no_results ? `Found nothing ${x.no_results}×` : undefined,
                  }))}
                />
                <InsightSection
                  title="Searched, but not in the shop"
                  icon="help-circle-outline"
                  empty="Every search found something."
                  rows={data.searches_with_no_results.map((x) => ({ label: x.query, value: `${x.count}×` }))}
                />
                <InsightSection
                  title="Most ordered"
                  icon="cart-outline"
                  empty="No orders in this period."
                  rows={data.top_ordered.map((x) => ({
                    label: x.product,
                    value: `${x.quantity}`,
                    note: `in ${x.orders} order${x.orders === 1 ? '' : 's'}`,
                  }))}
                />
                <InsightSection
                  title="Most viewed"
                  icon="eye-outline"
                  empty="No product views reported yet."
                  rows={data.top_viewed.map((x) => ({ label: x.product, value: `${x.count}×` }))}
                />
                {data.top_added ? (
                  <InsightSection
                    title="Most added to cart"
                    icon="bag-add-outline"
                    empty="Nothing added to a cart yet."
                    rows={data.top_added.map((x) => ({
                      label: x.product,
                      value: `${x.count}×`,
                      note: `by ${plural(x.people, 'person', 'people')}`,
                      noteQuiet: true,
                    }))}
                  />
                ) : null}
                {data.abandoned_carts ? (
                  <InsightSection
                    title={`Left in the cart, no order: ${data.abandoned_carts.count}`}
                    icon="cart-outline"
                    empty="Everyone who added something to the cart went on to order."
                    rows={data.abandoned_carts.people.map((x) => ({
                      label: x.name || 'Customer',
                      value: timeAgo(x.last_add_at),
                      note: [x.products.join(', '), x.phone].filter(Boolean).join(' · '),
                      noteQuiet: true,
                      phone: x.phone || undefined,
                      onPress: () => onShowPerson(x.actor_id, x.name || 'Customer'),
                    }))}
                  />
                ) : null}
                {data.top_screens ? (
                  <InsightSection
                    title="Most opened screens"
                    icon="phone-portrait-outline"
                    empty="No screen visits reported yet."
                    rows={data.top_screens.map((x) => ({
                      label: x.screen,
                      value: `${x.count}×`,
                      note: `by ${plural(x.people, 'person', 'people')}`,
                      noteQuiet: true,
                    }))}
                  />
                ) : null}
                <InsightSection
                  title={`Errors: ${data.errors.count}${data.errors.people ? ` (${data.errors.people} ${data.errors.people === 1 ? 'person' : 'people'})` : ''}`}
                  icon="bug-outline"
                  empty="No errors. Nobody ran into a crash or a server error."
                  rows={data.errors.top.map((x) => ({ label: x.error, value: `${x.count}×` }))}
                />
                {data.connection ? (
                  <InsightSection
                    title={`Connection trouble: ${data.connection.count}${data.connection.people ? ` (${plural(data.connection.people, 'person', 'people')})` : ''}`}
                    icon="cloud-offline-outline"
                    empty="No connection trouble reported."
                    rows={[
                      ...Object.entries(data.connection.by_action).map(([action, n]) => ({
                        label: action,
                        value: `${n}×`,
                        note: CONNECTION_MEANING[action],
                        noteQuiet: true,
                      })),
                      ...data.connection.top_requests.map((x) => ({
                        label: x.request,
                        value: `${x.count}×`,
                        note: 'failed most often',
                      })),
                    ]}
                  />
                ) : null}
              </>
            ) : null}
          </ScrollView>

          <View style={detailModal.footer}>
            <TouchableOpacity style={detailModal.actionBtn} onPress={onClose} activeOpacity={0.8}>
              <Text style={detailModal.actionBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const ins = StyleSheet.create({
  card: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 12,
    marginBottom: 10,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  title: { fontSize: fontSize.sm, fontWeight: '800', color: colors.ink },
  empty: { fontSize: fontSize.xs, color: colors.muted, fontStyle: 'italic' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: colors.lineSoft,
  },
  rowText: { flex: 1 },
  label: { fontSize: fontSize.sm, color: colors.ink, fontWeight: '600' },
  note: { fontSize: 11, color: colors.danger, marginTop: 1 },
  noteQuiet: { color: colors.muted },
  callBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryTint,
  },
  value: { fontSize: fontSize.sm, fontWeight: '800', color: colors.primaryDark },
  error: { fontSize: fontSize.sm, color: colors.danger, padding: 16, textAlign: 'center' },
  peopleRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  peopleTile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.primaryTint,
  },
  peopleNumber: { fontSize: 18, fontWeight: '800', color: colors.primaryDark },
  peopleLabel: { fontSize: 10, color: colors.textSecondary, textAlign: 'center' },
});

// ─── People sheet ─────────────────────────────────────────────────────────────

interface Person {
  id: number;
  name: string;
  username: string;
  phone: string;
  role: string;
  last_seen_at: string | null;
  last_source: string;
  app_seen_at: string | null;
  /** '' with app_seen_at set: a build from before version reporting. */
  app_version: string;
  platform: string;
  device: string;
  web_seen_at: string | null;
  actions: number;
  orders: number;
  searches: number;
  errors: number;
}

interface PeoplePage {
  count: number;
  role_counts: Record<string, number>;
  app_people: number;
  web_people: number;
  versions: { version: string; people: number }[];
  results: Person[];
}

const PEOPLE_LIMIT = 50;

function PersonRow({ person, onPress }: { person: Person; onPress: () => void }) {
  const where = [
    person.app_seen_at ? (person.app_version ? `App ${person.app_version}` : 'Old app') : '',
    person.app_seen_at ? person.device : '',
    person.web_seen_at ? 'Website' : '',
  ].filter(Boolean).join(' · ');
  const did = [
    person.orders ? plural(person.orders, 'order') : '',
    person.searches ? plural(person.searches, 'search', 'searches') : '',
    plural(person.actions, 'action'),
  ].filter(Boolean).join(' · ');
  return (
    <TouchableOpacity style={ppl.row} onPress={onPress} activeOpacity={0.7}>
      <View style={ppl.rowMain}>
        <View style={ppl.nameRow}>
          <Text style={ppl.name} numberOfLines={1}>{person.name || person.username}</Text>
          <Text style={ppl.role}>{ROLE_NAMES[person.role] ?? person.role}</Text>
        </View>
        <Text style={ppl.meta} numberOfLines={1}>
          Seen {timeAgo(person.last_seen_at)}{where ? ` · ${where}` : ''}
        </Text>
        <Text style={ppl.meta} numberOfLines={1}>{did}</Text>
      </View>
      {person.errors > 0 ? (
        <View style={ppl.errorBadge}>
          <Ionicons name="bug-outline" size={12} color={colors.danger} />
          <Text style={ppl.errorText}>{person.errors}</Text>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
    </TouchableOpacity>
  );
}

/**
 * Everyone seen in the chosen period, most recent first: when, on the app or
 * the website, which app build is on their phone, and how much they did.
 * Tapping a person shows only their activity.
 */
function PeopleModal({
  visible,
  range,
  role,
  onClose,
  onShowPerson,
}: {
  visible: boolean;
  range: RangeKey;
  role: string;
  onClose: () => void;
  onShowPerson: (id: number, name: string) => void;
}) {
  const [page, setPage] = useState<PeoplePage | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const requestId = useRef(0);

  const fetchPage = useCallback(
    async (offset: number) => {
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      const sp = new URLSearchParams({ limit: String(PEOPLE_LIMIT), offset: String(offset) });
      const { from, to } = rangeToDates(range);
      if (from) sp.set('date_from', from);
      if (to) sp.set('date_to', to);
      // Nobody signed in is nobody to list.
      if (role && role !== 'guest') sp.set('role', role);
      if (search) sp.set('q', search);
      try {
        const res = await authedFetch(`${API_URL}/activities/people/?${sp}`);
        if (!res.ok) throw new Error(`The server could not load the people list (error ${res.status}).`);
        const data: PeoplePage = await res.json();
        if (id !== requestId.current) return;
        setPage(data);
        setPeople((prev) => (offset === 0 ? data.results : [...prev, ...data.results]));
      } catch (e: any) {
        if (id === requestId.current) setError(friendlyError(e?.message));
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [range, role, search],
  );

  useEffect(() => {
    if (visible) fetchPage(0);
  }, [visible, fetchPage]);

  const rangeLabel = RANGES.find((r) => r.key === range)?.label ?? '';
  const roleLabel = role && role !== 'guest' ? ROLES.find((r) => r.value === role)?.label : 'Everyone';
  const oldApp = page?.versions.find((v) => v.version === '')?.people ?? 0;

  const header = page ? (
    <View>
      <View style={ins.peopleRow}>
        <View style={ins.peopleTile}>
          <Text style={ins.peopleNumber}>{page.count}</Text>
          <Text style={ins.peopleLabel}>people seen</Text>
        </View>
        <View style={ins.peopleTile}>
          <Text style={ins.peopleNumber}>{page.app_people}</Text>
          <Text style={ins.peopleLabel}>on the app</Text>
        </View>
        <View style={ins.peopleTile}>
          <Text style={ins.peopleNumber}>{page.web_people}</Text>
          <Text style={ins.peopleLabel}>on the website</Text>
        </View>
      </View>
      {page.versions.length > 0 ? (
        <View style={ins.card}>
          <View style={ins.titleRow}>
            <Ionicons name="phone-portrait-outline" size={16} color={colors.primaryDark} />
            <Text style={ins.title}>App versions on phones</Text>
          </View>
          {page.versions.map((v) => (
            <View key={v.version || 'old'} style={ins.row}>
              <Text style={[ins.label, ins.rowText]}>{v.version ? `App ${v.version}` : 'Old app (before version reporting)'}</Text>
              <Text style={ins.value}>{v.people}</Text>
            </View>
          ))}
          {oldApp > 0 ? (
            <Text style={ppl.hint}>
              {plural(oldApp, 'person', 'people')} still on an old build: they need the new APK.
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  ) : null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={detailModal.overlay} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity
          style={[detailModal.sheet, ppl.sheet]}
          activeOpacity={1}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={detailModal.handle} />
          <View style={detailModal.header}>
            <View style={[detailModal.iconCircle, { backgroundColor: colors.primaryTint }]}>
              <Ionicons name="people-outline" size={24} color={colors.primaryDark} />
            </View>
            <View style={detailModal.headerTextCol}>
              <Text style={detailModal.title}>People</Text>
              <Text style={detailModal.subtitle}>
                {roleLabel} · {rangeLabel === 'All' ? 'All time' : rangeLabel}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={detailModal.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={20} color={colors.ink} />
            </TouchableOpacity>
          </View>

          <View style={[styles.searchBox, ppl.search]}>
            <Ionicons name="search" size={17} color={colors.muted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Name or phone number"
              placeholderTextColor={colors.muted}
              value={input}
              onChangeText={setInput}
              onSubmitEditing={() => setSearch(input.trim())}
              returnKeyType="search"
            />
            {input.length > 0 ? (
              <TouchableOpacity
                onPress={() => { setInput(''); setSearch(''); }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={18} color={colors.muted} />
              </TouchableOpacity>
            ) : null}
          </View>

          <FlatList
            style={ppl.list}
            data={people}
            keyExtractor={(p) => String(p.id)}
            renderItem={({ item }) => (
              <PersonRow person={item} onPress={() => onShowPerson(item.id, item.name || item.username)} />
            )}
            ListHeaderComponent={header}
            onEndReached={() => {
              if (!loading && page && people.length < page.count) fetchPage(people.length);
            }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              loading ? <ActivityIndicator style={{ padding: 20 }} color={colors.primary} /> : null
            }
            ListEmptyComponent={
              loading ? null : error ? (
                <Text style={ins.error}>{error}</Text>
              ) : (
                <Text style={ins.empty}>Nobody was seen in this period.</Text>
              )
            }
          />
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const ppl = StyleSheet.create({
  sheet: { height: '85%' },
  search: { marginBottom: 10 },
  list: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.lineSoft,
  },
  rowMain: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, fontSize: fontSize.sm, fontWeight: '800', color: colors.ink },
  role: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primaryDark,
    backgroundColor: colors.primaryTint,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  meta: { fontSize: fontSize.xs, color: colors.muted, marginTop: 2 },
  errorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerBg,
  },
  errorText: { fontSize: 11, fontWeight: '800', color: colors.danger },
  hint: { fontSize: fontSize.xs, color: colors.warningText, marginTop: 6 },
});

// ─── Main screen ──────────────────────────────────────────────────────────────

export const AdminActivityScreen: React.FC = () => {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const requestId = useRef(0);
  const busy = useRef(false);

  const [range, setRange] = useState<RangeKey>('all');
  const [category, setCategory] = useState('');
  const [role, setRole] = useState('');
  const [person, setPerson] = useState<{ id: number; name: string } | null>(null);
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});
  const [showInsights, setShowInsights] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [totalAll, setTotalAll] = useState(0);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<ActivityEntry | null>(null);

  const load = useCallback(
    async (reset = false) => {
      const off = reset ? 0 : offset;
      if (!reset && (!hasMore || error || busy.current)) return;
      const id = ++requestId.current;
      busy.current = true;
      if (reset) {
        setOffset(0);
        setHasMore(true);
      }
      setLoading(true);
      try {
        const token = await getAuthToken();
        const sp = new URLSearchParams({ limit: String(LIMIT), offset: String(off) });
        if (category) sp.set('category', category);
        if (role) sp.set('role', role);
        if (person) sp.set('actor_id', String(person.id));
        if (search) sp.set('q', search);
        const { from, to } = rangeToDates(range);
        if (from) sp.set('date_from', from);
        if (to) sp.set('date_to', to);
        const res = await fetch(`${API_URL}/activities/?${sp}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          let detail = '';
          try {
            const body = await res.json();
            if (typeof body?.detail === 'string') detail = body.detail;
          } catch {
            // Not JSON: status code fallback
          }
          throw new Error(
            detail ||
              (res.status === 401 || res.status === 403
                ? 'You do not have permission to view the activity log.'
                : `The server could not load the activity log (error ${res.status}).`),
          );
        }
        const data: {
          count: number;
          counts?: Record<string, number>;
          role_counts?: Record<string, number>;
          total_all?: number;
          results: ActivityEntry[];
        } = await res.json();
        if (id !== requestId.current) return;
        setError(null);
        setTotal(data.count);
        setCounts(data.counts ?? {});
        setRoleCounts(data.role_counts ?? {});
        setTotalAll(data.total_all ?? data.count);
        if (reset) {
          setEntries(data.results);
        } else {
          setEntries((prev) => [...prev, ...data.results]);
        }
        setHasMore(off + LIMIT < data.count);
        setOffset(off + LIMIT);
      } catch (e: any) {
        if (id !== requestId.current) return;
        console.error(e);
        setError(friendlyError(e?.message));
      } finally {
        if (id === requestId.current) {
          busy.current = false;
          setLoading(false);
          setLoadedOnce(true);
          setRefreshing(false);
        }
      }
    },
    [offset, hasMore, error, category, role, person, search, range],
  );

  useEffect(() => {
    load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, role, person, search, range]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load(true);
  }, [load]);

  if (loading && !loadedOnce) {
    return <LoadingScreen message="Loading activity log…" />;
  }

  const hasActiveFilters =
    category !== '' || role !== '' || person !== null || search !== '' || range !== 'all';
  const roleTotal = Object.values(roleCounts).reduce((sum, n) => sum + n, 0);

  return (
    <View style={styles.container}>
      {/* ── Polished Unified Filter Header ── */}
      <View style={styles.headerContainer}>
        {/* Quick Date Range Segmented Bar */}
        <View style={styles.segmentedControl}>
          {RANGES.map((r) => {
            const active = range === r.key;
            return (
              <TouchableOpacity
                key={r.key}
                style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                onPress={() => setRange(r.key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                  {r.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Categories: Smooth Single-Row Horizontal Scroll (Replaces 3-row wrapping) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryScroll}
        >
          {CATEGORIES.map((c) => {
            const active = category === c.value;
            const n = c.value === '' ? totalAll : (counts[c.value] ?? 0);
            const urgent = URGENT_CATEGORIES.has(c.value) && n > 0;
            return (
              <TouchableOpacity
                key={c.value}
                style={[
                  styles.categoryChip,
                  active && styles.categoryChipActive,
                  urgent && !active && styles.categoryChipUrgent,
                  urgent && active && styles.categoryChipActiveUrgent,
                ]}
                onPress={() => setCategory(c.value)}
                activeOpacity={0.75}
              >
                <Ionicons
                  name={c.icon}
                  size={15}
                  color={active ? colors.white : urgent ? colors.danger : colors.muted}
                />
                <Text
                  style={[
                    styles.categoryChipText,
                    active && styles.categoryChipTextActive,
                    urgent && !active && styles.categoryChipTextUrgent,
                  ]}
                >
                  {c.label}
                </Text>
                <View
                  style={[
                    styles.categoryCountBadge,
                    active && styles.categoryCountBadgeActive,
                    urgent && !active && styles.categoryCountBadgeUrgent,
                  ]}
                >
                  <Text
                    style={[
                      styles.categoryCountText,
                      active && styles.categoryCountTextActive,
                      urgent && !active && styles.categoryCountTextUrgent,
                    ]}
                  >
                    {n}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Who did it */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryScroll}
        >
          {ROLES.map((r) => {
            const active = role === r.value;
            const n = r.value === '' ? roleTotal : (roleCounts[r.value] ?? 0);
            return (
              <TouchableOpacity
                key={r.value || 'everyone'}
                style={[styles.roleChip, active && styles.roleChipActive]}
                onPress={() => setRole(r.value)}
                activeOpacity={0.75}
              >
                <Ionicons name={r.icon} size={14} color={active ? colors.primaryDark : colors.muted} />
                <Text style={[styles.roleChipText, active && styles.roleChipTextActive]}>
                  {r.label} {n}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Search Bar */}
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={17} color={colors.muted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search action, person or item..."
              placeholderTextColor={colors.muted}
              value={searchInput}
              onChangeText={setSearchInput}
              onSubmitEditing={() => setSearch(searchInput.trim())}
              returnKeyType="search"
            />
            {searchInput.length > 0 ? (
              <TouchableOpacity
                onPress={() => {
                  setSearch('');
                  setSearchInput('');
                }}
                style={styles.clearIconBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={18} color={colors.muted} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* Record Count & Reset Filters Bar */}
        <View style={styles.countRow}>
          <View style={styles.countBadgeWrap}>
            <Ionicons name="document-text-outline" size={13} color={colors.primary} />
            <Text style={styles.countText}>{total.toLocaleString()} records</Text>
          </View>
          {person ? (
            <TouchableOpacity style={styles.personChip} onPress={() => setPerson(null)}>
              <Text style={styles.personChipText} numberOfLines={1}>Only {person.name}</Text>
              <Ionicons name="close" size={12} color={colors.primaryDark} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={styles.resetFiltersBtn} onPress={() => setShowPeople(true)}>
            <Ionicons name="people-outline" size={12} color={colors.primary} />
            <Text style={styles.resetFiltersText}>People</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.resetFiltersBtn} onPress={() => setShowInsights(true)}>
            <Ionicons name="stats-chart-outline" size={12} color={colors.primary} />
            <Text style={styles.resetFiltersText}>Insights</Text>
          </TouchableOpacity>
          {hasActiveFilters && (
            <TouchableOpacity
              style={styles.resetFiltersBtn}
              onPress={() => {
                setCategory('');
                setRole('');
                setPerson(null);
                setSearch('');
                setSearchInput('');
                setRange('all');
              }}
            >
              <Ionicons name="refresh-outline" size={12} color={colors.primary} />
              <Text style={styles.resetFiltersText}>Reset filters</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Error banner */}
      {error && entries.length > 0 ? (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={20} color={colors.danger} />
          <Text style={styles.errorBannerText}>{error}</Text>
          <TouchableOpacity onPress={() => load(true)} style={styles.errorRetry}>
            <Text style={styles.errorRetryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* List */}
      <FlatList
        data={entries}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          <ActivityRow item={item} onPress={() => setSelectedEntry(item)} />
        )}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
        onEndReached={() => load(false)}
        onEndReachedThreshold={0.3}
        ListFooterComponent={
          loading && !refreshing && entries.length > 0 ? (
            <ActivityIndicator style={{ padding: 20 }} color={colors.primary} />
          ) : null
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={styles.emptySpinner} color={colors.primary} />
          ) : error ? (
            <ErrorState
              title="Could not load the activity log"
              message={error}
              onRetry={() => load(true)}
            />
          ) : (
            <EmptyState
              icon="document-text-outline"
              title="No activity records found"
              text="Nothing was recorded for this period or filter. Try a wider date range or another category."
            />
          )
        }
      />

      {/* Detailed Inspection Modal */}
      <ActivityDetailModal
        item={selectedEntry}
        onClose={() => setSelectedEntry(null)}
        onShowPerson={(id, name) => {
          setSelectedEntry(null);
          setPerson({ id, name });
        }}
      />
      <InsightsModal
        visible={showInsights}
        range={range}
        onClose={() => setShowInsights(false)}
        onShowPerson={(id, name) => {
          setShowInsights(false);
          setPerson({ id, name });
        }}
      />
      <PeopleModal
        visible={showPeople}
        range={range}
        role={role}
        onClose={() => setShowPeople(false)}
        onShowPerson={(id, name) => {
          setShowPeople(false);
          setPerson({ id, name });
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },

  // Unified top header container
  headerContainer: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 8,
  },

  // Segmented date range bar
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderRadius: radius.pill,
    padding: 3,
    marginHorizontal: pagePadding,
    borderWidth: 1,
    borderColor: colors.line,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: {
    backgroundColor: colors.primary,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  segmentTextActive: {
    color: colors.white,
    fontWeight: '800',
  },

  // Horizontal category scroll
  categoryScroll: {
    paddingHorizontal: pagePadding,
    gap: 8,
    alignItems: 'center',
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceTint,
  },
  categoryChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryChipUrgent: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerLine,
  },
  categoryChipActiveUrgent: {
    backgroundColor: colors.danger,
    borderColor: colors.danger,
  },
  categoryChipText: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.ink,
  },
  categoryChipTextActive: {
    color: colors.white,
  },
  categoryChipTextUrgent: {
    color: colors.danger,
  },
  categoryCountBadge: {
    minWidth: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.line,
  },
  categoryCountBadgeActive: {
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  categoryCountBadgeUrgent: {
    backgroundColor: colors.surface,
  },
  categoryCountText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
  },
  categoryCountTextActive: {
    color: colors.white,
  },
  categoryCountTextUrgent: {
    color: colors.danger,
  },

  // Search row
  searchRow: {
    paddingHorizontal: pagePadding,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    paddingHorizontal: 12,
    backgroundColor: colors.bg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
  },
  searchInput: {
    flex: 1,
    fontSize: fontSize.sm,
    color: colors.ink,
    paddingVertical: 0,
  },
  clearIconBtn: {
    padding: 2,
  },

  // Records & filter reset row
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  roleChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryTint,
  },
  roleChipText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.textSecondary },
  roleChipTextActive: { color: colors.primaryDark },
  personChip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryTint,
  },
  personChipText: { flexShrink: 1, fontSize: 11, fontWeight: '700', color: colors.primaryDark },
  countRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: pagePadding + 4,
    paddingTop: 2,
  },
  countBadgeWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  countText: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.muted,
  },
  resetFiltersBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryTint,
  },
  resetFiltersText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },

  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: pagePadding,
    marginTop: space.sm,
    marginBottom: space.sm,
    padding: space.md,
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.dangerLine,
  },
  errorBannerText: { flex: 1, fontSize: fontSize.xs, color: colors.danger, lineHeight: 17 },
  errorRetry: { minHeight: 40, paddingHorizontal: space.sm, justifyContent: 'center' },
  errorRetryText: { fontSize: fontSize.sm, fontWeight: '800', color: colors.primary },

  list: { paddingHorizontal: pagePadding, paddingTop: space.md, paddingBottom: space.xxl, flexGrow: 1 },
  emptySpinner: { paddingTop: 48 },
});
