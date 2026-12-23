"use client";

import { useEffect, useState } from "react";
import { ArrowDownCircle, ArrowUpCircle, Check, History, Undo2, Wrench } from "lucide-react";
import type { ManualEntryInput } from "@/lib/types";
import { ledgerApi } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import { Button, Input, Modal, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";

type EntryType = ManualEntryInput["entry_type"];
/** Which way the money moves, in the customer's terms. */
type Direction = "owes" | "credit";

const TYPES: {
  key: EntryType;
  label: string;
  hint: string;
  icon: typeof History;
  defaultDescription: string;
}[] = [
  {
    key: "opening",
    label: "Opening balance",
    hint: "Old dues or credit from before the app, and bottles they already hold.",
    icon: History,
    defaultDescription: "Opening balance",
  },
  {
    key: "adjustment",
    label: "Adjustment",
    hint: "Correct a mistake, write off a small amount, or add a missed charge.",
    icon: Wrench,
    defaultDescription: "",
  },
  {
    key: "refund",
    label: "Refund",
    hint: "Money paid back to the customer. Reduces their credit.",
    icon: Undo2,
    defaultDescription: "Refund paid to customer",
  },
];

interface ManualEntryModalProps {
  open: boolean;
  customer: { id: number; name: string } | null;
  onClose: () => void;
  onPosted: () => void;
}

export function ManualEntryModal({ open, customer, onClose, onPosted }: ManualEntryModalProps) {
  const notify = useToast();
  const [type, setType] = useState<EntryType>("opening");
  const [direction, setDirection] = useState<Direction>("owes");
  const [amount, setAmount] = useState("");
  const [bottles, setBottles] = useState("");
  const [description, setDescription] = useState("Opening balance");
  const [entryDate, setEntryDate] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setType("opening"); setDirection("owes"); setAmount(""); setBottles("");
      setDescription("Opening balance"); setEntryDate(""); setNotes(""); setError("");
    }
  }, [open]);

  if (!customer) return null;

  const pickType = (next: EntryType) => {
    const previousDefault = TYPES.find((t) => t.key === type)?.defaultDescription ?? "";
    // Only replace the description if the admin has not written their own.
    if (!description.trim() || description === previousDefault) {
      setDescription(TYPES.find((t) => t.key === next)?.defaultDescription ?? "");
    }
    setType(next);
    // A refund is money handed back, so it always reduces what we owe them.
    if (next === "refund") setDirection("owes");
  };

  const value = parseFloat(amount);
  const hasAmount = Number.isFinite(value) && value > 0;
  const bottleCount = parseInt(bottles, 10);
  const hasBottles = Number.isFinite(bottleCount) && bottleCount !== 0;
  const valid = (hasAmount || hasBottles) && description.trim().length > 0 && (!amount || hasAmount);

  const submit = async () => {
    setError("");
    if (!valid) {
      setError(
        !description.trim()
          ? "Write a short description — it is printed on the statement."
          : "Enter an amount greater than zero, or a bottle count."
      );
      return;
    }
    // Stored credit-positive: what the customer owes is negative.
    const signed = hasAmount ? (direction === "owes" ? -value : value) : 0;
    const payload: ManualEntryInput = {
      customer_id: customer.id,
      entry_type: type,
      amount: signed.toFixed(2),
      description: description.trim(),
      entry_date: entryDate || undefined,
      notes: notes.trim() || undefined,
    };
    if (hasBottles) {
      // Positive: bottles the customer holds. Negative: fewer than recorded.
      if (bottleCount > 0) payload.bottles_out = bottleCount;
      else payload.bottles_in = -bottleCount;
    }

    setSaving(true);
    try {
      await ledgerApi.postEntry(payload);
      notify(`${TYPES.find((t) => t.key === type)?.label} saved for ${customer.name}.`);
      onPosted();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the entry.");
    } finally {
      setSaving(false);
    }
  };

  const current = TYPES.find((t) => t.key === type)!;

  return (
    <Modal open={open} onClose={onClose} title="Adjust balance">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-mist/60">
          For <span className="font-semibold text-mist">{customer.name}</span>. Every entry stays on
          the statement; a wrong one is voided, never deleted.
        </p>

        <div className="grid gap-2 sm:grid-cols-3">
          {TYPES.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => pickType(t.key)}
              className={cn(
                "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition",
                type === t.key
                  ? "border-sky-400/50 bg-sky-400/15"
                  : "border-white/10 hover:border-white/20"
              )}
            >
              <t.icon size={18} className={type === t.key ? "text-sky-200" : "text-mist/50"} />
              <span className="text-sm font-semibold text-mist">{t.label}</span>
            </button>
          ))}
        </div>
        <p className="-mt-2 text-xs text-mist/50">{current.hint}</p>

        {type !== "refund" && (
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setDirection("owes")}
              className={cn(
                "flex items-center gap-2 rounded-xl border p-3 text-sm font-medium transition",
                direction === "owes"
                  ? "border-rose-400/50 bg-rose-400/15 text-rose-200"
                  : "border-white/10 text-mist/60 hover:text-mist"
              )}
            >
              <ArrowUpCircle size={16} />
              {type === "opening" ? "Customer owes us" : "Add to what they owe"}
            </button>
            <button
              type="button"
              onClick={() => setDirection("credit")}
              className={cn(
                "flex items-center gap-2 rounded-xl border p-3 text-sm font-medium transition",
                direction === "credit"
                  ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-200"
                  : "border-white/10 text-mist/60 hover:text-mist"
              )}
            >
              <ArrowDownCircle size={16} />
              {type === "opening" ? "Customer has credit" : "Reduce what they owe"}
            </button>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Amount (PKR)"
            type="number"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            autoFocus
          />
          {type !== "refund" && (
            <Input
              label={type === "opening" ? "Bottles they hold (optional)" : "Bottle correction (optional)"}
              type="number"
              step="1"
              value={bottles}
              onChange={(e) => setBottles(e.target.value)}
              placeholder={type === "opening" ? "e.g. 4" : "e.g. 2 or -2"}
            />
          )}
        </div>

        <Input
          label="Description (printed on the statement)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={255}
          placeholder="e.g. Old dues from register"
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Date (optional)"
            type="date"
            value={entryDate}
            onChange={(e) => setEntryDate(e.target.value)}
          />
          <Input
            label="Notes (optional, not printed)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {hasAmount && (
          <p className="text-sm text-mist/60">
            {direction === "owes" ? (
              <>Adds <span className="font-semibold text-rose-300">{formatPrice(value)}</span> to what {customer.name} owes.</>
            ) : (
              <>Takes <span className="font-semibold text-emerald-300">{formatPrice(value)}</span> off what {customer.name} owes.</>
            )}
          </p>
        )}

        {error && <p className="text-sm text-rose-300">{error}</p>}

        <div className="mt-1 flex gap-3">
          <Button onClick={submit} loading={saving} disabled={!valid} fullWidth>
            <Check size={15} /> Save entry
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={saving} fullWidth>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}
