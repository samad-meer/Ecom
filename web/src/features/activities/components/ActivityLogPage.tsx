"use client";

import { useState, useCallback, useEffect, useRef, Fragment } from "react";
import {
  Activity, RefreshCw, Filter, Search, Calendar, Loader2, AlertTriangle,
  Smartphone, Globe, X, ChevronDown, ChevronRight, BarChart3, Bug, Download, Users, Phone, WifiOff,
} from "lucide-react";
import { apiDownload, apiFetch } from "@/lib/api/client";
import { Button, Card, Skeleton, useToast } from "@/components/ui";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { cn } from "@/lib/cn";

// ─── Types ────────────────────────────────────────────────────────────────────

interface ActivityLogEntry {
  id: number;
  timestamp: string;
  actor_id: number | null;
  actor_name: string;
  /** admin | staff | rider | customer | guest; blank on very old rows */
  actor_role: string;
  /** app | web | "" */
  source: string;
  category: string;
  action: string;
  target_type: string;
  target_id: number | null;
  target_label: string;
  details: Record<string, unknown>;
}

interface ActivityResponse {
  count: number;
  /** Per-category totals for the current filters except the category. */
  counts: Record<string, number>;
  /** Per-role totals for the current filters except the role. */
  role_counts?: Record<string, number>;
  total_all: number;
  results: ActivityLogEntry[];
}

interface Insights {
  top_searches: { query: string; count: number; no_results: number }[];
  searches_with_no_results: { query: string; count: number }[];
  top_viewed: { product_id: number | null; product: string; count: number }[];
  top_ordered: { product_id: number | null; product: string; quantity: number; orders: number }[];
  /** Older servers leave these two out. */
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

/** What each kind of connection trouble means. */
const CONNECTION_MEANING: Record<string, string> = {
  "No Internet": "no connection on the device",
  "Could Not Reach Server": "connected, but the server did not answer",
  "Server Too Slow": "gave up waiting for an answer",
};

interface Person {
  id: number;
  name: string;
  username: string;
  phone: string;
  role: string;
  last_seen_at: string | null;
  last_source: string;
  app_seen_at: string | null;
  /** "" with app_seen_at set: an app build from before version reporting. */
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

/** What it was about, in the order an admin scans them. The two that mean
 *  "go and fix something" sit last and turn red when not empty. */
const TABS: { key: string; label: string }[] = [
  { key: "",         label: "All" },
  { key: "order",    label: "Orders" },
  { key: "rider",    label: "Riders" },
  { key: "customer", label: "Customers" },
  { key: "shopping", label: "Shopping" },
  // Not part of "All": a person's visits show with the rest of what they did,
  // from the People list.
  { key: "screen",   label: "Screens" },
  { key: "product",  label: "Products" },
  { key: "user",     label: "Users" },
  { key: "settings", label: "Settings" },
  { key: "network",  label: "Connection" },
  { key: "error",    label: "Errors" },
  { key: "data",     label: "Data Issues" },
];
const URGENT_TABS = new Set(["error", "data"]);

/** Who did it. Combines with the tabs above. */
const ROLE_TABS: { key: string; label: string }[] = [
  { key: "",         label: "Everyone" },
  { key: "customer", label: "Customers" },
  { key: "rider",    label: "Riders" },
  { key: "staff",    label: "Staff" },
  { key: "admin",    label: "Admins" },
  { key: "guest",    label: "Not signed in" },
];

const ROLE_STYLE: Record<string, { label: string; cls: string }> = {
  customer: { label: "Customer", cls: "bg-purple-400/15 text-purple-300" },
  rider:    { label: "Rider",    cls: "bg-emerald-400/15 text-emerald-300" },
  staff:    { label: "Staff",    cls: "bg-amber-400/15 text-amber-300" },
  admin:    { label: "Admin",    cls: "bg-sky-400/15 text-sky-300" },
  guest:    { label: "Not signed in", cls: "bg-white/10 text-mist/50" },
};

// ─── Config ───────────────────────────────────────────────────────────────────

/** Local-date ISO string — using toISOString() here would shift by timezone. */
function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type RangeKey = "today" | "week" | "month" | "all";

/** Presets the admin reaches for constantly; `all` clears the date filter. */
const RANGES: { key: RangeKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This Week" },
  { key: "month", label: "This Month" },
  { key: "all", label: "All Time" },
];

function rangeToDates(key: RangeKey): { from: string; to: string } {
  const now = new Date();
  const today = isoDate(now);
  if (key === "today") return { from: today, to: today };
  if (key === "week") {
    // Week starts Monday — Sunday is 0, so shift it to the end.
    const day = (now.getDay() + 6) % 7;
    const monday = new Date(now);
    monday.setDate(now.getDate() - day);
    return { from: isoDate(monday), to: today };
  }
  if (key === "month") {
    return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
  }
  return { from: "", to: "" };
}

const CATEGORY_COLORS: Record<string, string> = {
  order:    "bg-blue-400/15 text-blue-300",
  rider:    "bg-emerald-400/15 text-emerald-300",
  customer: "bg-purple-400/15 text-purple-300",
  user:     "bg-amber-400/15 text-amber-300",
  settings: "bg-slate-400/15 text-slate-300",
  plant:    "bg-teal-400/15 text-teal-300",
  product:  "bg-cyan-400/15 text-cyan-300",
  shopping: "bg-indigo-400/15 text-indigo-300",
  screen:   "bg-white/10 text-mist/70",
  network:  "bg-orange-400/15 text-orange-300",
  error:    "bg-rose-400/20 text-rose-300",
  data:     "bg-rose-400/15 text-rose-300",
};

const ACTION_COLORS: Record<string, string> = {
  "Order Created":       "text-emerald-400",
  "Order Placed":        "text-emerald-400",
  "Order Delivered":     "text-emerald-400",
  "Order Cancelled":     "text-rose-400",
  "Order Hidden":        "text-mist/50",
  "Order Unhidden":      "text-mist/70",
  "Rider Assigned":      "text-sky-400",
  "Delivery Completed":  "text-emerald-400",
  "Customer Created":    "text-purple-400",
  "Customer Updated":    "text-purple-300",
  "Staff Created":       "text-amber-400",
  "Password Changed":    "text-amber-300",
  "Password Reset by Admin": "text-rose-300",
  "Login Failed":        "text-rose-300",
  "Signed Up":           "text-emerald-300",
  // Errors and data issues — the rows that mean "go and look".
  "App Crashed":            "text-rose-400",
  "Screen Crashed":         "text-rose-400",
  "Server Error":           "text-rose-400",
  "App Error":              "text-rose-300",
  "Error Shown":            "text-rose-300",
  "Server Sent a Web Page": "text-rose-400",
  "Offline Change Refused": "text-amber-400",
  // Requests that never reached the server.
  "No Internet":            "text-orange-300",
  "Could Not Reach Server": "text-orange-400",
  "Server Too Slow":        "text-amber-400",
  "Opened Screen":          "text-mist/60",
  // Something a person tried that the server turned down, with the reason.
  "Order Failed":            "text-rose-400",
  "Order Change Refused":    "text-amber-400",
  "Delivery Update Refused": "text-amber-400",
  "Visit Not Saved":         "text-amber-400",
  "Sign Up Failed":          "text-amber-400",
  "Google Sign-In Failed":   "text-amber-400",
  "Address Not Saved":       "text-amber-300",
  "Profile Not Saved":       "text-amber-300",
  "Password Change Failed":  "text-amber-300",
  "Complaint Not Sent":      "text-rose-300",
  "Payment Action Refused":  "text-rose-300",
  "Action Refused":          "text-amber-300",
  "Duplicate Phone Blocked":           "text-rose-400",
  "Existing Customer Tried To Sign Up": "text-amber-400",
  "Invalid Phone Rejected":            "text-rose-300",
  "Incomplete Customer Record":        "text-amber-300",
};

const LIMIT = 50;
/** Detail values longer than this go in the expanded row, not inline. */
const INLINE_LIMIT = 80;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTs(ts: string) {
  return new Date(ts).toLocaleString("en-PK", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", then the date. */
function timeAgo(ts: string): string {
  const minutes = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return formatTs(ts);
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

function valueText(v: unknown): string {
  if (v === null || v === undefined) return "—";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

function CategoryBadge({ category }: { category: string }) {
  const cls = CATEGORY_COLORS[category] ?? "bg-white/10 text-mist/60";
  return (
    <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide", cls)}>
      {category}
    </span>
  );
}

/** Short details on the row itself; long ones (a crash's stack) wait for a click. */
function InlineDetails({ details }: { details: Record<string, unknown> }) {
  const entries = Object.entries(details ?? {}).filter(
    ([k, v]) => k !== "stack" && valueText(v).length <= INLINE_LIMIT
  );
  if (!entries.length) return null;
  return (
    <span className="ml-2 text-xs text-mist/35">
      {entries.map(([k, v]) => `${k}: ${valueText(v)}`).join(" · ")}
    </span>
  );
}

function hasLongDetails(details: Record<string, unknown>): boolean {
  return Object.entries(details ?? {}).some(
    ([k, v]) => k === "stack" || valueText(v).length > INLINE_LIMIT
  );
}

function Who({
  entry,
  onPick,
}: {
  entry: ActivityLogEntry;
  onPick: (id: number, name: string) => void;
}) {
  const role = ROLE_STYLE[entry.actor_role];
  const name = entry.actor_name || (entry.actor_role === "guest" ? "Not signed in" : "System");
  return (
    <div className="flex flex-col gap-1">
      {entry.actor_id ? (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onPick(entry.actor_id as number, name);
          }}
          className="text-left text-mist/80 underline-offset-2 hover:text-wave hover:underline"
          title={`Show only ${name}`}
        >
          {name}
        </button>
      ) : (
        <span className="text-mist/60">{name}</span>
      )}
      <span className="flex items-center gap-1.5">
        {role && entry.actor_role !== "guest" && (
          <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", role.cls)}>
            {role.label}
          </span>
        )}
        {entry.source === "app" && (
          <span className="flex items-center gap-1 text-[10px] text-mist/45" title="From the mobile app">
            <Smartphone size={11} /> App
          </span>
        )}
        {entry.source === "web" && (
          <span className="flex items-center gap-1 text-[10px] text-mist/45" title="From the website">
            <Globe size={11} /> Website
          </span>
        )}
      </span>
    </div>
  );
}

// ─── Insights ─────────────────────────────────────────────────────────────────

function InsightList({
  title,
  rows,
  empty,
}: {
  title: string;
  rows: { label: string; value: string; note?: string; quiet?: boolean }[];
  empty: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-mist/50">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs italic text-mist/30">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {rows.map((r, i) => (
            <li key={`${r.label}-${i}`} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-mist/80" title={r.label}>
                {r.label}
                {r.note && (
                  <span className={cn("ml-2 text-xs", r.quiet ? "text-mist/40" : "text-rose-300/80")}>
                    {r.note}
                  </span>
                )}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-wave">{r.value}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Customers who put something in the cart and then did not order: worth a call. */
function AbandonedCarts({
  carts,
  onPick,
}: {
  carts: NonNullable<Insights["abandoned_carts"]>;
  onPick: (id: number, name: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-mist/50">
        Left in the cart, no order{carts.count ? ` (${carts.count})` : ""}
      </h3>
      {carts.people.length === 0 ? (
        <p className="text-xs italic text-mist/30">
          Everyone who added something to the cart went on to order.
        </p>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {carts.people.map((c) => (
            <li key={c.actor_id} className="flex flex-col gap-1 rounded-xl bg-white/5 px-3 py-2.5 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <button
                  onClick={() => onPick(c.actor_id, c.name || "Customer")}
                  className="min-w-0 truncate text-left font-medium text-mist/90 underline-offset-2 hover:text-wave hover:underline"
                  title="Show only this customer's activity"
                >
                  {c.name || "Customer"}
                </button>
                <span className="shrink-0 text-xs text-mist/40" title={formatTs(c.last_add_at)}>
                  {timeAgo(c.last_add_at)}
                </span>
              </div>
              <div className="truncate text-xs text-mist/60" title={c.products.join(", ")}>
                {c.products.join(", ") || "—"}
              </div>
              {c.phone && (
                <a
                  href={`tel:${c.phone}`}
                  className="flex w-fit items-center gap-1 text-xs text-wave hover:underline"
                >
                  <Phone size={11} /> {c.phone}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function InsightsPanel({
  from,
  to,
  onPick,
}: {
  from: string;
  to: string;
  onPick: (id: number, name: string) => void;
}) {
  const [data, setData] = useState<Insights | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const sp = new URLSearchParams();
    if (from) sp.set("date_from", from);
    if (to) sp.set("date_to", to);
    apiFetch<Insights>(`/activities/insights/?${sp}`, { auth: true })
      .then((d) => {
        if (!active) return;
        setData(d);
        setFailed(false);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [from, to]);

  if (failed && !data) {
    return <Card className="p-4 text-sm text-rose-300">Could not load the insights.</Card>;
  }
  if (!data) {
    return (
      <Card className="p-4">
        <Skeleton className="h-24 w-full" />
      </Card>
    );
  }

  const people = data.active_people ?? {};
  return (
    <Card className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap gap-3">
        {(["customer", "rider", "staff", "admin"] as const).map((r) => (
          <div key={r} className="min-w-[110px] flex-1 rounded-xl bg-white/5 px-4 py-3">
            <div className="text-xl font-bold tabular-nums text-mist">{people[r] ?? 0}</div>
            <div className="text-xs text-mist/50">{ROLE_STYLE[r].label}s active</div>
          </div>
        ))}
        <div
          className={cn(
            "min-w-[110px] flex-1 rounded-xl px-4 py-3",
            data.errors.count > 0 ? "bg-rose-400/10" : "bg-white/5"
          )}
        >
          <div className={cn("flex items-center gap-2 text-xl font-bold tabular-nums", data.errors.count > 0 ? "text-rose-300" : "text-mist")}>
            <Bug size={16} /> {data.errors.count}
          </div>
          <div className="text-xs text-mist/50">
            Errors{data.errors.people ? `, ${plural(data.errors.people, "person", "people")}` : ""}
          </div>
        </div>
        {data.connection && (
          <div
            className={cn(
              "min-w-[110px] flex-1 rounded-xl px-4 py-3",
              data.connection.count > 0 ? "bg-orange-400/10" : "bg-white/5"
            )}
          >
            <div className={cn("flex items-center gap-2 text-xl font-bold tabular-nums", data.connection.count > 0 ? "text-orange-300" : "text-mist")}>
              <WifiOff size={16} /> {data.connection.count}
            </div>
            <div className="text-xs text-mist/50">
              Connection trouble{data.connection.people ? `, ${plural(data.connection.people, "person", "people")}` : ""}
            </div>
          </div>
        )}
      </div>

      {data.funnel && <Funnel steps={data.funnel} />}

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <InsightList
          title="Most searched"
          empty="No searches yet. They appear once people use the updated app and website."
          rows={data.top_searches.map((x) => ({
            label: x.query,
            value: `${x.count}×`,
            note: x.no_results ? `nothing found ${x.no_results}×` : undefined,
          }))}
        />
        <InsightList
          title="Searched, not in the shop"
          empty="Every search found something."
          rows={data.searches_with_no_results.map((x) => ({ label: x.query, value: `${x.count}×` }))}
        />
        <InsightList
          title="Most ordered"
          empty="No orders in this period."
          rows={data.top_ordered.map((x) => ({
            label: `${x.product} (${plural(x.orders, "order")})`,
            value: String(x.quantity),
          }))}
        />
        <InsightList
          title="Most viewed"
          empty="No product views reported yet."
          rows={data.top_viewed.map((x) => ({ label: x.product, value: `${x.count}×` }))}
        />
        {data.top_added && (
          <InsightList
            title="Most added to cart"
            empty="Nothing added to a cart yet."
            rows={data.top_added.map((x) => ({
              label: x.product,
              value: `${x.count}×`,
              note: `by ${plural(x.people, "person", "people")}`,
              quiet: true,
            }))}
          />
        )}
      </div>

      {data.abandoned_carts && <AbandonedCarts carts={data.abandoned_carts} onPick={onPick} />}

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {data.errors.top.length > 0 && (
          <InsightList
            title="Most common errors"
            empty=""
            rows={data.errors.top.map((x) => ({ label: x.error, value: `${x.count}×` }))}
          />
        )}
        {data.connection && data.connection.count > 0 && (
          <InsightList
            title="Connection trouble"
            empty=""
            rows={[
              ...Object.entries(data.connection.by_action).map(([action, n]) => ({
                label: action,
                value: `${n}×`,
                note: CONNECTION_MEANING[action],
                quiet: true,
              })),
              ...data.connection.top_requests.map((x) => ({
                label: x.request,
                value: `${x.count}×`,
                note: "failed most often",
              })),
            ]}
          />
        )}
        {data.top_screens && (
          <InsightList
            title="Most opened screens and pages"
            empty="No visits reported yet."
            rows={data.top_screens.map((x) => ({
              label: x.screen,
              value: `${x.count}×`,
              note: `by ${plural(x.people, "person", "people")}`,
              quiet: true,
            }))}
          />
        )}
      </div>
    </Card>
  );
}

/**
 * How far signed-in customers got towards an order, app and website together.
 * Each step is a share of those who opened the shop, so the step where the
 * number drops is where people give up.
 */
function Funnel({ steps }: { steps: { step: string; people: number }[] }) {
  const first = steps[0]?.people ?? 0;
  const top = Math.max(1, ...steps.map((s) => s.people));
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-mist/50">How far customers got</h3>
      {steps.every((s) => s.people === 0) ? (
        <p className="text-xs italic text-mist/30">
          No visits reported yet. They appear once customers use the latest app or the website.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {steps.map((s, i) => {
            const share = i > 0 && first > 0 ? Math.round((s.people / first) * 100) : null;
            return (
              <li
                key={s.step}
                className="grid grid-cols-[10rem_1fr_auto] items-center gap-3 rounded px-1 text-sm hover:bg-white/5"
                title={`${s.step}: ${plural(s.people, "person", "people")}${share !== null ? `, ${share}% of those who opened the shop` : ""}`}
              >
                <span className="truncate text-mist/80">{s.step}</span>
                <span className="h-2 bg-wave/10">
                  <span
                    className="block h-full rounded-r bg-wave/70"
                    style={{ width: `${(s.people / top) * 100}%` }}
                  />
                </span>
                <span className="whitespace-nowrap tabular-nums">
                  <span className="font-semibold text-mist">{s.people}</span>
                  {share !== null && <span className="ml-1.5 text-xs text-mist/40">{share}%</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ─── People ───────────────────────────────────────────────────────────────────

const PEOPLE_LIMIT = 100;

/**
 * Everyone seen in the chosen period, most recent first: when, on the app or
 * the website, which app build is on their phone, and how much they did.
 * Clicking a person shows only their activity.
 */
function PeoplePanel({
  role,
  onRole,
  from,
  to,
  reloadKey,
  onPick,
}: {
  role: string;
  onRole: (role: string) => void;
  from: string;
  to: string;
  reloadKey: number;
  onPick: (id: number, name: string) => void;
}) {
  const [page, setPage] = useState<PeoplePage | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const requestId = useRef(0);

  const fetchPage = useCallback(
    async (offset: number) => {
      const id = ++requestId.current;
      setLoading(true);
      try {
        const sp = new URLSearchParams({ limit: String(PEOPLE_LIMIT), offset: String(offset) });
        // Nobody signed in is nobody to list.
        if (role && role !== "guest") sp.set("role", role);
        if (from) sp.set("date_from", from);
        if (to) sp.set("date_to", to);
        if (search) sp.set("q", search);
        const data = await apiFetch<PeoplePage>(`/activities/people/?${sp}`, { auth: true });
        if (id !== requestId.current) return;
        setPage(data);
        setPeople((prev) => (offset === 0 ? data.results : [...prev, ...data.results]));
        setFailed(false);
      } catch {
        if (id === requestId.current) setFailed(true);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [role, from, to, search],
  );

  useEffect(() => {
    fetchPage(0);
  }, [fetchPage, reloadKey]);

  const roleTotal = Object.values(page?.role_counts ?? {}).reduce((sum, n) => sum + n, 0);
  const oldApp = page?.versions.find((v) => v.version === "")?.people ?? 0;

  return (
    <div className="flex flex-col gap-4">
      {page && (
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap gap-3">
            {[
              { n: page.count, label: "people seen" },
              { n: page.app_people, label: "on the app" },
              { n: page.web_people, label: "on the website" },
            ].map((t) => (
              <div key={t.label} className="min-w-[110px] flex-1 rounded-xl bg-white/5 px-4 py-3">
                <div className="text-xl font-bold tabular-nums text-mist">{t.n}</div>
                <div className="text-xs text-mist/50">{t.label}</div>
              </div>
            ))}
          </div>
          {page.versions.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-mist/50">
                App versions on phones
              </h3>
              <div className="flex flex-wrap gap-2">
                {page.versions.map((v) => (
                  <span
                    key={v.version || "old"}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-medium",
                      v.version ? "bg-wave/15 text-wave" : "bg-amber-400/15 text-amber-300",
                    )}
                  >
                    {v.version ? `App ${v.version}` : "Old app"}: {v.people}
                  </span>
                ))}
              </div>
              {oldApp > 0 && (
                <p className="text-xs text-amber-300/80">
                  {oldApp === 1 ? "1 person is" : `${oldApp} people are`} still on an app build from
                  before version reporting. They need the new APK.
                </p>
              )}
            </div>
          )}
        </Card>
      )}

      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs text-mist/50">Who</span>
          {ROLE_TABS.filter((r) => r.key !== "guest").map((r) => {
            const active = role === r.key || (r.key === "" && role === "guest");
            const n = r.key === "" ? roleTotal : (page?.role_counts[r.key] ?? 0);
            return (
              <button
                key={r.key || "everyone"}
                onClick={() => onRole(r.key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition",
                  active
                    ? "border-wave bg-wave/15 text-wave"
                    : "border-white/10 text-mist/60 hover:text-mist",
                )}
              >
                {r.label}
                <span className="text-[11px] tabular-nums opacity-70">{n.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-mist/40" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && setSearch(input.trim())}
              placeholder="Name, username or phone number"
              className="input w-full py-2 pl-8 text-sm"
            />
          </div>
          <Button onClick={() => setSearch(input.trim())}>
            <Filter size={13} /> Search
          </Button>
        </div>
      </Card>

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-white/10 bg-white/5 text-left text-xs uppercase tracking-wide text-mist/40">
                <th className="px-4 py-3">Person</th>
                <th className="px-4 py-3">Last seen</th>
                <th className="px-4 py-3">Using</th>
                <th className="px-4 py-3 text-right">Orders</th>
                <th className="px-4 py-3 text-right">Searches</th>
                <th className="px-4 py-3 text-right">Errors</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && people.length === 0 ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b border-white/5">
                    <td colSpan={7} className="px-4 py-3">
                      <Skeleton className="h-4 w-full" style={{ animationDelay: `${i * 90}ms` }} />
                    </td>
                  </tr>
                ))
              ) : people.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-sm text-mist/30">
                    {failed ? "Could not load the people list." : "Nobody was seen in this period."}
                  </td>
                </tr>
              ) : (
                people.map((p) => {
                  const role = ROLE_STYLE[p.role];
                  return (
                    <tr
                      key={p.id}
                      onClick={() => onPick(p.id, p.name || p.username)}
                      className="cursor-pointer border-b border-white/5 transition-colors hover:bg-white/5"
                      title="Show this person's activity"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-mist/90">{p.name || p.username}</div>
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-mist/45">
                          {role && (
                            <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", role.cls)}>
                              {role.label}
                            </span>
                          )}
                          {p.phone}
                        </div>
                      </td>
                      <td
                        className="whitespace-nowrap px-4 py-3 text-xs text-mist/60"
                        title={p.last_seen_at ? formatTs(p.last_seen_at) : undefined}
                      >
                        {p.last_seen_at ? timeAgo(p.last_seen_at) : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-col gap-0.5">
                          {p.app_seen_at && (
                            <span className={cn("flex items-center gap-1", p.app_version ? "text-mist/70" : "text-amber-300")}>
                              <Smartphone size={11} />
                              {p.app_version ? `App ${p.app_version}` : "Old app"}
                              {p.device && <span className="text-mist/40">· {p.device}</span>}
                            </span>
                          )}
                          {p.web_seen_at && (
                            <span className="flex items-center gap-1 text-mist/70">
                              <Globe size={11} /> Website
                            </span>
                          )}
                          {!p.app_seen_at && !p.web_seen_at && <span className="text-mist/30">—</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-mist/80">{p.orders || "—"}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-mist/80">{p.searches || "—"}</td>
                      <td
                        className={cn(
                          "px-4 py-3 text-right tabular-nums",
                          p.errors ? "font-semibold text-rose-300" : "text-mist/40",
                        )}
                      >
                        {p.errors || "—"}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-mist/60">{p.actions}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {page && people.length > 0 && (
          <div className="flex items-center justify-center border-t border-white/10 px-4 py-4">
            {people.length < page.count ? (
              <Button variant="ghost" onClick={() => fetchPage(people.length)} disabled={loading}>
                {loading ? <Loader2 size={14} className="animate-spin" /> : null}
                Load more
              </Button>
            ) : (
              <span className="text-xs text-mist/30">All {plural(page.count, "person", "people")} shown</span>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

/** How often "Live" checks for new activity. */
const LIVE_EVERY_MS = 20_000;

export function ActivityLogPage() {
  const notify = useToast();
  const [entries, setEntries] = useState<ActivityLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});
  const [totalAll, setTotalAll] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [showInsights, setShowInsights] = useState(true);
  const [view, setView] = useState<"log" | "people">("log");
  const [live, setLive] = useState(false);
  // Rows that arrived with the last live check, lit up until the next load.
  const [freshIds, setFreshIds] = useState<ReadonlySet<number>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [peopleReload, setPeopleReload] = useState(0);
  const shown = useRef<ActivityLogEntry[]>([]);
  const requestId = useRef(0);

  const [range, setRange] = useState<RangeKey>("all");
  const [filterCategory, setFilterCategory] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const [person, setPerson] = useState<{ id: number; name: string } | null>(null);
  const [filterDateFrom, setFilterDateFrom] = useState("");
  const [filterDateTo, setFilterDateTo] = useState("");
  const [filterSearch, setFilterSearch] = useState("");

  useEffect(() => {
    shown.current = entries;
  }, [entries]);

  /** The filters as query parameters: the list and the export share them. */
  const filterParams = useCallback(() => {
    const sp = new URLSearchParams();
    if (filterCategory) sp.set("category", filterCategory);
    if (filterRole) sp.set("role", filterRole);
    if (person) sp.set("actor_id", String(person.id));
    if (filterDateFrom) sp.set("date_from", filterDateFrom);
    if (filterDateTo) sp.set("date_to", filterDateTo);
    if (filterSearch.trim()) sp.set("q", filterSearch.trim());
    return sp;
  }, [filterCategory, filterRole, person, filterDateFrom, filterDateTo, filterSearch]);

  const load = useCallback(
    async (
      off: number,
      { append = false, quiet = false }: { append?: boolean; quiet?: boolean } = {},
    ) => {
      const id = ++requestId.current;
      // Separate flags so appending never blanks the rows already on screen,
      // and a live check does not flash the skeleton every 20 seconds.
      if (append) setLoadingMore(true);
      else if (!quiet) setLoading(true);
      try {
        const sp = filterParams();
        sp.set("limit", String(LIMIT));
        sp.set("offset", String(off));
        const data = await apiFetch<ActivityResponse>(`/activities/?${sp}`, { auth: true });
        // A newer load (other filters, or a later live check) wins.
        if (id !== requestId.current) return;
        if (quiet) {
          const known = new Set(shown.current.map((e) => e.id));
          setFreshIds(new Set(data.results.filter((e) => !known.has(e.id)).map((e) => e.id)));
        } else if (!append) {
          setFreshIds(new Set());
        }
        setEntries((prev) => (append ? [...prev, ...data.results] : data.results));
        setTotal(data.count);
        setCounts(data.counts ?? {});
        setRoleCounts(data.role_counts ?? {});
        setTotalAll(data.total_all ?? data.count);
        setOffset(off);
      } catch (e) {
        console.error(e);
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [filterParams],
  );

  useEffect(() => {
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterCategory, filterRole, person, filterDateFrom, filterDateTo]);

  // Live: check for new rows while the first page is on screen. Further pages
  // are left alone so the rows someone is reading do not move under them.
  useAutoRefresh(() => {
    if (view === "log" && offset === 0 && !loading && !loadingMore) load(0, { quiet: true });
  }, live ? LIVE_EVERY_MS : 0);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await apiDownload(
        `/activities/export/?${filterParams()}`,
        `activity-log-${isoDate(new Date())}.csv`,
      );
    } catch {
      notify("Could not download the file. Please try again.", "error");
    } finally {
      setExporting(false);
    }
  };

  const hasMore = entries.length < total;
  const roleTotal = Object.values(roleCounts).reduce((sum, n) => sum + n, 0);

  const applyRange = (key: RangeKey) => {
    const { from, to } = rangeToDates(key);
    setRange(key);
    setFilterDateFrom(from);
    setFilterDateTo(to);
  };

  const pickPerson = (id: number, name: string) => {
    setPerson({ id, name });
    setExpanded(null);
    setView("log");
  };

  // Auto-load the next page when the sentinel scrolls into view. The button
  // stays as a fallback for keyboard users and when the observer is unavailable.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || loading || loadingMore) return;
    const io = new IntersectionObserver(
      (es) => es[0]?.isIntersecting && load(offset + LIMIT, { append: true }),
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loading, loadingMore, offset, load]);

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-mist">
            <Activity size={22} className="text-wave" />
            Activity Log
          </h1>
          <p className="mt-0.5 text-sm text-mist/50">
            {view === "people"
              ? "Who uses the app and the website, when, and on which app version"
              : total > 0
                ? `Showing ${entries.length.toLocaleString()} of ${total.toLocaleString()} records`
                : "Everything people do in the app and on the website"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {view === "log" && (
            <>
              <Button
                variant="ghost"
                onClick={() => setLive((v) => !v)}
                title={`Check for new activity every ${LIVE_EVERY_MS / 1000} seconds`}
                aria-pressed={live}
              >
                <span
                  className={cn(
                    "inline-block h-2 w-2 rounded-full",
                    live ? "animate-pulse bg-emerald-400" : "bg-mist/30",
                  )}
                />
                {live ? "Live" : "Go live"}
              </Button>
              <Button
                variant="ghost"
                onClick={exportCsv}
                disabled={exporting}
                title="Download the records shown, as a file Excel opens"
              >
                {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                Export
              </Button>
              <Button variant="ghost" onClick={() => setShowInsights((v) => !v)}>
                <BarChart3 size={14} />
                {showInsights ? "Hide insights" : "Show insights"}
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            onClick={() => (view === "people" ? setPeopleReload((k) => k + 1) : load(0))}
            disabled={view === "log" && loading}
          >
            <RefreshCw size={14} className={view === "log" && loading ? "animate-spin" : ""} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Activity or People */}
      <div className="flex w-fit gap-1 rounded-full border border-white/10 p-1">
        {(
          [
            { key: "log", label: "Activity", Icon: Activity },
            { key: "people", label: "People", Icon: Users },
          ] as const
        ).map(({ key, label, Icon }) => (
          <button
            key={key}
            onClick={() => setView(key)}
            className={cn(
              "flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition",
              view === key ? "bg-wave/20 text-wave" : "text-mist/60 hover:text-mist",
            )}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {/* Quick ranges — they set the insights, the list and the people. */}
      <div className="flex flex-wrap gap-2">
        {RANGES.map((r) => (
          <button
            key={r.key}
            onClick={() => applyRange(r.key)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-sm font-medium transition",
              range === r.key
                ? "border-wave bg-wave/20 text-wave"
                : "border-white/10 text-mist/60 hover:text-mist",
            )}
          >
            {r.label}
          </button>
        ))}
      </div>

      {view === "people" ? (
        <PeoplePanel
          role={filterRole}
          onRole={setFilterRole}
          from={filterDateFrom}
          to={filterDateTo}
          reloadKey={peopleReload}
          onPick={pickPerson}
        />
      ) : (
        <>
          {showInsights && (
            <InsightsPanel from={filterDateFrom} to={filterDateTo} onPick={pickPerson} />
          )}

          {/* What it was about. A badge shows there is something in Errors or
              Data Issues without going and looking. */}
          <div className="-mb-2 flex flex-wrap gap-1 border-b border-white/10">
            {TABS.map((t) => {
              const active = filterCategory === t.key;
              const n = t.key === "" ? totalAll : (counts[t.key] ?? 0);
              const urgent = URGENT_TABS.has(t.key);
              return (
                <button
                  key={t.key || "all"}
                  onClick={() => setFilterCategory(t.key)}
                  className={cn(
                    "relative flex items-center gap-2 rounded-t-lg px-4 py-2.5 text-sm font-medium transition",
                    active
                      ? "bg-white/10 text-mist"
                      : "text-mist/50 hover:bg-white/5 hover:text-mist/80",
                  )}
                >
                  {urgent && <AlertTriangle size={13} className={n > 0 ? "text-rose-400" : "text-mist/30"} />}
                  {t.label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                      urgent && n > 0
                        ? "bg-rose-400/20 text-rose-300"
                        : "bg-white/10 text-mist/50",
                    )}
                  >
                    {n.toLocaleString()}
                  </span>
                  {active && (
                    <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-wave" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Filters */}
          <Card className="flex flex-col gap-3 p-4">
            {/* Who did it */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs text-mist/50">Who</span>
              {ROLE_TABS.map((r) => {
                const active = filterRole === r.key;
                const n = r.key === "" ? roleTotal : (roleCounts[r.key] ?? 0);
                return (
                  <button
                    key={r.key || "everyone"}
                    onClick={() => setFilterRole(r.key)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition",
                      active
                        ? "border-wave bg-wave/15 text-wave"
                        : "border-white/10 text-mist/60 hover:text-mist",
                    )}
                  >
                    {r.label}
                    <span className="text-[11px] tabular-nums opacity-70">{n.toLocaleString()}</span>
                  </button>
                );
              })}
              {person && (
                <button
                  onClick={() => setPerson(null)}
                  className="flex items-center gap-1.5 rounded-full bg-wave/20 px-3 py-1 text-sm text-wave"
                  title="Show everyone again"
                >
                  Only {person.name} <X size={13} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-end gap-3">
              {/* Date from */}
              <div className="flex flex-col gap-1">
                <label className="text-xs text-mist/50">From</label>
                <div className="relative">
                  <Calendar size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-mist/40" />
                  <input
                    type="date"
                    value={filterDateFrom}
                    onChange={(e) => { setFilterDateFrom(e.target.value); setRange("all"); }}
                    className="input py-2 pl-8 text-sm"
                  />
                </div>
              </div>

              {/* Date to */}
              <div className="flex flex-col gap-1">
                <label className="text-xs text-mist/50">To</label>
                <div className="relative">
                  <Calendar size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-mist/40" />
                  <input
                    type="date"
                    value={filterDateTo}
                    onChange={(e) => { setFilterDateTo(e.target.value); setRange("all"); }}
                    className="input py-2 pl-8 text-sm"
                  />
                </div>
              </div>

              {/* Search */}
              <div className="flex min-w-[200px] flex-1 flex-col gap-1">
                <label className="text-xs text-mist/50">Search</label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-mist/40" />
                    <input
                      type="text"
                      value={filterSearch}
                      onChange={(e) => setFilterSearch(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && load(0)}
                      placeholder="Action, person or item, e.g. Order Placed, Bilal, refill"
                      className="input w-full py-2 pl-8 text-sm"
                    />
                  </div>
                  <Button onClick={() => load(0)}>
                    <Filter size={13} /> Search
                  </Button>
                </div>
              </div>
            </div>
          </Card>

          {/* Table */}
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-white/10 bg-white/5 text-left text-xs uppercase tracking-wide text-mist/40">
                    <th className="px-4 py-3">Time</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Target</th>
                    <th className="px-4 py-3">By</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    Array.from({ length: 8 }).map((_, i) => (
                      <tr key={i} className="border-b border-white/5">
                        <td colSpan={5} className="px-4 py-3">
                          <Skeleton className="h-4 w-full" style={{ animationDelay: `${i * 90}ms` }} />
                        </td>
                      </tr>
                    ))
                  ) : entries.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-16 text-center text-mist/30">
                        <Activity size={32} className="mx-auto mb-3 opacity-20" />
                        <p className="text-sm">No activity records found.</p>
                      </td>
                    </tr>
                  ) : (
                    entries.map((e) => {
                      const expandable = hasLongDetails(e.details);
                      const isOpen = expanded === e.id;
                      return (
                        <Fragment key={e.id}>
                          <tr
                            onClick={() => expandable && setExpanded(isOpen ? null : e.id)}
                            className={cn(
                              "border-b border-white/5 transition-colors hover:bg-white/5",
                              expandable && "cursor-pointer",
                              freshIds.has(e.id) && "bg-wave/10",
                            )}
                          >
                            <td className="whitespace-nowrap px-4 py-3 text-xs text-mist/50">
                              {formatTs(e.timestamp)}
                            </td>
                            <td className="px-4 py-3">
                              <CategoryBadge category={e.category} />
                            </td>
                            <td className="px-4 py-3">
                              <span className="inline-flex items-center gap-1">
                                {expandable && (isOpen
                                  ? <ChevronDown size={13} className="text-mist/40" />
                                  : <ChevronRight size={13} className="text-mist/40" />)}
                                <span className={cn("font-medium", ACTION_COLORS[e.action] ?? "text-mist")}>
                                  {e.action}
                                </span>
                              </span>
                              <InlineDetails details={e.details} />
                            </td>
                            <td className="px-4 py-3 text-mist/70">
                              {e.target_label || "—"}
                            </td>
                            <td className="px-4 py-3">
                              <Who entry={e} onPick={pickPerson} />
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="border-b border-white/5 bg-black/20">
                              <td colSpan={5} className="px-6 py-4">
                                <dl className="flex flex-col gap-3">
                                  {Object.entries(e.details ?? {}).map(([k, v]) => (
                                    <div key={k}>
                                      <dt className="text-[11px] uppercase tracking-wide text-mist/40">{k}</dt>
                                      <dd className="mt-1 whitespace-pre-wrap break-words font-mono text-xs text-mist/80">
                                        {valueText(v)}
                                      </dd>
                                    </div>
                                  ))}
                                </dl>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Infinite scroll — the sentinel triggers the next page as it nears
                the viewport; the button is the fallback for keyboard users. */}
            {!loading && (
              <div
                ref={sentinel}
                className="flex items-center justify-center gap-3 border-t border-white/10 px-4 py-4"
              >
                {loadingMore ? (
                  <span className="flex items-center gap-2 text-xs text-mist/50">
                    <Loader2 size={14} className="animate-spin text-wave" />
                    Loading more…
                  </span>
                ) : hasMore ? (
                  <Button
                    variant="ghost"
                    onClick={() => load(offset + LIMIT, { append: true })}
                  >
                    Load more
                  </Button>
                ) : entries.length > 0 ? (
                  <span className="text-xs text-mist/30">
                    All {total.toLocaleString()} records loaded
                  </span>
                ) : null}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
