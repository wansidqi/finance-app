import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  GestureRecognizerState,
  LongPressGestureRecognizer,
  PanGestureRecognizer,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  TextInput,
  View,
  type ViewRef,
} from "nitro-ui-renderer";
import { useMotionValue, useMotionValueEvent } from "nitro-motion/react";
import { clamp } from "nitro-motion";
import { useAtom } from "jotai";
import { palette } from "../../constants/palette";
import { haptic } from "../../constants/motion";
import { useWindowWidth } from "../../hooks/use-window-width";
import { hideAmountsAtom } from "../../state/privacy.state";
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
import type { ReceiptAttachmentInterface } from "../../interface/receipt";
import { paymentLine, type LinkableAccount } from "../../local/capture-account-service";
import {
  useCreateTransaction,
  useDeleteTransaction,
  useUpdateTransaction,
} from "../../services/transaction";
import { useLinkableAccounts } from "../../services/transaction-capture";
import {
  useCanUnlinkLiability,
  useGetLiabilities,
  useLiabilityMatch,
} from "../../services/liability";
import { useRepeats, useRepeatTransaction } from "../../services/recurring";
import { useDeleteReceipt } from "../../services/receipt";
import {
  FREQUENCIES,
  FREQUENCY_WORDS,
  formatDue,
  nextDue,
  today as ymdToday,
  type Frequency,
} from "../../local/recurring-service";
import type { CreateTransactionInput } from "../../local/transaction-service";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AmountField } from "../silver/amount-field";
import { AppText } from "../silver/app-text";
import { DateField } from "../silver/date-field";
import { Dropdown, type DropdownOption } from "../silver/dropdown";
import {
  chipLayout,
  chipStyle,
  chipText,
  errorText,
  fieldBoxLayout,
  fieldBoxStyle,
  fieldLabelText,
} from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SilverIcon } from "../silver/silver-icon";
import { SwitchRow } from "../silver/switch-row";
import { ReceiptsSection } from "./receipts-section";
import {
  INCOME_CATEGORIES,
  INCOME_CATEGORY_ICONS,
  INCOME_CATEGORY_LABELS,
  SPENDING_CATEGORIES,
  SPENDING_CATEGORY_ICONS,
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
  /** Fill-mode sheet height override (quick-add popup: one shared height for every mode). */
  heightOverride?: number;
};

/** Dropdown value for "not linked to an account". */
const NO_ACCOUNT = "none";
const NO_TAX_RELIEF = "none";
const NO_LIABILITY = "none";

/** Hide-amounts mask for displayed amounts in this sheet (same as hooks/use-format-rm). */
const MASKED_AMOUNT = "RM****";

export type IconOption = { value: TransactionCategory; icon: string; label: string };

const EXPENSE_OPTIONS: IconOption[] = SPENDING_CATEGORIES.map((c) => ({
  value: c,
  icon: SPENDING_CATEGORY_ICONS[c],
  label: SPENDING_CATEGORY_LABELS[c],
}));
const INCOME_OPTIONS: IconOption[] = INCOME_CATEGORIES.map((c) => ({
  value: c,
  icon: INCOME_CATEGORY_ICONS[c],
  label: INCOME_CATEGORY_LABELS[c],
}));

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

const MONEY_FORMAT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Mobile useFormatRM with decimals:true — always two fraction digits ("RM25.00"). */
function formatMoney(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `RM${MONEY_FORMAT.format(Math.abs(rounded))}`;
}

type Alloc = LinkableAccount;

/**
 * Add/edit transaction form, ported from mobile add-transaction-modal.tsx.
 *
 * Pixel/structure parity with mobile: TypeSwitch (three equal icon segments),
 * category icon picker with the chosen name spelled out in its label, the
 * Amount/Date row, From/To or Account dropdown with its balance-effect line,
 * liability link/unlink, Repeat switch + frequency chips, Description, tax
 * relief (expense only), Receipts, then the collapsed "Add a note".
 *
 * Port notes / simplifications vs mobile:
 * - Category is one sideways row of 44pt icon cells, drag-scrolled by a
 *   pan recognizer (nested ScrollViews collapse in the form scroller;
 *   Home pager pattern), with mobile's long-press name bubble above the
 *   held icon (positioned from the fixed 52pt tile step + scroll offset —
 *   no onLayout needed). Tap again to clear, like mobile; releasing a
 *   peek does not select (the tap is suppressed after a long-press).
 * - Date is the shared DateField over the native app-datepicker module;
 *   the YYYY-MM-DD validation below still guards the picked value.
 * - Account choices come from useLinkableAccounts(): cash, non-live-gold
 *   lines, one (default/payment) line per account via paymentLine — as
 *   mobile's add-transaction-modal does.
 * - Receipts (./receipts-section) replicate mobile's draft-on-attach flow:
 *   attaching in the Add flow creates the transaction on the fly
 *   (ensureDraftTransaction), the final save updates that draft, and
 *   leaving the sheet without saving deletes the orphan draft.
 * - Counting an expense toward a commitment/liability ("Counts toward"
 *   dropdown + unlink row) matches mobile: on save it calls the
 *   useLiabilityMatch pick mutation; unlink calls its undo mutation when
 *   useCanUnlinkLiability allows.
 * - Repeat is included read-write via the recurring hooks (SwitchRow +
 *   frequency chips), matching mobile: after save, repeatTransaction()
 *   creates the repeat unless this transaction already belongs to one.
 * - The nitro TextInput is uncontrolled (defaultValue only), so plain
 *   fields remount per open via `session` keys; MoneyInput syncs itself.
 *   The note field is multiline like mobile's; there is no autoFocus prop
 *   in the renderer, so the keyboard does not rise when it opens.
 * - ErrorModal / ConfirmDeleteModal are siblings AFTER SheetHost so their
 *   absolute overlays paint above the sheet scrim (mobile renders the
 *   error modal inside; here paint order is sibling order).
 * - Hide-amounts: amounts displayed in this sheet (the balance-effect and
 *   counts-toward lines) render masked ("RM****", sign-less) while
 *   hideAmountsAtom is on, like mobile's useFormatRM; the amount being
 *   typed stays visible.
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
  heightOverride,
}: Props) {
  const isEditing = !!transaction;
  const [hideAmounts] = useAtom(hideAmountsAtom);
  // React-query reads/writes (mobile add-transaction-modal parity). The
  // mutations invalidate the lists they touch, so `onSaved` below is kept
  // only for signature compatibility with the callers.
  const { data: accounts = [] } = useLinkableAccounts();
  const { data: repeats = [] } = useRepeats();
  const { data: liabilities = [] } = useGetLiabilities();
  const { pick: linkLiability, undo: unlinkLiability } = useLiabilityMatch();
  const { data: canUnlink = false } = useCanUnlinkLiability(
    transaction?.liability_id != null ? transaction.id : null,
  );
  const { mutateAsync: createTransaction } = useCreateTransaction();
  const { mutateAsync: updateTransaction } = useUpdateTransaction();
  const { mutateAsync: deleteTransaction } = useDeleteTransaction();
  const { mutateAsync: repeatTransaction } = useRepeatTransaction();

  const [type, setType] = useState<TransactionType>("expense");
  const [category, setCategory] = useState<TransactionCategory | null>(null);
  const [amount, setAmount] = useState("");
  const [dateText, setDateText] = useState(ymdToday());
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [accountId, setAccountId] = useState<string>(NO_ACCOUNT);
  const [toAccountId, setToAccountId] = useState<string>(NO_ACCOUNT);
  const [repeat, setRepeat] = useState(false);
  const [frequency, setFrequency] = useState<Frequency>("MONTHLY");
  const [taxReliefCategory, setTaxReliefCategory] = useState<TaxReliefCategoryKey | null>(null);
  const [assessmentYear, setAssessmentYear] = useState("");

  /** An expense can count toward a commitment or debt: "none" or its id. */
  const [payingId, setPayingId] = useState<string>(NO_LIABILITY);
  const [unlinking, setUnlinking] = useState(false);
  // Set only in the "Add" flow, the moment a receipt is attached before the
  // transaction has otherwise been saved — see ensureDraftTransaction below.
  const [draftTransactionId, setDraftTransactionId] = useState<number | null>(null);
  // Parent-owned receipt deletion (below): bound to the transaction being
  // edited, or to the receipt draft once one exists in the Add flow.
  const { mutateAsync: deleteReceipt } = useDeleteReceipt(transaction?.id ?? draftTransactionId ?? 0);
  // The same draft, until it is saved. Whichever way the sheet goes away
  // without saving (close, drag down, switching quick-add form), it is deleted.
  const unsavedDraft = useRef<number | null>(null);
  // Parent-owned receipt deletion: the ConfirmDeleteModal renders as a
  // sibling after SheetHost (below) so it paints above the sheet scrim.
  const [receiptToDelete, setReceiptToDelete] = useState<ReceiptAttachmentInterface | null>(null);
  const [deletingReceipt, setDeletingReceipt] = useState(false);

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
    setNoteOpen(!!transaction?.note);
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
    setReceiptToDelete(null);
    setDraftTransactionId(null);
    // A previous session's unsaved draft (form swapped without a hide) goes too.
    const orphan = unsavedDraft.current;
    unsavedDraft.current = null;
    if (orphan != null) deleteTransaction(orphan).catch(() => {});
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

  // Linkable accounts are already cash, non-live-gold lines only:
  // gold/stock/crypto are valued by quantity and price, not moved by payments.
  const cashLines = accounts;
  const lineOf = (id: string) => cashLines.find((a) => String(a.allocation_id) === id);
  const paymentLineFor = (assetId: number): Alloc | null => paymentLine(cashLines, assetId);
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
      return line ? [{ value: String(line.allocation_id), label: lineLabel(line) }] : [];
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

  const categoryOptions = type === "income" ? INCOME_OPTIONS : EXPENSE_OPTIONS;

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

  // Displayed amounts mask while hide-amounts is on (mobile's useFormatRM);
  // the input being typed above stays visible.
  const money = hideAmounts ? MASKED_AMOUNT : formatMoney(numericAmount > 0 ? numericAmount : 0);
  const accountEffect =
    numericAmount > 0
      ? [
          linked && `${linked.account_name} goes ${balanceDelta(type, numericAmount) > 0 ? "up" : "down"} by ${money}`,
          isTransfer && linkedTo && `${linkedTo.account_name} goes up by ${money}`,
        ]
          .filter(Boolean)
          .join("\n") || null
      : null;

  // Reason hint for the disabled save: only once a non-positive amount is typed.
  const amountHint =
    amount.trim() !== "" && !(numericAmount > 0) ? "Enter an amount greater than zero" : undefined;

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
          saved = await updateTransaction({ id: transaction.id, data });
          if (canRepeat && repeat && saved) await repeatTransaction({ txn: saved, frequency });
          if (canLink && payingId !== NO_LIABILITY) {
            await linkLiability.mutateAsync({ transactionId: transaction.id, liabilityId: Number(payingId) });
          }
        } else {
          // A receipt already attached created the row: finalize it.
          saved =
            draftTransactionId != null
              ? await updateTransaction({ id: draftTransactionId, data })
              : await createTransaction(data);
          // Saved now: if counting it toward a commitment fails, a retry updates this one instead of adding another.
          if (saved && draftTransactionId == null) {
            setDraftTransactionId(saved.id);
            unsavedDraft.current = null;
          }
          if (canLink && payingId !== NO_LIABILITY && saved) {
            await linkLiability.mutateAsync({ transactionId: saved.id, liabilityId: Number(payingId) });
          }
          if (repeat && saved) await repeatTransaction({ txn: saved, frequency });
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
        await unlinkLiability.mutateAsync(transaction.id);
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
      } catch (err) {
        haptic.error();
        setReceiptToDelete(null);
        showError(errorPayload(err));
      } finally {
        setDeletingReceipt(false);
      }
    })();
  };

  // Latest-callback taps for the inline text actions (mobile's nested-text
  // press and the "Add a note" / "Unlink" touchables).
  const latestAction = useRef({ changeType, handleUnlinkLiability, unlinking });
  latestAction.current = { changeType, handleUnlinkLiability, unlinking };
  const tapExpenseHint = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latestAction.current.changeType("expense");
    return recognizer;
  }, []);
  const tapUnlink = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (!latestAction.current.unlinking) latestAction.current.handleUnlinkLiability();
    };
    return recognizer;
  }, []);
  const tapAddNote = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => setNoteOpen(true);
    return recognizer;
  }, []);

  return (
    <>
      <SheetHost visible={visible} onClose={closeSheet} embedded={embedded}>
        <Sheet
          fill
          heightOverride={heightOverride}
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
          <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              <AppText {...fieldLabelText()}>Type</AppText>
              <TypeSwitch value={type} onChange={changeType} />
              {isTransfer ? (
                // Money sent to someone else leaves the user's money, so it's spending, not a transfer.
                // (Renderer Text has no nested spans, so the second sentence is its own tappable
                // text in a wrapping row; its box is padded to a 44pt hit height.)
                <View layout={{ marginTop: 8, flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
                  <AppText fontSize={13} lineHeight={20} color={palette.inkSoft}>
                    {"Between your own accounts. "}
                  </AppText>
                  <View
                    layout={{ minHeight: 44, justifyContent: "center" }}
                    gestureRecognizers={[tapExpenseHint]}
                  >
                    <AppText fontWeight="semibold" fontSize={13} lineHeight={20} color={palette.verdigrisLt}>
                      Sending to someone else? Add it as an expense.
                    </AppText>
                  </View>
                </View>
              ) : null}

              {!isTransfer ? (
                <View layout={{ marginTop: 16 }}>
                  <View layout={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
                    <AppText fontWeight="semibold" fontSize={13} lineHeight={16} color={palette.inkSoft}>
                      Category
                    </AppText>
                    <AppText fontSize={13} lineHeight={16} color={palette.inkSoft}>
                      {category ? ` · ${categoryLabel(type, category)}` : " · hold an icon to see its name"}
                    </AppText>
                  </View>
                  <CategoryIconPicker
                    options={categoryOptions}
                    value={category}
                    // Tapping the selected category again clears it ("Others" in Reports).
                    onChange={(c) => setCategory((prev) => (prev === c ? null : c))}
                  />
                </View>
              ) : null}

              <View layout={{ marginTop: 16, marginBottom: 16, flexDirection: "row", gap: 12 }}>
                <View layout={{ flex: 1 }}>
                  <AmountField label="Amount" value={amount} onChangeText={setAmount} hint={amountHint} />
                </View>
                <View layout={{ flex: 1 }}>
                  <DateField label="Date" value={dateText} onChange={setDateText} placeholder={ymdToday()} />
                  {dateText.trim() && !isoDate ? (
                    <AppText {...errorText()}>Enter a real date like 2026-12-12.</AppText>
                  ) : null}
                </View>
              </View>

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
                <AppText color={palette.inkSoft} fontSize={13} lineHeight={20} layout={{ marginTop: -8, marginBottom: 16 }}>
                  {accountEffect}
                </AppText>
              ) : null}

              {isLinkedPayment ? (
                <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                  <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ flex: 1 }}>
                    {`Counts toward ${liabilities.find((l) => l.id === transaction.liability_id)?.name || "a commitment"}`}
                  </AppText>
                  {canUnlink ? (
                    <View
                      layout={{ minHeight: 44, justifyContent: "center", paddingLeft: 16 }}
                      style={{ opacity: unlinking ? 0.5 : 1 }}
                      gestureRecognizers={[tapUnlink]}
                    >
                      <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt}>
                        Unlink
                      </AppText>
                    </View>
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
                    <AppText color={palette.inkSoft} fontSize={13} lineHeight={20} layout={{ marginTop: -8, marginBottom: 16 }}>
                      {`Saving counts ${money} toward it, and pays down its balance if it has one.`}
                    </AppText>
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
                        <AppText color={palette.inkSoft} fontSize={13} lineHeight={20} layout={{ marginTop: 8 }}>
                          {`Next one is due ${nextRepeatText}.`}
                        </AppText>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : ownRepeat ? (
                <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginBottom: 16 }}>
                  {`Part of a ${FREQUENCY_WORDS[ownRepeat.frequency].label.toLowerCase()} repeat. Stop it from Repeating on the Activity screen.`}
                </AppText>
              ) : null}

              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Description (optional)</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`desc-${session}`}
                    defaultValue={description}
                    placeholder={isTransfer ? "e.g., Top up, Monthly savings" : "e.g., Salary, Groceries"}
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
                      <AppText {...fieldLabelText()}>Assessment year (YA)</AppText>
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

              {isEditing ? (
                <ReceiptsSection
                  transactionId={transaction.id}
                  onDeleteRequest={(receipt) => setReceiptToDelete(receipt)}
                />
              ) : (
                <ReceiptsSection
                  transactionId={draftTransactionId}
                  onRequireTransactionId={ensureDraftTransaction}
                  onDeleteRequest={(receipt) => setReceiptToDelete(receipt)}
                />
              )}

              {/* Note, tucked away until wanted */}
              {noteOpen ? (
                <View layout={{ marginTop: 16 }}>
                  <AppText {...fieldLabelText()}>Note</AppText>
                  <View layout={{ ...fieldBoxLayout(), paddingVertical: 12 }} style={fieldBoxStyle()}>
                    <TextInput
                      key={`note-${session}`}
                      defaultValue={note}
                      placeholder="Any extra detail"
                      multiline
                      layout={{ flex: 1 }}
                      onTextChanged={(change) => setNote(change.text)}
                    />
                  </View>
                </View>
              ) : (
                <View
                  layout={{
                    marginTop: 8,
                    minHeight: 44,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    alignSelf: "flex-start",
                  }}
                  gestureRecognizers={[tapAddNote]}
                >
                  <SilverIcon name="create-outline" size={18} color={palette.inkSoft} />
                  <AppText fontSize={14} lineHeight={20} color={palette.inkSoft}>
                    Add a note
                  </AppText>
                </View>
              )}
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

const TYPE_ICONS: Record<TransactionType, string> = {
  income: "arrow-down",
  expense: "arrow-up",
  transfer: "swap-horizontal",
};

/** Income / Expense / Transfer: three equal segments, every option one tap. */
export function TypeSwitch({ value, onChange }: { value: TransactionType; onChange: (t: TransactionType) => void }) {
  return (
    <View layout={{ flexDirection: "row", gap: 8 }}>
      {TRANSACTION_TYPES.map((t) => (
        <TypeSegment
          key={t}
          icon={TYPE_ICONS[t]}
          label={TRANSACTION_TYPE_LABELS[t]}
          selected={t === value}
          onPress={() => onChange(t)}
        />
      ))}
    </View>
  );
}

function TypeSegment({
  icon,
  label,
  selected,
  onPress,
}: {
  icon: string;
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const latest = useRef({ selected, onPress });
  latest.current = { selected, onPress };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      // Already selected: mobile returns before the haptic.
      if (latest.current.selected) return;
      haptic.select();
      latest.current.onPress();
    };
    return recognizer;
  }, []);
  return (
    <View
      layout={{
        minHeight: 44,
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        borderWidth: 1,
        paddingHorizontal: 8,
      }}
      style={{
        borderColor: selected ? palette.verdigrisLt : palette.verdigrisDeep,
        background: selected ? palette.verdigrisDeep : "transparent",
        cornerRadius: 999,
      }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name={icon} size={15} color={selected ? palette.inkBright : palette.inkSoft} />
      <AppText
        fontSize={14}
        lineHeight={20}
        fontWeight={selected ? "semibold" : "regular"}
        color={selected ? palette.inkBright : palette.ink}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </View>
  );
}

/** Icon cell size (matches mobile's h-11 w-11) and the tile step with the 8pt gap. */
const CATEGORY_ICON = 44;
const CATEGORY_STEP = 52;
/** Widest a name bubble can be (mobile's BUBBLE_FRAME). */
const BUBBLE_FRAME = 200;
/** Bubble pill height: text line 18 + vertical padding 12 + border 2 (minHeight matches). */
const BUBBLE_H = 32;
/** Gap between the bubble's bottom and the tile tops (mobile's 6pt; top-anchored so it lands exactly). */
const BUBBLE_GAP = 6;

/**
 * Categories as one row of icons that scrolls sideways, like mobile's
 * CategoryIconPicker: tap to choose; hold one to see its name in a bubble
 * above it (gone when you let go). The row is drag-scrolled by a pan
 * recognizer translating it (nested ScrollViews collapse in the form
 * scroller; Home pager pattern). The bubble hangs from the held icon's
 * near edge at the sides and is centered in the middle third, positioned
 * from the fixed tile step + scroll offset (no onLayout in the renderer).
 * The chosen category's name is spelled out by the field label above.
 */
export function CategoryIconPicker({
  options,
  value,
  onChange,
}: {
  options: IconOption[];
  value: TransactionCategory | null;
  onChange: (value: TransactionCategory) => void;
}) {
  const winW = useWindowWidth();
  // Sheet content width (Sheet pads 22pt each side).
  const viewportW = winW > 0 ? winW - 44 : 320;
  const rowW = options.length * CATEGORY_ICON + Math.max(options.length - 1, 0) * 8;
  const maxOffset = Math.max(rowW - viewportW, 0);
  const scrollX = useMotionValue(0);
  const rowRef = useRef<ViewRef>(null);
  const baseRef = useRef(0);
  const maxRef = useRef(maxOffset);
  maxRef.current = maxOffset;
  const [peek, setPeek] = useState<{ option: IconOption; iconX: number } | null>(null);

  useMotionValueEvent(scrollX, 'change', () => {
    rowRef.current?.setTranslation(-scrollX.get(), 0, 0);
  });

  // Keep the offset valid if the viewport grows (rotation, late size).
  useEffect(() => {
    if (scrollX.get() > maxOffset) scrollX.set(maxOffset);
  }, [maxOffset, scrollX]);

  const pan = useMemo(() => {
    const r = new PanGestureRecognizer();
    r.gestureRecognizerShouldBegin = (rec, view) => {
      const { x, y } = rec.translation(view);
      return Math.abs(x) > Math.abs(y) && Math.abs(x) > 4;
    };
    r.onPan = (rec, view) => {
      if (rec.state === GestureRecognizerState.Began) {
        scrollX.stop();
        baseRef.current = scrollX.get();
        return;
      }
      if (rec.state === GestureRecognizerState.Changed) {
        const { x: txRaw } = rec.translation(view);
        const tx = Number.isFinite(txRaw) ? txRaw : 0;
        scrollX.set(clamp(baseRef.current - tx, 0, maxRef.current));
        return;
      }
      if (rec.state === GestureRecognizerState.Ended) {
        const { x: vxRaw } = rec.velocity(view);
        const vx = Number.isFinite(vxRaw) ? vxRaw : 0;
        const target = clamp(scrollX.get() - vx * 0.15, 0, maxRef.current);
        if (Math.abs(target - scrollX.get()) > 0.5) {
          void scrollX.animateSpringTo(target, { stiffness: 380, damping: 40, initialVelocity: 0 }).finished;
        }
      }
    };
    return r;
  }, [scrollX]);

  const bubbleAlign = !peek
    ? null
    : peek.iconX < viewportW / 3
      ? "left"
      : peek.iconX > (viewportW * 2) / 3
        ? "right"
        : "center";
  const bubbleLeft = !peek
    ? 0
    : Math.min(Math.max(peek.iconX, 0), Math.max(viewportW - CATEGORY_ICON, 0));

  return (
    <View layout={{ height: CATEGORY_ICON }}>
      <View layout={{ height: 46, overflow: "hidden" }} gestureRecognizers={[pan]}>
        <View ref={rowRef} layout={{ flexDirection: "row", gap: 8, width: rowW }}>
          {options.map((o, i) => (
            <CategoryCell
              key={o.value}
              icon={o.icon}
              selected={o.value === value}
              onPress={() => onChange(o.value)}
              onPeekStart={() => {
                haptic.select();
                setPeek({ option: o, iconX: i * CATEGORY_STEP - scrollX.get() });
              }}
              onPeekEnd={() => setPeek(null)}
            />
          ))}
        </View>
      </View>

      {/* Outside the clipped viewport so it is never clipped, and it follows
          the held icon's place in the visible row (mobile's bubble). */}
      {peek && bubbleAlign ? (
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: "absolute",
            // Top-anchored (bubble bottom BUBBLE_GAP above the tile tops):
            // bottom-anchoring placed it ~18pt low on device.
            top: -(BUBBLE_GAP + BUBBLE_H),
            width: BUBBLE_FRAME,
            left:
              bubbleAlign === "left"
                ? bubbleLeft
                : bubbleAlign === "right"
                  ? bubbleLeft + CATEGORY_ICON - BUBBLE_FRAME
                  : bubbleLeft + CATEGORY_ICON / 2 - BUBBLE_FRAME / 2,
            alignItems: bubbleAlign === "left" ? "flex-start" : bubbleAlign === "right" ? "flex-end" : "center",
          }}
        >
          <View
            layout={{ minHeight: BUBBLE_H, justifyContent: "center", paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1 }}
            style={{ background: palette.plateHi, borderColor: palette.verdigrisLt, cornerRadius: 8 }}
          >
            {/* Explicit height: in this shrink-wrap pill the text's intrinsic
                height measured 0 on device (empty bubble), width was fine. */}
            <AppText fontWeight="semibold" fontSize={13} lineHeight={18} color={palette.inkBright} numberOfLines={1} layout={{ height: 18 }}>
              {peek.option.label}
            </AppText>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function CategoryCell({
  icon,
  selected,
  onPress,
  onPeekStart,
  onPeekEnd,
}: {
  icon: string;
  selected: boolean;
  onPress: () => void;
  onPeekStart: () => void;
  onPeekEnd: () => void;
}) {
  const latest = useRef({ onPress, onPeekStart, onPeekEnd });
  latest.current = { onPress, onPeekStart, onPeekEnd };
  // A peek that just ended suppresses the tap that follows it (releasing a
  // hold only reveals the name; it does not also select). The timestamp
  // guards against a cancelled peek (drag-scroll took over) sticking.
  const peekActiveRef = useRef(false);
  const peekEndedAtRef = useRef(0);
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (peekActiveRef.current || Date.now() - peekEndedAtRef.current < 500) {
        peekActiveRef.current = false;
        peekEndedAtRef.current = 0;
        return;
      }
      haptic.select();
      latest.current.onPress();
    };
    return recognizer;
  }, []);
  const longPress = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer();
    recognizer.minimumPressDuration = 0.3;
    recognizer.onLongPress = (gesture) => {
      if (gesture.state === GestureRecognizerState.Began) {
        peekActiveRef.current = true;
        latest.current.onPeekStart();
      } else if (
        gesture.state === GestureRecognizerState.Ended ||
        gesture.state === GestureRecognizerState.Cancelled ||
        gesture.state === GestureRecognizerState.Failed
      ) {
        peekActiveRef.current = false;
        peekEndedAtRef.current = Date.now();
        latest.current.onPeekEnd();
      }
    };
    return recognizer;
  }, []);
  return (
    <View
      layout={{ width: CATEGORY_ICON, height: CATEGORY_ICON, flexShrink: 0, alignItems: "center", justifyContent: "center", borderWidth: 1 }}
      style={{
        borderColor: selected ? palette.verdigrisLt : palette.verdigrisDeep,
        background: selected ? palette.verdigrisDeep : "transparent",
        cornerRadius: 12,
      }}
      gestureRecognizers={[tap, longPress]}
    >
      <SilverIcon name={icon} size={20} color={selected ? palette.inkBright : palette.ink} />
    </View>
  );
}

export function FrequencyChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  // Mobile haptics only when the frequency actually changes.
  return <Chip label={label} selected={selected} hapticOnTap={!selected} onPress={onPress} />;
}

/** One segmented/pill option: TapGestureRecognizer on the chip box (renderer press pattern). */
function Chip({
  label,
  selected,
  hapticOnTap = true,
  onPress,
}: {
  label: string;
  selected: boolean;
  hapticOnTap?: boolean;
  onPress: () => void;
}) {
  const latest = useRef({ onPress, hapticOnTap });
  latest.current = { onPress, hapticOnTap };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.hapticOnTap) haptic.select();
      latest.current.onPress();
    };
    return recognizer;
  }, []);
  return (
    <View layout={chipLayout()} style={chipStyle(selected)} gestureRecognizers={[tap]}>
      <AppText {...chipText(selected)}>{label}</AppText>
    </View>
  );
}
