import { colors, radius } from '../../theme';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SheetScrollView } from '../../components/KeyboardAwareScrollView';
import { CalendarModal } from '../../components/CalendarModal';
import { friendlyError } from '../../components/ui';
import {
  adminService, LedgerEntry, ManualEntryInput, ReceivableSort,
} from '../../services/adminService';

/**
 * Bottom sheets for the customer ledger: the extra receivables filters, the
 * opening balance / adjustment / refund form, and voiding a wrong entry.
 */

const money = (value: string | number | null | undefined) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '—';
  return `PKR ${Math.abs(n).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
};

export const sheet = StyleSheet.create({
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
  intro: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: '700', color: colors.textSecondary, marginBottom: 8, marginTop: 18 },
  hint: { fontSize: 12, color: colors.muted, marginTop: 6, lineHeight: 17 },
  input: {
    height: 50, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md,
    paddingHorizontal: 14, fontSize: 16, color: colors.ink, backgroundColor: colors.surfaceTint,
  },
  amountInput: { height: 58, fontSize: 24, fontWeight: '800' },
  row: { flexDirection: 'row', gap: 10 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, justifyContent: 'center',
    borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  chipTextActive: { color: colors.white },
  choice: {
    flex: 1, minHeight: 64, padding: 12, borderRadius: radius.md, gap: 4,
    borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.surface,
  },
  choiceActive: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  choiceText: { fontSize: 14, fontWeight: '800', color: colors.ink },
  dirBtn: {
    flex: 1, minHeight: 52, paddingHorizontal: 12, borderRadius: radius.md,
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.surface,
  },
  dirOwes: { borderColor: colors.danger, backgroundColor: colors.dangerBg },
  dirCredit: { borderColor: colors.success, backgroundColor: colors.successBg },
  dirText: { flex: 1, fontSize: 14, fontWeight: '800', color: colors.ink },
  dateBtn: {
    height: 50, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md,
    paddingHorizontal: 14, backgroundColor: colors.surfaceTint,
    flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  dateText: { flex: 1, fontSize: 16, color: colors.ink },
  preview: {
    marginTop: 16, padding: 12, borderRadius: radius.md, backgroundColor: colors.surfaceTint,
    borderWidth: 1, borderColor: colors.line,
  },
  previewText: { fontSize: 14, color: colors.ink, lineHeight: 20 },
  submit: {
    marginTop: 24, height: 54, backgroundColor: colors.primary, borderRadius: radius.md,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  submitDanger: { backgroundColor: colors.danger },
  submitText: { color: colors.white, fontSize: 16, fontWeight: '800' },
  secondary: {
    marginTop: 10, height: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
    alignItems: 'center', justifyContent: 'center',
  },
  secondaryText: { fontSize: 15, fontWeight: '800', color: colors.textSecondary },
});

function SheetFrame({
  visible, title, onClose, children,
}: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={sheet.overlay}>
        <View style={sheet.body}>
          <View style={sheet.header}>
            <Text style={sheet.title}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={sheet.closeBtn} accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <SheetScrollView keyboardShouldPersistTaps="handled">{children}</SheetScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={[sheet.chip, active && sheet.chipActive]}
      onPress={onPress}
      accessibilityState={{ selected: active }}
    >
      <Text style={[sheet.chipText, active && sheet.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

// ─── More filters for the receivables list ────────────────────────────────────

export interface MoreFilters {
  area: string;
  minBalance: string;
  maxBalance: string;
  bottles: '' | 'held' | 'none';
  noPaymentDays: number | null;
  sort: ReceivableSort;
}

export const EMPTY_MORE_FILTERS: MoreFilters = {
  area: '', minBalance: '', maxBalance: '', bottles: '', noPaymentDays: null, sort: 'balance_desc',
};

/** How many of the extra filters are switched on, for the badge on the button. */
export const countMoreFilters = (f: MoreFilters) =>
  [f.area, f.minBalance, f.maxBalance, f.bottles, f.noPaymentDays, f.sort !== 'balance_desc' ? 'x' : '']
    .filter(v => v !== '' && v !== null).length;

const SORTS: { key: ReceivableSort; label: string }[] = [
  { key: 'balance_desc', label: 'Most owed' },
  { key: 'balance_asc', label: 'Least owed' },
  { key: 'last_payment', label: 'Longest unpaid' },
  { key: 'name', label: 'Name A–Z' },
  { key: 'code', label: 'Account code' },
  { key: 'bottles_desc', label: 'Most bottles' },
];

const NO_PAYMENT_DAYS = [7, 15, 30, 60, 90];

export function ReceivableFilterSheet({
  visible, value, areas, onApply, onClose,
}: {
  visible: boolean;
  value: MoreFilters;
  areas: string[];
  onApply: (next: MoreFilters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<MoreFilters>(value);
  useEffect(() => { if (visible) setDraft(value); }, [visible, value]);
  const set = <K extends keyof MoreFilters>(key: K, v: MoreFilters[K]) =>
    setDraft(d => ({ ...d, [key]: v }));

  return (
    <SheetFrame visible={visible} title="Filter customers" onClose={onClose}>
      <Text style={[sheet.label, { marginTop: 0 }]}>Area</Text>
      <View style={sheet.chipWrap}>
        <Chip label="All areas" active={!draft.area} onPress={() => set('area', '')} />
        {areas.map(a => (
          <Chip key={a} label={a} active={draft.area === a} onPress={() => set('area', draft.area === a ? '' : a)} />
        ))}
      </View>
      {areas.length === 0 && (
        <Text style={sheet.hint}>No areas set up yet. Use the address search above instead.</Text>
      )}

      <Text style={sheet.label}>Amount owed (PKR)</Text>
      <View style={sheet.row}>
        <TextInput
          style={[sheet.input, { flex: 1 }]} keyboardType="number-pad" placeholder="From"
          placeholderTextColor={colors.muted} value={draft.minBalance}
          onChangeText={v => set('minBalance', v.replace(/[^0-9.]/g, ''))}
        />
        <TextInput
          style={[sheet.input, { flex: 1 }]} keyboardType="number-pad" placeholder="To"
          placeholderTextColor={colors.muted} value={draft.maxBalance}
          onChangeText={v => set('maxBalance', v.replace(/[^0-9.]/g, ''))}
        />
      </View>

      <Text style={sheet.label}>No payment in</Text>
      <View style={sheet.chipWrap}>
        <Chip label="Any time" active={draft.noPaymentDays === null} onPress={() => set('noPaymentDays', null)} />
        {NO_PAYMENT_DAYS.map(d => (
          <Chip
            key={d} label={`${d} days`} active={draft.noPaymentDays === d}
            onPress={() => set('noPaymentDays', draft.noPaymentDays === d ? null : d)}
          />
        ))}
      </View>
      <Text style={sheet.hint}>Customers who have never paid are included.</Text>

      <Text style={sheet.label}>Bottles</Text>
      <View style={sheet.chipWrap}>
        <Chip label="Any" active={!draft.bottles} onPress={() => set('bottles', '')} />
        <Chip label="Holding bottles" active={draft.bottles === 'held'} onPress={() => set('bottles', 'held')} />
        <Chip label="No bottles" active={draft.bottles === 'none'} onPress={() => set('bottles', 'none')} />
      </View>

      <Text style={sheet.label}>Sort by</Text>
      <View style={sheet.chipWrap}>
        {SORTS.map(s => (
          <Chip key={s.key} label={s.label} active={draft.sort === s.key} onPress={() => set('sort', s.key)} />
        ))}
      </View>

      <TouchableOpacity style={sheet.submit} onPress={() => { onApply(draft); onClose(); }}>
        <Ionicons name="funnel" size={18} color={colors.white} />
        <Text style={sheet.submitText}>Show customers</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={sheet.secondary}
        onPress={() => { onApply(EMPTY_MORE_FILTERS); onClose(); }}
      >
        <Text style={sheet.secondaryText}>Clear these filters</Text>
      </TouchableOpacity>
    </SheetFrame>
  );
}

// ─── Opening balance / adjustment / refund ────────────────────────────────────

type EntryType = ManualEntryInput['entry_type'];

const ENTRY_TYPES: {
  key: EntryType; label: string; icon: keyof typeof Ionicons.glyphMap; hint: string; description: string;
}[] = [
  {
    key: 'opening', label: 'Opening\nbalance', icon: 'time-outline',
    hint: 'Old dues or credit from before the app, and bottles they already hold.',
    description: 'Opening balance',
  },
  {
    key: 'adjustment', label: 'Adjustment', icon: 'construct-outline',
    hint: 'Correct a mistake, write off a small amount, or add a missed charge.',
    description: '',
  },
  {
    key: 'refund', label: 'Refund', icon: 'return-down-back-outline',
    hint: 'Money paid back to the customer. Reduces their credit.',
    description: 'Refund paid to customer',
  },
];

export function ManualEntrySheet({
  visible, customer, onClose, onPosted,
}: {
  visible: boolean;
  customer: { id: number; name: string } | null;
  onClose: () => void;
  onPosted: (entry: LedgerEntry) => void;
}) {
  const [type, setType] = useState<EntryType>('opening');
  const [direction, setDirection] = useState<'owes' | 'credit'>('owes');
  const [amount, setAmount] = useState('');
  const [bottles, setBottles] = useState('');
  const [description, setDescription] = useState('Opening balance');
  const [entryDate, setEntryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setType('opening'); setDirection('owes'); setAmount(''); setBottles('');
      setDescription('Opening balance'); setEntryDate(''); setNotes('');
    }
  }, [visible]);

  if (!customer) return null;

  const current = ENTRY_TYPES.find(t => t.key === type)!;

  const pickType = (next: EntryType) => {
    // Swap in the new default only if the admin has not written their own.
    if (!description.trim() || description === current.description) {
      setDescription(ENTRY_TYPES.find(t => t.key === next)!.description);
    }
    setType(next);
    if (next === 'refund') setDirection('owes');
  };

  const value = parseFloat(amount);
  const hasAmount = Number.isFinite(value) && value > 0;
  const bottleCount = parseInt(bottles, 10);
  const hasBottles = Number.isFinite(bottleCount) && bottleCount !== 0;

  const submit = async () => {
    if (!hasAmount && !hasBottles) {
      Alert.alert('Nothing to save', 'Enter an amount greater than zero, or a bottle count.');
      return;
    }
    if (!description.trim()) {
      Alert.alert('Description needed', 'Write a short description — it is printed on the statement.');
      return;
    }
    // Stored credit-positive: what the customer owes is negative.
    const signed = hasAmount ? (direction === 'owes' ? -value : value) : 0;
    const payload: ManualEntryInput = {
      customer_id: customer.id,
      entry_type: type,
      amount: signed.toFixed(2),
      description: description.trim(),
      entry_date: entryDate || undefined,
      notes: notes.trim() || undefined,
    };
    if (hasBottles) {
      if (bottleCount > 0) payload.bottles_out = bottleCount;
      else payload.bottles_in = -bottleCount;
    }

    setSaving(true);
    try {
      const entry = await adminService.postLedgerEntry(payload);
      onPosted(entry);
      onClose();
      Alert.alert('Saved', `${current.label.replace('\n', ' ')} recorded for ${customer.name}.`);
    } catch (e: any) {
      Alert.alert('Could not save', friendlyError(e?.message));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetFrame visible={visible} title="Adjust balance" onClose={onClose}>
      <Text style={sheet.intro}>
        For <Text style={{ fontWeight: '800', color: colors.ink }}>{customer.name}</Text>. Every entry
        stays on the statement; a wrong one is voided, never deleted.
      </Text>

      <Text style={sheet.label}>What is this?</Text>
      <View style={sheet.row}>
        {ENTRY_TYPES.map(t => (
          <TouchableOpacity
            key={t.key}
            style={[sheet.choice, type === t.key && sheet.choiceActive]}
            onPress={() => pickType(t.key)}
            accessibilityState={{ selected: type === t.key }}
          >
            <Ionicons name={t.icon} size={20} color={type === t.key ? colors.primary : colors.muted} />
            <Text style={sheet.choiceText}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={sheet.hint}>{current.hint}</Text>

      {type !== 'refund' && (
        <>
          <Text style={sheet.label}>Which way?</Text>
          <View style={sheet.row}>
            <TouchableOpacity
              style={[sheet.dirBtn, direction === 'owes' && sheet.dirOwes]}
              onPress={() => setDirection('owes')}
            >
              <Ionicons name="arrow-up-circle" size={20} color={colors.danger} />
              <Text style={sheet.dirText}>{type === 'opening' ? 'Customer owes us' : 'Add to what they owe'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[sheet.dirBtn, direction === 'credit' && sheet.dirCredit]}
              onPress={() => setDirection('credit')}
            >
              <Ionicons name="arrow-down-circle" size={20} color={colors.success} />
              <Text style={sheet.dirText}>{type === 'opening' ? 'Customer has credit' : 'Reduce what they owe'}</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      <Text style={sheet.label}>Amount (PKR)</Text>
      <TextInput
        style={[sheet.input, sheet.amountInput]}
        value={amount}
        onChangeText={v => setAmount(v.replace(/[^0-9.]/g, ''))}
        keyboardType="decimal-pad"
        placeholder="0"
        placeholderTextColor={colors.muted}
      />

      {type !== 'refund' && (
        <>
          <Text style={sheet.label}>
            {type === 'opening' ? 'Bottles they already hold (optional)' : 'Bottle correction (optional)'}
          </Text>
          <TextInput
            style={sheet.input}
            value={bottles}
            onChangeText={v => setBottles(v.replace(/[^0-9-]/g, ''))}
            keyboardType="numbers-and-punctuation"
            placeholder={type === 'opening' ? 'e.g. 4' : 'e.g. 2, or -2 for fewer'}
            placeholderTextColor={colors.muted}
          />
        </>
      )}

      <Text style={sheet.label}>Description (printed on the statement)</Text>
      <TextInput
        style={sheet.input}
        value={description}
        onChangeText={setDescription}
        maxLength={255}
        placeholder="e.g. Old dues from register"
        placeholderTextColor={colors.muted}
      />

      <Text style={sheet.label}>Date</Text>
      <TouchableOpacity style={sheet.dateBtn} onPress={() => setCalendarOpen(true)}>
        <Ionicons name="calendar-outline" size={18} color={colors.primary} />
        <Text style={sheet.dateText}>{entryDate || 'Today'}</Text>
        {!!entryDate && (
          <TouchableOpacity onPress={() => setEntryDate('')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </TouchableOpacity>
        )}
      </TouchableOpacity>

      <Text style={sheet.label}>Notes (not printed)</Text>
      <TextInput
        style={sheet.input} value={notes} onChangeText={setNotes}
        placeholder="Optional" placeholderTextColor={colors.muted}
      />

      {hasAmount && (
        <View style={sheet.preview}>
          <Text style={sheet.previewText}>
            {direction === 'owes'
              ? <>Adds <Text style={{ fontWeight: '800', color: colors.danger }}>{money(value)}</Text> to what {customer.name} owes.</>
              : <>Takes <Text style={{ fontWeight: '800', color: colors.success }}>{money(value)}</Text> off what {customer.name} owes.</>}
          </Text>
        </View>
      )}

      <TouchableOpacity style={[sheet.submit, saving && { opacity: 0.6 }]} onPress={submit} disabled={saving}>
        {saving
          ? <ActivityIndicator color={colors.white} />
          : <><Ionicons name="checkmark-circle" size={20} color={colors.white} />
              <Text style={sheet.submitText}>Save entry</Text></>}
      </TouchableOpacity>

      <CalendarModal
        visible={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        selectedDate={entryDate || undefined}
        title="Entry date"
        onSelectDate={(d) => { setEntryDate(d); setCalendarOpen(false); }}
      />
    </SheetFrame>
  );
}

// ─── Void a wrong entry ───────────────────────────────────────────────────────

export function VoidEntrySheet({
  entry, onClose, onVoided,
}: {
  entry: LedgerEntry | null;
  onClose: () => void;
  onVoided: () => void;
}) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (entry) setReason(''); }, [entry]);

  if (!entry) return null;

  const submit = async () => {
    if (!reason.trim()) {
      Alert.alert('Reason needed', 'Say why this entry is wrong. It is kept with the record.');
      return;
    }
    setSaving(true);
    try {
      await adminService.voidLedgerEntry(entry.id, reason.trim());
      onVoided();
      onClose();
      Alert.alert('Entry voided', 'A reversing line was added. Both stay on the statement.');
    } catch (e: any) {
      Alert.alert('Could not void', friendlyError(e?.message));
    } finally {
      setSaving(false);
    }
  };

  const isCredit = Number(entry.amount) > 0;
  return (
    <SheetFrame visible title="Void entry" onClose={onClose}>
      <View style={sheet.preview}>
        <Text style={[sheet.previewText, { fontWeight: '800' }]}>
          {entry.document_label} · {entry.entry_date}
        </Text>
        <Text style={sheet.previewText}>
          {entry.item_label || entry.description}
        </Text>
        <Text style={[sheet.previewText, { fontWeight: '800', color: isCredit ? colors.success : colors.danger }]}>
          {isCredit ? 'Credit ' : 'Charge '}{money(entry.amount)}
        </Text>
      </View>
      <Text style={sheet.hint}>
        The entry is not deleted. A reversing line cancels it out, and both stay on the
        statement. A voided online payment goes back on the list to check.
      </Text>

      <Text style={sheet.label}>Reason</Text>
      <TextInput
        style={sheet.input}
        value={reason}
        onChangeText={setReason}
        maxLength={255}
        placeholder="e.g. Recorded twice by mistake"
        placeholderTextColor={colors.muted}
        autoFocus
      />

      <TouchableOpacity
        style={[sheet.submit, sheet.submitDanger, saving && { opacity: 0.6 }]}
        onPress={submit}
        disabled={saving}
      >
        {saving
          ? <ActivityIndicator color={colors.white} />
          : <><Ionicons name="ban" size={20} color={colors.white} />
              <Text style={sheet.submitText}>Void this entry</Text></>}
      </TouchableOpacity>
    </SheetFrame>
  );
}
