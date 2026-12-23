import { Alert, Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { API_URL } from '../constants/config';
import { getAuthToken } from './authService';

/**
 * Downloads a PDF from the API and hands it to the OS share sheet, which is how
 * a statement or receipt reaches WhatsApp.
 *
 * A `wa.me` deep link can only carry text — WhatsApp does not accept file
 * attachments from a URL — so sending the actual document has to go through the
 * native share sheet. The user picks WhatsApp (or email, or Drive) from there.
 */
export async function downloadAndShare(
  path: string,
  filename: string,
  dialogTitle = 'Share document',
): Promise<boolean> {
  try {
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Sharing unavailable', 'This device cannot share files.');
      return false;
    }

    const token = await getAuthToken();
    if (!token) {
      Alert.alert('Session expired', 'Please sign in again.');
      return false;
    }

    // Cache, not documents: these are disposable copies the OS may reclaim.
    const destination = new File(Paths.cache, filename);
    if (destination.exists) {
      destination.delete(); // stale copy from an earlier share
    }

    const downloaded = await File.downloadFileAsync(
      `${API_URL}${path}`,
      destination,
      {
        headers: { Authorization: `Bearer ${token}` },
        idempotent: true,
      },
    );

    await Sharing.shareAsync(downloaded.uri, {
      mimeType: 'application/pdf',
      // iOS needs the uniform type identifier to offer the right apps.
      UTI: 'com.adobe.pdf',
      dialogTitle,
    });
    return true;
  } catch (e: any) {
    console.error('Document open failed:', e);
    const raw = String(e?.message || '');
    const isForbidden = raw.includes('403');
    Alert.alert(
      isForbidden ? 'Permission denied' : 'Could not open document',
      isForbidden
        ? 'You do not have permission to print or share this receipt. Ask an admin to enable access.'
        : raw || 'The document could not be downloaded. Please try again.',
    );
    return false;
  }
}

/** What part of a statement to put in the PDF. Matches the on-screen filters. */
export type StatementPdfFilters = {
  start?: string;
  end?: string;
  source?: string;
  kind?: string;
};

function statementPdf(userId: number, customerName: string, filters?: StatementPdfFilters) {
  const params = new URLSearchParams();
  if (filters?.start) params.set('start', filters.start);
  if (filters?.end) params.set('end', filters.end);
  if (filters?.source) params.set('source', filters.source);
  if (filters?.kind) params.set('kind', filters.kind);
  const query = params.toString();
  const safeName = customerName
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'customer';
  // Dated, because the recipient keeps the file: two statements for the same
  // customer must not collide in a WhatsApp thread or a downloads folder.
  const asOf = filters?.end || new Date().toISOString().slice(0, 10);
  return {
    path: `/ledger/customers/${userId}/statement.pdf${query ? `?${query}` : ''}`,
    name: `statement-${safeName}-${asOf}`,
  };
}

/** Statement PDF for one customer, sent through the share sheet (WhatsApp etc.). */
export function shareCustomerStatement(
  userId: number,
  customerName: string,
  filters?: StatementPdfFilters,
): Promise<boolean> {
  const { path, name } = statementPdf(userId, customerName, filters);
  return downloadAndShare(path, `${name}.pdf`, `Statement — ${customerName}`);
}

/**
 * The same PDF opened for printing. The OS sheet offers Print (and a printer
 * app or "Save as PDF"), so this is the share sheet under a print title.
 */
export function printCustomerStatement(
  userId: number,
  customerName: string,
  filters?: StatementPdfFilters,
): Promise<boolean> {
  const { path, name } = statementPdf(userId, customerName, filters);
  return downloadAndShare(path, `${name}-print.pdf`, `Print statement — ${customerName}`);
}

/** Receipt PDF for one payment entry. */
export function sharePaymentReceipt(
  entryId: number,
  receiptNumber?: string | null,
): Promise<boolean> {
  const name = (receiptNumber || `entry-${entryId}`).replace(/[^a-zA-Z0-9-]/g, '');
  return downloadAndShare(
    `/ledger/entries/${entryId}/receipt/?action=share`,
    `receipt-${name}.pdf`,
    'Send receipt',
  );
}

/** Payment receipt PDF opened for printing. */
export function printPaymentReceipt(
  entryId: number,
  receiptNumber?: string | null,
): Promise<boolean> {
  const name = (receiptNumber || `entry-${entryId}`).replace(/[^a-zA-Z0-9-]/g, '');
  return downloadAndShare(
    `/ledger/entries/${entryId}/receipt/?action=print`,
    `receipt-${name}-print.pdf`,
    'Print receipt',
  );
}

/** Order receipt PDF opened via OS print/preview sheet. Enforces backend can_print_receipt. */
export function printOrderReceipt(orderId: number): Promise<boolean> {
  return downloadAndShare(
    `/orders/${orderId}/receipt/?action=print`,
    `receipt-order-${orderId}-print.pdf`,
    `Print receipt — Order #${orderId}`,
  );
}

/** Order receipt PDF shared with customer via OS share sheet (WhatsApp, etc.). Enforces backend can_share_receipt. */
export function shareOrderReceipt(orderId: number): Promise<boolean> {
  return downloadAndShare(
    `/orders/${orderId}/receipt/?action=share`,
    `receipt-order-${orderId}.pdf`,
    `Share receipt — Order #${orderId}`,
  );
}

export const isSharingSupported = Platform.OS !== 'web';
