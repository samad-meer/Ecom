"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, MapPin, MessageCircle, Search, Wallet, X } from "lucide-react";
import type {
  Area, Receivable, ReceivableFilters, ReceivableSort, ReceivableStatus,
} from "@/lib/types";
import { formatPrice } from "@/lib/format";
import { areasApi } from "@/lib/api";
import { Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { balanceReminderMessage, canWhatsApp, openWhatsApp } from "@/lib/whatsapp";
import { cn } from "@/lib/cn";
import { useReceivables, useWaitingClaimCount } from "../hooks/useLedger";
import { CustomerStatement } from "./CustomerStatement";
import { PaymentClaimsPanel } from "./PaymentClaimsPanel";

const STATUS_OPTIONS: { key: ReceivableStatus; label: string }[] = [
  { key: "owing", label: "Owing" },
  { key: "credit", label: "In credit" },
  { key: "settled", label: "Settled" },
  { key: "all", label: "Everyone" },
];

const SORT_OPTIONS: { key: ReceivableSort; label: string }[] = [
  { key: "balance_desc", label: "Most owed first" },
  { key: "balance_asc", label: "Least owed first" },
  { key: "last_payment", label: "Longest without paying" },
  { key: "name", label: "Name A–Z" },
  { key: "code", label: "Account code" },
  { key: "bottles_desc", label: "Most bottles held" },
];

const NO_PAYMENT_OPTIONS = [7, 15, 30, 60, 90];

/** The value the user typed, but only once they stop typing for a moment. */
function useDebounced<T>(value: T, ms = 350): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

function SearchBox({
  icon: Icon, value, onChange, placeholder,
}: {
  icon: typeof Search; value: string; onChange: (v: string) => void; placeholder: string;
}) {
  return (
    <div className="relative min-w-[220px] flex-1">
      <Icon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-mist/40" />
      <input
        className="input w-full pl-10 pr-9"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          onClick={() => onChange("")}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-mist/40 hover:text-mist"
          title="Clear"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

const DEFAULT_FILTERS = { status: "owing" as ReceivableStatus, sort: "balance_desc" as ReceivableSort };

function ReceivablesTable({ onOpen }: { onOpen: (id: number) => void }) {
  const [customer, setCustomer] = useState("");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState("");
  const [status, setStatus] = useState<ReceivableStatus>(DEFAULT_FILTERS.status);
  const [minBalance, setMinBalance] = useState("");
  const [maxBalance, setMaxBalance] = useState("");
  const [bottles, setBottles] = useState<"" | "held" | "none">("");
  const [noPaymentDays, setNoPaymentDays] = useState("");
  const [sort, setSort] = useState<ReceivableSort>(DEFAULT_FILTERS.sort);
  const [areas, setAreas] = useState<Area[]>([]);

  useEffect(() => {
    areasApi.list().then(setAreas).catch(() => setAreas([]));
  }, []);

  // Typed fields wait for a pause; picked ones apply at once.
  const typed = useDebounced({ customer, address, minBalance, maxBalance });
  const filters: ReceivableFilters = {
    customer: typed.customer || undefined,
    address: typed.address || undefined,
    area: area || undefined,
    status,
    min_balance: typed.minBalance || undefined,
    max_balance: typed.maxBalance || undefined,
    bottles: bottles || undefined,
    no_payment_days: noPaymentDays ? Number(noPaymentDays) : undefined,
    sort,
  };
  const { data, loading, error } = useReceivables(filters);

  const rows = data?.results ?? [];
  const totalOwed = data?.summary
    ? Number(data.summary.total_owed)
    : rows.reduce((sum, r) => sum + Math.max(Number(r.balance), 0), 0);
  const totalCredit = data?.summary ? Number(data.summary.total_credit) : 0;
  const count = data?.count ?? rows.length;

  const narrowed =
    !!(customer || address || area || minBalance || maxBalance || bottles || noPaymentDays)
    || status !== DEFAULT_FILTERS.status
    || sort !== DEFAULT_FILTERS.sort;

  const clearAll = () => {
    setCustomer(""); setAddress(""); setArea("");
    setStatus(DEFAULT_FILTERS.status); setMinBalance(""); setMaxBalance("");
    setBottles(""); setNoPaymentDays(""); setSort(DEFAULT_FILTERS.sort);
  };

  const message = (r: Receivable) =>
    balanceReminderMessage({
      customerName: r.name,
      balance: Number(r.balance),
      bottlesHeld: r.bottles_held,
    });

  const selectClass = "input w-auto py-1.5 text-sm";

  return (
    <div className="flex flex-col gap-4">
      {/* Who and where */}
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox
          icon={Search} value={customer} onChange={setCustomer}
          placeholder="Customer: name, code or phone…"
        />
        <SearchBox
          icon={MapPin} value={address} onChange={setAddress}
          placeholder="Address: house, block, street…"
        />
        <select value={area} onChange={(e) => setArea(e.target.value)} className={cn(selectClass, "py-2")}>
          <option value="">All areas</option>
          {areas.map((a) => <option key={a.id} value={a.name}>{a.name}</option>)}
        </select>
      </div>

      {/* How much and how long */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/5 p-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_OPTIONS.map((s) => (
            <button
              key={s.key}
              onClick={() => setStatus(s.key)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-sm font-medium transition",
                status === s.key
                  ? "border-sky-400/40 bg-sky-400/15 text-sky-200"
                  : "border-white/10 text-mist/60 hover:text-mist"
              )}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-xs uppercase tracking-wide text-mist/40">Owes</span>
          <input
            type="number" min="0" inputMode="numeric" placeholder="min"
            className="input w-24 py-1.5 text-sm"
            value={minBalance} onChange={(e) => setMinBalance(e.target.value)}
          />
          <span className="text-mist/30">–</span>
          <input
            type="number" min="0" inputMode="numeric" placeholder="max"
            className="input w-24 py-1.5 text-sm"
            value={maxBalance} onChange={(e) => setMaxBalance(e.target.value)}
          />
        </div>

        <select value={noPaymentDays} onChange={(e) => setNoPaymentDays(e.target.value)} className={selectClass}>
          <option value="">Any last payment</option>
          {NO_PAYMENT_OPTIONS.map((d) => (
            <option key={d} value={d}>No payment in {d} days</option>
          ))}
        </select>

        <select
          value={bottles}
          onChange={(e) => setBottles(e.target.value as "" | "held" | "none")}
          className={selectClass}
        >
          <option value="">Any bottles</option>
          <option value="held">Holding bottles</option>
          <option value="none">No bottles held</option>
        </select>

        <select value={sort} onChange={(e) => setSort(e.target.value as ReceivableSort)} className={selectClass}>
          {SORT_OPTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>

        {narrowed && (
          <button onClick={clearAll} className="ml-auto text-sm text-mist/50 underline transition hover:text-mist">
            Clear filters
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14" />)}
        </div>
      ) : error ? (
        <Card className="border-rose-400/30 p-6 text-center text-rose-200">{error}</Card>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title={narrowed ? "No customers match" : "Nobody owes anything"}
          description={
            narrowed
              ? "Try a different name or address, or clear a filter."
              : "Every account is settled or in credit."
          }
        />
      ) : (
        <>
          <p className="text-sm text-mist/50">
            {count} customer{count === 1 ? "" : "s"}
            {totalOwed > 0 && (
              <> · <span className="font-semibold text-rose-300">{formatPrice(totalOwed)}</span> outstanding</>
            )}
            {totalCredit > 0 && (
              <> · <span className="font-semibold text-emerald-300">{formatPrice(totalCredit)}</span> in credit</>
            )}
            {count > rows.length && <> · showing the first {rows.length}</>}
          </p>
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead>
                  <tr className="border-b border-white/10 bg-white/5 text-left text-xs uppercase tracking-wide text-mist/40">
                    <th className="px-3 py-2.5 font-medium">Code</th>
                    <th className="px-3 py-2.5 font-medium">Customer</th>
                    <th className="px-3 py-2.5 font-medium">Address</th>
                    <th className="px-3 py-2.5 font-medium">Phone</th>
                    <th className="px-3 py-2.5 text-right font-medium">Bottles</th>
                    <th className="px-3 py-2.5 font-medium">Last payment</th>
                    <th className="px-3 py-2.5 text-right font-medium">Balance</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const balance = Number(r.balance);
                    return (
                      <tr
                        key={r.id}
                        onClick={() => onOpen(r.id)}
                        className="cursor-pointer border-b border-white/5 hover:bg-white/5"
                      >
                        <td className="px-3 py-2.5 text-mist/40">{r.customer_code || "–"}</td>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-mist">{r.name}</p>
                          <p className="text-xs text-mist/40">@{r.username}</p>
                        </td>
                        <td className="max-w-[240px] px-3 py-2.5">
                          <p className="truncate text-mist/60" title={r.address || undefined}>
                            {r.address || <span className="text-mist/25">–</span>}
                          </p>
                          {r.area && <p className="truncate text-xs text-mist/40">{r.area}</p>}
                        </td>
                        <td className="px-3 py-2.5 text-mist/60">{r.phone || "–"}</td>
                        <td className="px-3 py-2.5 text-right text-mist/60">
                          {r.bottles_held || <span className="text-mist/25">–</span>}
                        </td>
                        <td className="px-3 py-2.5 text-mist/50">{r.last_payment_date || "Never"}</td>
                        <td className={cn(
                          "px-3 py-2.5 text-right font-bold",
                          balance > 0 ? "text-rose-300" : balance < 0 ? "text-emerald-300" : "text-mist/40"
                        )}>
                          {balance === 0 ? "Settled" : formatPrice(Math.abs(balance))}
                        </td>
                        <td className="px-3 py-2.5">
                          {canWhatsApp(r.phone) && (
                            <button
                              onClick={(e) => { e.stopPropagation(); openWhatsApp(r.phone, message(r)); }}
                              className="rounded p-1.5 text-mist/40 transition hover:bg-white/10 hover:text-emerald-300"
                              title="Send a balance reminder on WhatsApp"
                            >
                              <MessageCircle size={15} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function LedgerLanding({ onOpen }: { onOpen: (id: number) => void }) {
  const [view, setView] = useState<"balances" | "online">("balances");
  const waiting = useWaitingClaimCount();
  const waitingCount = waiting.data?.count ?? 0;

  const tabClass = (active: boolean) => cn(
    "rounded-full border px-4 py-2 text-sm font-medium transition",
    active
      ? "border-sky-400/40 bg-sky-400/15 text-sky-200"
      : "border-white/10 text-mist/60 hover:text-mist"
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setView("balances")} className={tabClass(view === "balances")}>
          Balances
        </button>
        <button onClick={() => setView("online")} className={tabClass(view === "online")}>
          Online payments
          {waitingCount > 0 && (
            <span className="ml-2 rounded-full bg-amber-400/20 px-2 py-0.5 text-xs text-amber-200">
              {waitingCount}
            </span>
          )}
        </button>
      </div>
      {view === "balances" ? (
        <ReceivablesTable onOpen={onOpen} />
      ) : (
        <PaymentClaimsPanel onOpen={onOpen} onChanged={waiting.reload} />
      )}
    </div>
  );
}

function LedgerPageInner() {
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("customer");
  const userId = selected ? Number(selected) : null;

  // Deep-linked via ?customer=<id> rather than a dynamic route, so the
  // receivables list stays the landing page and the URL is still shareable.
  const open = (id: number) => router.push(`/manage/ledger?customer=${id}`);
  const back = () => router.push("/manage/ledger");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={BookOpen}
        title="Customer Ledger"
        subtitle="Balances, statements, payments and receipts"
      />
      {userId ? (
        <CustomerStatement userId={userId} onBack={back} />
      ) : (
        <LedgerLanding onOpen={open} />
      )}
    </div>
  );
}

export function LedgerPage() {
  // useSearchParams needs a Suspense boundary under static export.
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <LedgerPageInner />
    </Suspense>
  );
}
