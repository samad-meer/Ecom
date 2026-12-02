import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, fontSize, radius, space } from '../theme';
import { useOnline } from '../offline/network';
import { useSavedDataSince } from '../offline/cache';
import { discardWrite, flushOutbox, OutboxItem, retryWrite, useOutbox } from '../offline/outbox';
import type { PendingFlag } from '../offline/pending';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "3:42 PM" today, "2 Dec, 3:42 PM" before that. */
const when = (t: number) => {
  const d = new Date(t);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}, ${time}`;
};

type Strip = { tone: 'offline' | 'sync' | 'problem'; icon: keyof typeof Ionicons.glyphMap; text: string };

/**
 * The offline strip at the top of the app, and the list of changes waiting to
 * be sent.
 *
 * The strip takes over the status bar's space and tells the screens below that
 * there is none left (SafeAreaInsetsContext, top 0), so headers do not add the
 * gap a second time. The context provider is always rendered, shown or not:
 * swapping it in and out would rebuild the whole navigator and lose every
 * screen's state.
 */
export const OfflineFrame: React.FC<{ children: React.ReactNode; enabled: boolean }> = ({ children, enabled }) => {
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const savedSince = useSavedDataSince();
  const outbox = useOutbox();
  const [reviewOpen, setReviewOpen] = useState(false);

  const waiting = outbox.filter((it) => it.status === 'pending').length;
  const failed = outbox.filter((it) => it.status === 'failed').length;

  let strip: Strip | null = null;
  if (!enabled) {
    strip = null;
  } else if (failed) {
    strip = { tone: 'problem', icon: 'alert-circle', text: `${plural(failed, 'change was', 'changes were')} not accepted. Tap to review.` };
  } else if (!online) {
    strip = {
      tone: 'offline',
      icon: 'cloud-offline',
      text: waiting
        ? `Offline · ${plural(waiting, 'change', 'changes')} saved on this phone`
        : 'Offline · showing saved data',
    };
  } else if (waiting) {
    strip = { tone: 'sync', icon: 'cloud-upload', text: `Sending ${plural(waiting, 'saved change', 'saved changes')}…` };
  } else if (savedSince) {
    strip = { tone: 'offline', icon: 'cloud-offline', text: `Server not reachable · showing data from ${when(savedSince)}` };
  }

  const childInsets = useMemo(
    () => (strip ? { ...insets, top: 0 } : insets),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [insets, !!strip],
  );

  const stripColors = strip ? STRIP_COLORS[strip.tone] : null;

  return (
    <View style={styles.frame}>
      {strip && stripColors ? (
        <Pressable
          onPress={() => { if (outbox.length) setReviewOpen(true); }}
          style={[styles.strip, { paddingTop: insets.top + 6, backgroundColor: stripColors.bg }]}
          accessibilityRole={outbox.length ? 'button' : undefined}
          accessibilityLabel={strip.text}
        >
          {strip.tone === 'sync'
            ? <ActivityIndicator size="small" color={stripColors.fg} />
            : <Ionicons name={strip.icon} size={16} color={stripColors.fg} />}
          <Text style={[styles.stripText, { color: stripColors.fg }]} numberOfLines={1}>{strip.text}</Text>
          {outbox.length ? <Ionicons name="chevron-forward" size={16} color={stripColors.fg} /> : null}
        </Pressable>
      ) : null}
      <SafeAreaInsetsContext.Provider value={childInsets}>
        {children}
      </SafeAreaInsetsContext.Provider>
      <OutboxReview visible={reviewOpen} items={outbox} online={online} onClose={() => setReviewOpen(false)} />
    </View>
  );
};

const STRIP_COLORS = {
  offline: { bg: colors.ink, fg: colors.white },
  sync: { bg: colors.primary, fg: colors.white },
  problem: { bg: colors.danger, fg: colors.white },
} as const;

/** Every change of this user that has not reached the server, oldest first. */
const OutboxReview: React.FC<{
  visible: boolean; items: OutboxItem[]; online: boolean; onClose: () => void;
}> = ({ visible, items, online, onClose }) => {
  const insets = useSafeAreaInsets();
  const waiting = items.filter((it) => it.status === 'pending').length;

  const confirmDiscard = (item: OutboxItem) => {
    Alert.alert(
      'Discard this change?',
      `"${item.label}" will not be sent to the server. This cannot be undone.`,
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => { void discardWrite(item.id); } },
      ],
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.sheetBackdrop}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Changes on this phone</Text>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close" hitSlop={12}>
              <Ionicons name="close" size={24} color={colors.ink} />
            </TouchableOpacity>
          </View>
          <Text style={styles.sheetHint}>
            {online
              ? 'These are sent to the server one by one, oldest first.'
              : 'You are offline. These will be sent automatically when the internet is back.'}
          </Text>

          <ScrollView style={styles.sheetList}>
            {items.length === 0 ? (
              <Text style={styles.empty}>Everything has been sent.</Text>
            ) : items.map((item) => (
              <View key={item.id} style={[styles.row, item.status === 'failed' && styles.rowFailed]}>
                <View style={styles.rowTop}>
                  <Ionicons
                    name={item.status === 'failed' ? 'alert-circle' : 'time-outline'}
                    size={18}
                    color={item.status === 'failed' ? colors.danger : colors.primary}
                  />
                  <Text style={styles.rowLabel}>{item.label}</Text>
                </View>
                <Text style={styles.rowMeta}>
                  Saved {when(item.createdAt)}
                  {item.status === 'failed' ? ' · not accepted' : ' · waiting to send'}
                </Text>
                {item.status === 'failed' && item.error ? (
                  <Text style={styles.rowError}>{item.error}</Text>
                ) : null}
                <View style={styles.rowActions}>
                  {item.status === 'failed' ? (
                    <TouchableOpacity style={styles.btn} onPress={() => { void retryWrite(item.id); }}>
                      <Text style={styles.btnText}>Send again</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={() => confirmDiscard(item)}>
                    <Text style={[styles.btnText, styles.btnGhostText]}>Discard</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </ScrollView>

          {online && waiting > 0 ? (
            <TouchableOpacity style={styles.sendNow} onPress={() => { void flushOutbox(); }}>
              <Ionicons name="cloud-upload" size={18} color={colors.white} />
              <Text style={styles.sendNowText}>Send now</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};

/** A small tag on a list row whose change has not reached the server yet. */
export const PendingChip: React.FC<{ flag?: PendingFlag }> = ({ flag }) => {
  if (!flag) return null;
  const failed = flag === 'failed';
  return (
    <View style={[styles.chip, failed ? styles.chipFailed : styles.chipWaiting]}>
      <Ionicons
        name={failed ? 'alert-circle' : 'cloud-upload-outline'}
        size={12}
        color={failed ? colors.danger : colors.primary}
      />
      <Text style={[styles.chipText, { color: failed ? colors.danger : colors.primary }]}>
        {failed ? 'Not sent' : 'Waiting to send'}
      </Text>
    </View>
  );
};

/** The full explanation, for the top of a detail screen. */
export const PendingNotice: React.FC<{ flag: PendingFlag; outboxId?: string }> = ({ flag, outboxId }) => {
  const outbox = useOutbox();
  const item = outbox.find((it) => it.id === outboxId);
  const failed = flag === 'failed';
  return (
    <View style={[styles.notice, failed ? styles.noticeFailed : styles.noticeWaiting]}>
      <Ionicons
        name={failed ? 'alert-circle' : 'cloud-upload'}
        size={20}
        color={failed ? colors.danger : colors.primary}
      />
      <View style={{ flex: 1 }}>
        <Text style={styles.noticeTitle}>
          {failed ? 'The server did not accept this change' : 'Saved on this phone'}
        </Text>
        <Text style={styles.noticeText}>
          {failed
            ? item?.error || 'Open the list at the top of the screen to send it again or discard it.'
            : 'It will be sent automatically when the internet is back. Nothing else to do.'}
        </Text>
        {failed && item ? (
          <View style={styles.rowActions}>
            <TouchableOpacity style={styles.btn} onPress={() => { void retryWrite(item.id); }}>
              <Text style={styles.btnText}>Send again</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  frame: { flex: 1 },
  strip: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.lg, paddingBottom: 8,
  },
  stripText: { flex: 1, fontSize: fontSize.sm, fontWeight: '700' },

  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(10,31,68,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    paddingHorizontal: space.lg, paddingTop: space.lg, maxHeight: '85%',
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: fontSize.lg, fontWeight: '800', color: colors.ink },
  sheetHint: { fontSize: fontSize.sm, color: colors.muted, marginTop: space.xs, marginBottom: space.md },
  sheetList: { flexGrow: 0 },
  empty: { fontSize: fontSize.md, color: colors.muted, paddingVertical: space.xl, textAlign: 'center' },

  row: {
    backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.md,
    marginBottom: space.sm, borderWidth: 1, borderColor: colors.line,
  },
  rowFailed: { borderColor: colors.dangerLine, backgroundColor: colors.dangerBg },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  rowLabel: { flex: 1, fontSize: fontSize.md, fontWeight: '700', color: colors.ink },
  rowMeta: { fontSize: fontSize.xs, color: colors.muted, marginTop: space.xs },
  rowError: { fontSize: fontSize.sm, color: colors.danger, marginTop: space.xs },
  rowActions: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },

  btn: {
    backgroundColor: colors.primary, borderRadius: radius.md,
    paddingHorizontal: space.lg, paddingVertical: space.sm,
  },
  btnText: { color: colors.white, fontWeight: '700', fontSize: fontSize.sm },
  btnGhost: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  btnGhostText: { color: colors.ink },

  sendNow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
    backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: space.md, marginTop: space.md,
  },
  sendNowText: { color: colors.white, fontWeight: '800', fontSize: fontSize.md },

  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start',
    borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1,
  },
  chipWaiting: { backgroundColor: colors.primaryTint, borderColor: colors.primarySoft },
  chipFailed: { backgroundColor: colors.dangerBg, borderColor: colors.dangerLine },
  chipText: { fontSize: fontSize.xs, fontWeight: '700' },

  notice: {
    flexDirection: 'row', gap: space.md, borderRadius: radius.lg, padding: space.md,
    margin: space.lg, marginBottom: 0, borderWidth: 1,
  },
  noticeWaiting: { backgroundColor: colors.primaryTint, borderColor: colors.primarySoft },
  noticeFailed: { backgroundColor: colors.dangerBg, borderColor: colors.dangerLine },
  noticeTitle: { fontSize: fontSize.md, fontWeight: '800', color: colors.ink },
  noticeText: { fontSize: fontSize.sm, color: colors.textSecondary, marginTop: 2 },
});
