import type { AdminOrder, BusinessInfo } from "./types";
import { ordersApi, ledgerApi } from "./api";
import { formatPrice } from "./format";

function escapeHtml(raw: string | number | null | undefined): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Verifies live backend permission (`GET /orders/<id>/receipt/?action=print`)
 * and opens the browser print dialog using an isolated styled print iframe.
 */
export async function printOrderReceipt(order: AdminOrder, business?: BusinessInfo | null): Promise<void> {
  // Backend check first: enforces dynamic per-account rights and writes the audit log.
  await ordersApi.verifyReceiptAccess(order.id, "print");

  let biz = business;
  if (!biz) {
    try {
      biz = await ledgerApi.business();
    } catch {
      biz = null;
    }
  }

  const businessName = escapeHtml(biz?.name || "Century Sip");
  const businessAddress = escapeHtml(biz?.address || "");
  const businessPhone = escapeHtml(biz?.phone || "");
  const customerName = escapeHtml(order.customer_name || order.guest_name || "Customer");
  const customerPhone = escapeHtml(order.customer_phone || order.guest_phone || "—");
  const shippingAddress = escapeHtml(order.shipping_address || "—");
  const riderName = escapeHtml(order.assigned_delivery_boy_name || "—");
  const placedAt = escapeHtml(
    new Date(order.created_at).toLocaleString("en-PK", {
      dateStyle: "medium",
      timeStyle: "short",
    })
  );

  const itemsHtml = order.items
    .map((item) => {
      const name = escapeHtml(item.product_details?.name || `Product #${item.product_id ?? ""}`);
      const qty = Number(item.quantity || 0);
      const unit = Number(item.price || 0);
      const lineTotal = qty * unit;
      return `
        <tr>
          <td>${name}</td>
          <td class="num">${qty}</td>
          <td class="num">${escapeHtml(formatPrice(lineTotal))}</td>
        </tr>
      `;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Receipt #${order.id}</title>
<style>
  @page { margin: 10mm; }
  * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; }
  body { margin: 0; padding: 16px; max-width: 380px; margin-inline: auto; font-size: 12px; line-height: 1.45; }
  .center { text-align: center; }
  h1 { margin: 0; font-size: 18px; font-weight: 800; }
  .muted { color: #4b5563; font-size: 11px; }
  .rule { border-top: 1px dashed #9ca3af; margin: 10px 0; }
  .meta { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
  .meta td { padding: 2px 0; vertical-align: top; }
  .meta td:first-child { color: #4b5563; width: 38%; }
  .meta td:last-child { text-align: right; font-weight: 600; }
  table.items { width: 100%; border-collapse: collapse; }
  table.items th { border-bottom: 1px solid #111827; text-align: left; padding: 4px 0; font-size: 11px; text-transform: uppercase; }
  table.items td { padding: 5px 0; border-bottom: 1px solid #e5e7eb; }
  table.items .num { text-align: right; white-space: nowrap; }
  .total-row { display: flex; justify-content: space-between; font-size: 15px; font-weight: 800; padding-top: 6px; }
  .sub-row { display: flex; justify-content: space-between; font-size: 12px; color: #374151; padding-top: 3px; }
  .badge { display: inline-block; padding: 2px 8px; border: 1px solid #111827; border-radius: 999px; font-size: 10px; font-weight: 700; text-transform: uppercase; margin-top: 6px; }
</style>
</head>
<body>
  <div class="center">
    <h1>${businessName}</h1>
    ${businessAddress ? `<div class="muted">${businessAddress}</div>` : ""}
    ${businessPhone ? `<div class="muted">${businessPhone}</div>` : ""}
    <div class="badge">Order Receipt · #${order.id}</div>
  </div>
  <div class="rule"></div>
  <table class="meta">
    <tr><td>Receipt No</td><td>ORD-${String(order.id).padStart(6, "0")}</td></tr>
    <tr><td>Date</td><td>${placedAt}</td></tr>
    <tr><td>Customer</td><td>${customerName}</td></tr>
    <tr><td>Phone</td><td>${customerPhone}</td></tr>
    <tr><td>Address</td><td>${shippingAddress}</td></tr>
    <tr><td>Rider</td><td>${riderName}</td></tr>
    <tr><td>Status</td><td>${escapeHtml(order.delivery_status || order.status)}</td></tr>
    <tr><td>Payment</td><td>${escapeHtml(order.payment_method)} · ${order.is_paid ? "Paid" : "Unpaid"}</td></tr>
  </table>
  <div class="rule"></div>
  <table class="items">
    <thead>
      <tr>
        <th>Item</th>
        <th class="num">Qty</th>
        <th class="num">Total</th>
      </tr>
    </thead>
    <tbody>
      ${itemsHtml}
    </tbody>
  </table>
  <div class="rule"></div>
  <div class="total-row">
    <span>Order Total</span>
    <span>${escapeHtml(formatPrice(order.total_price))}</span>
  </div>
  ${Number(order.cash_amount || 0) > 0 ? `
  <div class="sub-row">
    <span>Cash Received</span>
    <span>${escapeHtml(formatPrice(order.cash_amount ?? 0))}</span>
  </div>` : ""}
  <div class="rule"></div>
  <div class="center muted" style="margin-top: 8px;">
    Thank you for your business!<br/>
    System generated receipt.
  </div>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      try {
        iframe.remove();
      } catch {
        /* ignore */
      }
    }, 1000);
  };

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  };
  iframe.srcdoc = html;
}
