"use client";

import { useState, useCallback, useEffect } from "react";
import { Printer, Share2, Receipt, Search, ShieldAlert, Package } from "lucide-react";
import type { AdminOrder } from "@/lib/types";
import { ordersApi } from "@/lib/api";
import { printOrderReceipt } from "@/lib/receipts";
import { formatPrice } from "@/lib/format";
import { useAuth } from "@/context/AuthContext";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { Button, Card, PageHeader, Skeleton, useToast } from "@/components/ui";
import { OrderStatusBadge } from "./OrderStatusBadge";

export function StaffReceiptsPage() {
  const { user, loading: authLoading } = useAuth();
  const notify = useToast();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const canPrint = Boolean(user?.can_print_receipt);
  const canShare = Boolean(user?.can_share_receipt);
  const allowed = Boolean(user && (user.is_staff || user.user_type === "staff" || user.user_type === "admin") && (canPrint || canShare));

  const load = useCallback(async () => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await ordersApi.staffList({
        search: debouncedSearch || undefined,
      });
      setOrders(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load orders.");
    } finally {
      setLoading(false);
    }
  }, [allowed, debouncedSearch]);

  useEffect(() => {
    if (!authLoading) void load();
  }, [authLoading, load]);

  if (authLoading) {
    return (
      <div className="mx-auto max-w-5xl p-4 flex flex-col gap-3">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
      </div>
    );
  }

  if (!allowed) {
    return (
      <Card className="mx-auto max-w-md p-10 text-center">
        <ShieldAlert size={40} className="mx-auto text-rose-300" />
        <h2 className="mt-3 text-xl font-semibold text-mist">Receipt access disabled</h2>
        <p className="mt-1 text-sm text-mist/60">
          Ask an administrator to grant Print Receipt or Share Receipt permission on your account.
        </p>
      </Card>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4">
      <PageHeader
        icon={Receipt}
        title="Order Receipts"
        subtitle="Print or share itemized receipts with customers"
      />

      <div className="relative max-w-md">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-mist/40" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search order #, customer, phone, address…"
          className="input w-full py-2 pl-9 pr-3 text-sm"
        />
      </div>

      {loading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
        </div>
      ) : error ? (
        <Card className="border-rose-400/30 p-6 text-center text-rose-200">{error}</Card>
      ) : orders.length === 0 ? (
        <Card className="p-10 text-center text-mist/50">
          <Package size={32} className="mx-auto mb-2 opacity-40" />
          No matching orders found.
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {orders.map((order) => {
            const pKey = `print-${order.id}`;
            const sKey = `share-${order.id}`;
            return (
              <Card key={order.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-mist">Order #{order.id}</span>
                    <OrderStatusBadge status={order.status} />
                    <span className="text-xs text-mist/40">
                      {new Date(order.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-mist">
                    {order.customer_name}
                    {order.customer_phone ? ` · ${order.customer_phone}` : ""}
                  </p>
                  <p className="truncate text-xs text-mist/50">{order.shipping_address}</p>
                  <p className="mt-1 text-sm font-semibold text-wave">
                    {formatPrice(order.total_price)}
                    <span className="ml-2 text-xs font-normal text-mist/50">
                      ({order.items.length} item{order.items.length === 1 ? "" : "s"})
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canPrint && (
                    <Button
                      variant="ghost"
                      loading={busyKey === pKey}
                      onClick={async () => {
                        setBusyKey(pKey);
                        try {
                          await printOrderReceipt(order);
                        } catch (e) {
                          notify(e instanceof Error ? e.message : "Could not print receipt.", "error");
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="text-xs text-emerald-300"
                    >
                      <Printer size={14} /> Print Receipt
                    </Button>
                  )}
                  {canShare && (
                    <Button
                      variant="ghost"
                      loading={busyKey === sKey}
                      onClick={async () => {
                        setBusyKey(sKey);
                        try {
                          const outcome = await ordersApi.shareReceiptPdf(order.id, order.customer_name);
                          if (outcome === "downloaded") {
                            notify("Receipt PDF downloaded — attach it to share with customer.");
                          } else if (outcome === "shared") {
                            notify("Receipt shared with customer.");
                          }
                        } catch (e) {
                          notify(e instanceof Error ? e.message : "Could not share receipt.", "error");
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="text-xs text-sky-300"
                    >
                      <Share2 size={14} /> Share Receipt
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
