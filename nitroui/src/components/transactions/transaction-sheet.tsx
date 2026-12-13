import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  TextInput,
  View,
} from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { haptic } from "../../constants/motion";
import {
  balanceDelta,
  type TransactionCategory,
  type TransactionInterface,
  type TransactionType,
} from "../../interface/transaction";
import {
  TAX_RELIEF_CATEGORIES,
  TAX_RELIEF_CATEGORY_LABELS,
  type TaxReliefCategoryKey,
} from "../../interface/tax-relief";
import { getAllAllocations } from "../../local/asset-service";
import type { LiabilityInterface } from "../../interface/liability";
import type { ReceiptAttachmentInterface } from "../../interface/receipt";
import { getAllLiabilities } from "../../local/liability-service";
import {
  applyLiabilityMatch,
  canUndoLiabilityMatch,
  undoLiabilityMatch,
} from "../../local/liability-matching";
import { deleteReceipt } from "../../local/receipt-service";
import {
  FREQUENCIES,
  FREQUENCY_WORDS,
  formatDue,
  getRepeats,
  nextDue,
  repeatTransaction,
  today as ymdToday,
  type Frequency,
} from "../../local/recurring-service";
import {
  createTransaction,
  deleteTransaction,
  updateTransaction,
  type CreateTransactionInput,
} from "../../local/transaction-service";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AmountField } from "../silver/amount-field";
import { Dropdown, type DropdownOption } from "../silver/dropdown";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { chipLayout, chipStyle, chipText } from "../silver/field-styles";
import { SwitchRow } from "../silver/switch-row";
import { ReceiptsSection } from "./receipts-section";
import {
  INCOME_CATEGORIES,
  INCOME_CATEGORY_LABELS,
  SPENDING_CATEGORIES,
  SPENDING_CATEGORY_LABELS,
  TRANSACTION_TYPE_LABELS,
  TRANSACTION_TYPES,
  categoryLabel,
} from "./category";

type Props = {
  visible: boolean;
  onClose: () => void;
  /** When set, the sheet edits this transaction; otherwise it adds a new one. */
  transaction?: TransactionInterface | null;
  /** Called after a successful save or delete (the caller reloads its list). */
  onSaved?: () => void;
  /** Quick-add mode: the parent (QuickAddSheet) provides the scrim/drag. */
  embedded?: boolean;
  /** Rendered under the sheet title (e.g. the quick-add mode switcher). */
  switcher?: ReactNode;
  /** A new transaction starts as this type. */
  initialType?: TransactionType;
  /** A new transaction starts linked to this allocation id. */
  initialAllocationId?: number | null;
};

/** Dropdown value for "not linked to an account". */
const NO_ACCOUNT = "none";
const NO_CATEGORY = "none";
const NO_TAX_RELIEF = "none";
const NO_LIABILITY = "none";

/** YYYY-MM-DD for an ISO instant's UTC day (mobile isoToCalendarDate). */
function isoToYmd(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return ymdToday();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** UTC-midnight ISO for a YYYY-MM-DD day (mobile calendarDateToIso), or null when not a real date. */
function ymdToIso(ymd: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  // Round-trip so nonsense like 2026-02-31 is rejected, not rolled over.
  if (
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(mo) - 1 ||
    date.getUTCDate() !== Number(d)
  ) {
    return null;
  }
  return date.toISOString();
}

function formatRM(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const hasSen = Math.round(Math.abs(rounded) * 100) % 100 !== 0;
  const body = Math.abs(rounded).toLocaleString("en-US", {
    minimumFractionDigits: hasSen ? 2 : 0,
    maximumFractionDigits: hasSen ? 2 : 0,
  });
  return `RM${body}`;
}

type Alloc = Awaited<ReturnType<typeof getAllAllocations>>[number];

/**
 * Add/edit transaction form, ported from mobile add-transaction-modal.tsx.
 *
 * Port notes / simplifications vs mobile:
 * - Category is a Dropdown of the category.ts labels instead of the icon
 *   grid (SilverIcon has no per-category glyphs yet).
 * - Date is a validated YYYY-MM-DD TextInput; there is no native date
 *   picker module yet. TODO(native-date-picker): replace with a picker.
 * - Account choices come from getAllAllocations() filtered to cash,
 *   non-live-gold lines, one (default/payment) line per account — the same
 *   rule mobile applies over getLinkableAccounts + paymentLine.
 * - Note is always shown (mobile collapses it behind "Add a note").
 * - Receipts (./receipts-section) replicate mobile's draft-on-attach flow:
 *   attaching in the Add flow creates the transaction on the fly
 *   (ensureDraftTransaction), the final save updates that draft, and
 *   leaving the sheet without saving deletes the orphan draft.
 * - Counting an expense toward a commitment/liability ("Counts toward"
 *   dropdown + unlink row) matches mobile: on save it calls
 *   applyLiabilityMatch; unlink calls undoLiabilityMatch when
 *   canUndoLiabilityMatch allows.
 * - Repeat is included read-write via recurring-service (SwitchRow +
 *   frequency chips), matching mobile: after save, repeatTransaction()
 *   creates the repeat unless this transaction already belongs to one.
 * - The nitro TextInput is uncontrolled (defaultValue only), so plain
 *   fields remount per open via `session` keys; MoneyInput syncs itself.
 * - ErrorModal / ConfirmDeleteModal are siblings AFTER SheetHost so their
 *   absolute overlays paint above the sheet scrim (mobile renders the
 *   error modal inside; here paint order is sibling order).
 */
export function TransactionSheet({
  visible,
  onClose,
  transaction,
  onSaved,
  embedded,
  switcher,
  initialType,
  initialAllocationId,
}: Props) {
  const isEditing = !!transaction;
  const [accounts, setAccounts] = useState<Alloc[]>([]);
  const [repeats, setRepeats] = useState<Awaited<ReturnType<typeof getRepeats>>>([]);

  const [type, setType] = useState<TransactionType>("expense");
  const [category, setCategory] = useState<TransactionCategory | null>(null);
  const [amount, setAmount] = useState("");
  const [dateText, setDateText] = useState(ymdToday());
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [accountId, setAccountId] = useState<string>(NO_ACCOUNT);
  const [toAccountId, setToAccountId] = useState<string>(NO_ACCOUNT);
  const [repeat, setRepeat] = useState(false);
  const [frequency, setFrequency] = useState<Frequency>("MONTHLY");
  const [taxReliefCategory, setTaxReliefCategory] = useState<TaxReliefCategoryKey | null>(null);
  const [assessmentYear, setAssessmentYear] = useState("");

  const [liabilities, setLiabilities] = useState<LiabilityInterface[]>([]);
  /** An expense can count toward a commitment or debt: "none" or its id. */
  const [payingId, setPayingId] = useState<string>(NO_LIABILITY);
  const [canUnlink, setCanUnlink] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  // Set only in the "Add" flow, the moment a receipt is attached before the
  // transaction has otherwise been saved — see ensureDraftTransaction below.
  const [draftTransactionId, setDraftTransactionId] = useState<number | null>(null);
  // The same draft, until it is saved. Whichever way the sheet goes away
  // without saving (close, drag down, switching quick-add form), it is deleted.
  const unsavedDraft = useRef<number | null>(null);
  // Parent-owned receipt deletion: the ConfirmDeleteModal renders as a
  // sibling after SheetHost (below) so it paints above the sheet scrim.
  const [receiptToDelete, setReceiptToDelete] = useState<ReceiptAttachmentInterface | null>(null);
  const [deletingReceipt, setDeletingReceipt] = useState(false);
  const [receiptsReloadKey, setReceiptsReloadKey] = useState(0);

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Bumped on every open so the uncontrolled TextInputs remount with the
  // freshly reset defaultValue.
  const [session, setSession] = useState(0);

  const { error, isVisible, hideError, showError } = useErrorModal();

  useEffect(() => {
    if (!visible) return;
    setSession((s) => s + 1);
    setType(transaction?.type ?? initialType ?? "expense");
    setCategory(transaction?.category ?? null);
    setAmount(transaction ? String(transaction.amount) : "");
    setDateText(transaction ? isoToYmd(transaction.occurred_at) : ymdToday());
    setDescription(transaction?.description ?? "");
    setNote(transaction?.note ?? "");
    setAccountId(
      transaction?.allocation_id != null
        ? String(transaction.allocation_id)
        : !transaction && initialAllocationId != null
          ? String(initialAllocationId)
          : NO_ACCOUNT,
    );
    setToAccountId(transaction?.to_allocation_id != null ? String(transaction.to_allocation_id) : NO_ACCOUNT);
    setRepeat(false);
    setFrequency("MONTHLY");
    setTaxReliefCategory((transaction?.tax_relief_category as TaxReliefCategoryKey | null) ?? null);
    setAssessmentYear(transaction?.assessment_year ? String(transaction.assessment_year) : "");
    setConfirmDelete(false);
    setPayingId(NO_LIABILITY);
    setCanUnlink(false);
    setReceiptToDelete(null);
    setDraftTransactionId(null);
    setReceiptsReloadKey((k) => k + 1);
    // A previous session's unsaved draft (form swapped without a hide) goes too.
    const orphan = unsavedDraft.current;
    unsavedDraft.current = null;
    if (orphan != null) deleteTransaction(orphan).catch(() => {});

    let cancelled = false;
    getAllLiabilities()
      .then((rows) => {
        if (!cancelled) setLiabilities(rows);
      })
      .catch(() => {
        if (!cancelled) setLiabilities([]);
      });
    if (transaction?.liability_id != null) {
      canUndoLiabilityMatch(transaction.id)
        .then((ok) => {
          if (!cancelled) setCanUnlink(ok);
        })
        .catch(() => {});
    }
    getAllAllocations()
      .then((rows) => {
        if (!cancelled) setAccounts(rows);
      })
      .catch(() => {
        if (!cancelled) setAccounts([]);
      });
    if (transaction?.recurring_id != null) {
      getRepeats()
        .then((rows) => {
          if (!cancelled) setRepeats(rows);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, transaction]);

  // The sheet went away (parent hid it) with an unsaved receipt draft:
  // delete it like mobile does (deleteTransaction also cleans its receipts).
  useEffect(() => {
    if (visible) return;
    const orphan = unsavedDraft.current;
    unsavedDraft.current = null;
    if (orphan != null) deleteTransaction(orphan).catch(() => {});
  }, [visible]);

  /** Close, deleting any unsaved receipt draft first (mobile's onClose path). */
  const closeSheet = () => {
    const orphan = unsavedDraft.current;
    unsavedDraft.current = null;
    if (orphan != null) deleteTransaction(orphan).catch(() => {});
    onClose();
  };

  const isTransfer = type === "transfer";
  const isExpense = type === "expense";

  // Cash, non-live-gold lines only: gold/stock/crypto are valued by quantity
  // and price, not moved by payments.
  const cashLines = useMemo(
    () => accounts.filter((a) => a.category === "CASH" && !a.use_live_gold_price),
    [accounts],
  );
  const lineOf = (id: string) => cashLines.find((a) => String(a.id) === id);
  const paymentLineFor = (assetId: number): Alloc | null => {
    const lines = cashLines.filter((a) => a.asset_id === assetId);
    return lines.find((a) => a.is_default) ?? lines[0] ?? null;
  };
  const lineLabel = (line: Alloc): string => {
    if (line.is_default) return line.account_name;
    const label = (line.label ?? "").trim();
    const named = label && label.toLowerCase() !== line.account_name.toLowerCase();
    return `${line.account_name} · ${named ? label : "unnamed line"}`;
  };
  /** One choice per account via its payment line; a line already held keeps its place. */
  const accountChoices = (current: string, exceptAsset?: number): DropdownOption<string>[] => {
    const held = lineOf(current);
    const assets = [...new Set(cashLines.map((a) => a.asset_id))].filter((id) => id !== exceptAsset);
    return assets.flatMap((assetId) => {
      const line = held?.asset_id === assetId ? held : paymentLineFor(assetId);
      return line ? [{ value: String(line.id), label: lineLabel(line) }] : [];
    });
  };
  const accountOptions: DropdownOption<string>[] = [
    { value: NO_ACCOUNT, label: "Not linked" },
    ...accountChoices(accountId),
  ];
  const pickAccount: DropdownOption<string> = { value: NO_ACCOUNT, label: "Choose an account" };
  const linked = lineOf(accountId);
  const linkedTo = lineOf(toAccountId);
  const fromOptions = [pickAccount, ...accountChoices(accountId)];
  const toOptions = [pickAccount, ...accountChoices(toAccountId, linked?.asset_id)];

  const categoryOptions: DropdownOption<string>[] = [
    { value: NO_CATEGORY, label: "None (Others)" },
    ...(type === "income" ? INCOME_CATEGORIES : SPENDING_CATEGORIES).map((c) => ({
      value: c,
      label:
        type === "income"
          ? INCOME_CATEGORY_LABELS[c as keyof typeof INCOME_CATEGORY_LABELS]
          : SPENDING_CATEGORY_LABELS[c as keyof typeof SPENDING_CATEGORY_LABELS],
    })),
  ];

  const taxReliefOptions: DropdownOption<string>[] = [
    { value: NO_TAX_RELIEF, label: "None" },
    ...TAX_RELIEF_CATEGORIES.map((key) => ({ value: key, label: TAX_RELIEF_CATEGORY_LABELS[key] })),
  ];

  // An expense can be counted toward a commitment or debt: that pays it down.
  // Added or edited, until it already is one.
  const isLinkedPayment = isEditing && type === "expense" && transaction.liability_id != null;
  const canLink = type === "expense" && !isLinkedPayment;
  const payingOptions: DropdownOption<string>[] = [
    { value: NO_LIABILITY, label: "None" },
    ...liabilities
      .filter((l) => l.status !== "INACTIVE")
      .map((l) => ({ value: String(l.id), label: l.name || "Commitment" })),
  ];

  const numericAmount = Number(amount);
  const isoDate = ymdToIso(dateText);
  const transferReady =
    !isTransfer || (!!linked && !!linkedTo && linked.asset_id !== linkedTo.asset_id);
  const isComplete = !!amount && numericAmount > 0 && !!isoDate && transferReady;

  const money = formatRM(numericAmount > 0 ? numericAmount : 0);
  const accountEffect =
    numericAmount > 0
      ? [
          linked && `${linked.account_name} goes ${balanceDelta(type, numericAmount) > 0 ? "up" : "down"} by ${money}`,
          isTransfer && linkedTo && `${linkedTo.account_name} goes up by ${money}`,
        ]
          .filter(Boolean)
          .join("\n") || null
      : null;

  const canRepeat = !isEditing || transaction.recurring_id == null;
  const ownRepeat =
    isEditing && transaction.recurring_id != null
      ? repeats.find((r) => r.id === transaction.recurring_id)
      : undefined;
  const nextRepeatText =
    isoDate && dateText
      ? formatDue(nextDue(dateText, frequency, Number(dateText.slice(8, 10)) || 1))
      : "";

  const changeType = (t: TransactionType) => {
    if (t === type) return;
    setType(t);
    setCategory(null);
    if (t !== "transfer") setToAccountId(NO_ACCOUNT);
  };

  const buildData = (): CreateTransactionInput => {
    const line = (id: string) => (id === NO_ACCOUNT ? null : Number(id));
    const parsedYear = Number(assessmentYear);
    return {
      type,
      amount: numericAmount,
      occurred_at: isoDate ?? undefined,
      description: description.trim() || null,
      note: note.trim() || null,
      category: isTransfer ? null : category,
      tax_relief_category: isExpense ? taxReliefCategory : null,
      assessment_year: isExpense && taxReliefCategory && parsedYear > 0 ? parsedYear : null,
      allocation_id: line(accountId),
      to_allocation_id: isTransfer ? line(toAccountId) : null,
    };
  };

  // Lazily creates the transaction the first time a receipt is attached
  // during the "Add" flow, so Receipts has a real transaction_id to attach
  // to before the user taps "Add transaction". Subsequent attaches reuse
  // the same draft id; the final save updates it instead of re-creating it.
  const ensureDraftTransaction = async (): Promise<number> => {
    if (draftTransactionId != null) return draftTransactionId;
    if (!isoDate || !numericAmount || numericAmount <= 0 || !transferReady) {
      throw new Error("Enter an amount and date first, then attach a receipt.");
    }
    const created = await createTransaction(buildData());
    setDraftTransactionId(created.id);
    unsavedDraft.current = created.id;
    return created.id;
  };

  const errorPayload = (err: unknown) => {
    const anyErr = err as { response?: { data?: unknown }; message?: unknown } | null;
    if (anyErr?.response?.data != null) return anyErr.response.data;
    return { message: err instanceof Error ? err.message : String(err) };
  };

  const handleSave = () => {
    if (!isComplete || saving) return;
    setSaving(true);
    const data = buildData();
    (async () => {
      try {
        let saved: TransactionInterface | null;
        if (isEditing) {
          saved = await updateTransaction(transaction.id, data);
          if (canRepeat && repeat && saved) await repeatTransaction(saved, frequency);
          if (canLink && payingId !== NO_LIABILITY) {
            await applyLiabilityMatch(transaction.id, Number(payingId));
          }
        } else {
          // A receipt already attached created the row: finalize it.
          saved =
            draftTransactionId != null
              ? await updateTransaction(draftTransactionId, data)
              : await createTransaction(data);
          // Saved now: if counting it toward a commitment fails, a retry updates this one instead of adding another.
          if (saved && draftTransactionId == null) {
            setDraftTransactionId(saved.id);
            unsavedDraft.current = null;
          }
          if (canLink && payingId !== NO_LIABILITY && saved) {
            await applyLiabilityMatch(saved.id, Number(payingId));
          }
          if (repeat && saved) await repeatTransaction(saved, frequency);
        }
        unsavedDraft.current = null;
        haptic.success();
        setSaving(false);
        onSaved?.();
        closeSheet();
      } catch (err) {
        haptic.error();
        setSaving(false);
        showError(errorPayload(err));
      }
    })();
  };

  const handleDelete = () => {
    if (!isEditing || deleting) return;
    setDeleting(true);
    (async () => {
      try {
        await deleteTransaction(transaction.id);
        haptic.success();
        setDeleting(false);
        setConfirmDelete(false);
        onSaved?.();
        onClose();
      } catch (err) {
        haptic.error();
        setDeleting(false);
        setConfirmDelete(false);
        showError(errorPayload(err));
      }
    })();
  };

  const handleUnlinkLiability = () => {
    if (!isEditing || unlinking) return;
    setUnlinking(true);
    (async () => {
      try {
        await undoLiabilityMatch(transaction.id);
        haptic.success();
        setUnlinking(false);
        onSaved?.();
        closeSheet();
      } catch (err) {
        haptic.error();
        setUnlinking(false);
        showError(errorPayload(err));
      }
    })();
  };

  const handleConfirmDeleteReceipt = () => {
    if (receiptToDelete == null || deletingReceipt) return;
    setDeletingReceipt(true);
    (async () => {
      try {
        await deleteReceipt(receiptToDelete.id);
        haptic.success();
        setReceiptToDelete(null);
        setReceiptsReloadKey((k) => k + 1);
      } catch (err) {
        haptic.error();
        setReceiptToDelete(null);
        showError(errorPayload(err));
      } finally {
        setDeletingReceipt(false);
      }
    })();
  };

  return (
    <>
      <SheetHost visible={visible} onClose={closeSheet} embedded={embedded}>
        <Sheet
          fill
          title={isEditing ? "Edit transaction" : "Add transaction"}
          onClose={closeSheet}
          header={isEditing ? undefined : switcher}
          footer={
            <View layout={{ gap: 8 }}>
              <SilverButton
                label={saving ? "Saving" : isEditing ? "Save changes" : "Add transaction"}
                variant="primary"
                full
                disabled={!isComplete || saving}
                loading={saving}
                onPress={handleSave}
              />
              {isEditing ? (
                <SilverButton
                  label="Delete transaction"
                  variant="danger"
                  full
                  disabled={saving}
                  onPress={() => setConfirmDelete(true)}
                />
              ) : null}
            </View>
          }
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              <Text {...fieldLabelText()}>Type</Text>
              <TypeSwitch value={type} onChange={changeType} />
              {isTransfer ? (
                <Text color={palette.inkSoft} fontSize={13} lineHeight={18} layout={{ marginTop: 8 }}>
                  Between your own accounts. Sending to someone else? Add it as an expense.
                </Text>
              ) : null}

              {!isTransfer ? (
                <View layout={{ marginTop: 16 }}>
                  <Dropdown
                    label="Category"
                    value={category ?? NO_CATEGORY}
                    options={categoryOptions}
                    onChange={(v) => setCategory(v === NO_CATEGORY ? null : (v as TransactionCategory))}
                    resetKey={session}
                  />
                  {category ? (
                    <Text color={palette.inkFaint} fontSize={12} lineHeight={16} layout={{ marginTop: -8, marginBottom: 4 }}>
                      {categoryLabel(type, category)}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              <View layout={{ marginTop: 16, flexDirection: "row", gap: 12 }}>
                <View layout={{ flex: 1 }}>
                  <AmountField label="Amount" value={amount} onChangeText={setAmount} />
                </View>
                <View layout={{ flex: 1 }}>
                  <Text {...fieldLabelText()}>Date (YYYY-MM-DD)</Text>
                  <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                    <TextInput
                      key={`date-${session}`}
                      defaultValue={dateText}
                      placeholder={ymdToday()}
                      layout={{ flex: 1 }}
                      onTextChanged={(change) => setDateText(change.text)}
                    />
                  </View>
                  {/* TODO(native-date-picker): no date-picker module exists yet; validate text instead. */}
                  {dateText.trim() && !isoDate ? (
                    <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                      Enter a real date like 2026-12-12.
                    </Text>
                  ) : null}
                </View>
              </View>

              <View layout={{ marginTop: 16 }}>
                {isTransfer ? (
                  <>
                    <Dropdown
                      label="From"
                      value={accountId}
                      options={fromOptions}
                      onChange={(id) => {
                        setAccountId(id);
                        if (lineOf(id) && lineOf(id)?.asset_id === lineOf(toAccountId)?.asset_id) {
                          setToAccountId(NO_ACCOUNT);
                        }
                      }}
                      resetKey={session}
                    />
                    <Dropdown
                      label="To"
                      value={toAccountId}
                      options={toOptions}
                      onChange={setToAccountId}
                      resetKey={session}
                    />
                  </>
                ) : (
                  <Dropdown
                    label="Account (optional)"
                    value={accountId}
                    options={accountOptions}
                    onChange={setAccountId}
                    resetKey={session}
                  />
                )}
                {accountEffect ? (
                  <Text color={palette.inkSoft} fontSize={13} lineHeight={18} layout={{ marginBottom: 8 }}>
                    {accountEffect}
                  </Text>
                ) : null}
              </View>

              {isLinkedPayment ? (
                <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                  <Text color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ flex: 1 }}>
                    {`Counts toward ${liabilities.find((l) => l.id === transaction.liability_id)?.name || "a commitment"}`}
                  </Text>
                  {canUnlink ? (
                    <SilverButton label={unlinking ? "Unlinking" : "Unlink"} variant="text" disabled={unlinking} loading={unlinking} onPress={handleUnlinkLiability} />
                  ) : null}
                </View>
              ) : null}
              {canLink && payingOptions.length > 1 ? (
                <View>
                  <Dropdown
                    label="Counts toward (optional)"
                    value={payingId}
                    options={payingOptions}
                    onChange={setPayingId}
                    resetKey={session}
                  />
                  {payingId !== NO_LIABILITY ? (
                    <Text color={palette.inkSoft} fontSize={13} lineHeight={18} layout={{ marginTop: -8, marginBottom: 16 }}>
                      {`Saving counts ${money} toward it, and pays down its balance if it has one.`}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {canRepeat ? (
                <View layout={{ marginBottom: 16 }}>
                  <SwitchRow
                    title="Repeat"
                    description={
                      repeat
                        ? "Choose how often. You confirm each one before it's recorded."
                        : "For salary, a transfer, a subscription or a daily habit."
                    }
                    value={repeat}
                    onValueChange={setRepeat}
                  />
                  {repeat ? (
                    <View layout={{ marginTop: 8 }}>
                      <View layout={{ flexDirection: "row", gap: 8 }}>
                        {FREQUENCIES.map((f) => (
                          <FrequencyChip
                            key={f}
                            label={FREQUENCY_WORDS[f].label}
                            selected={frequency === f}
                            onPress={() => setFrequency(f)}
                          />
                        ))}
                      </View>
                      {nextRepeatText ? (
                        <Text color={palette.inkSoft} fontSize={13} lineHeight={18} layout={{ marginTop: 8 }}>
                          {`Next one is due ${nextRepeatText}.`}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : ownRepeat ? (
                <Text color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginBottom: 16 }}>
                  {`Part of a ${FREQUENCY_WORDS[ownRepeat.frequency].label.toLowerCase()} repeat. Stop it from Repeating on the Activity screen.`}
                </Text>
              ) : null}

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Description (optional)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`desc-${session}`}
                    defaultValue={description}
                    placeholder={isTransfer ? "e.g. Top up, Monthly savings" : "e.g. Salary, Groceries"}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setDescription(change.text)}
                  />
                </View>
              </View>

              {isExpense ? (
                <View>
                  <Dropdown
                    label="Tax relief (optional)"
                    value={taxReliefCategory ?? NO_TAX_RELIEF}
                    options={taxReliefOptions}
                    onChange={(v) => {
                      const key = v === NO_TAX_RELIEF ? null : (v as TaxReliefCategoryKey);
                      setTaxReliefCategory(key);
                      if (key && !assessmentYear) setAssessmentYear(String(new Date().getFullYear()));
                    }}
                    resetKey={session}
                  />
                  {taxReliefCategory ? (
                    <View layout={{ marginBottom: 16 }}>
                      <Text {...fieldLabelText()}>Assessment year (YA)</Text>
                      <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                        <TextInput
                          key={`ya-${session}-${taxReliefCategory}`}
                          defaultValue={assessmentYear}
                          placeholder={String(new Date().getFullYear())}
                          layout={{ flex: 1 }}
                          onTextChanged={(change) => setAssessmentYear(change.text)}
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : null}

              <View layout={{ marginBottom: 8 }}>
                <Text {...fieldLabelText()}>Note</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`note-${session}`}
                    defaultValue={note}
                    placeholder="Any extra detail"
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setNote(change.text)}
                  />
                </View>
                <Text {...hintText()}>{`Optional, saved with the transaction.`}</Text>
              </View>
              <View layout={{ marginTop: 8, marginBottom: 8 }}>
                {isEditing ? (
                  <ReceiptsSection
                    transactionId={transaction.id}
                    onDeleteRequest={(receipt) => setReceiptToDelete(receipt)}
                    reloadKey={receiptsReloadKey}
                  />
                ) : (
                  <ReceiptsSection
                    transactionId={draftTransactionId}
                    onRequireTransactionId={ensureDraftTransaction}
                    onDeleteRequest={(receipt) => setReceiptToDelete(receipt)}
                    reloadKey={receiptsReloadKey}
                  />
                )}
              </View>
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        visible={receiptToDelete != null}
        title="Delete this receipt?"
        description="This can't be undone."
        onCancel={() => setReceiptToDelete(null)}
        onConfirm={handleConfirmDeleteReceipt}
        isLoading={deletingReceipt}
      />
      {isEditing ? (
        <ConfirmDeleteModal
          visible={confirmDelete}
          title="Delete transaction?"
          description="This removes the transaction and reverses its effect on any linked account. This cannot be undone."
          onCancel={() => setConfirmDelete(false)}
          onConfirm={handleDelete}
          isLoading={deleting}
        />
      ) : null}
    </>
  );
}

function TypeSwitch({ value, onChange }: { value: TransactionType; onChange: (t: TransactionType) => void }) {
  return (
    <View layout={{ flexDirection: "row", gap: 8 }}>
      {TRANSACTION_TYPES.map((t) => (
        <Chip
          key={t}
          label={TRANSACTION_TYPE_LABELS[t]}
          selected={t === value}
          onPress={() => onChange(t)}
        />
      ))}
    </View>
  );
}

function FrequencyChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Chip label={label} selected={selected} onPress={onPress} />;
}

/** One segmented/pill option: TapGestureRecognizer on the chip box (renderer press pattern). */
function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      haptic.select();
      latest.current();
    };
    return recognizer;
  }, []);
  return (
    <View layout={chipLayout()} style={chipStyle(selected)} gestureRecognizers={[tap]}>
      <Text {...chipText(selected)}>{label}</Text>
    </View>
  );
}
