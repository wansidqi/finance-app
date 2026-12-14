import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, ScrollViewContent, TapGestureRecognizer, TextInput, View } from "nitro-ui-renderer";
import { useAtom } from "jotai";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AmountField } from "../silver/amount-field";
import { AppText } from "../silver/app-text";
import { errorText, fieldBoxLayout, fieldBoxStyle, fieldLabelText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SwitchRow } from "../silver/switch-row";
import { CategoryTiles } from "./asset-sheet";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { hideAmountsAtom } from "../../state/privacy.state";
import type { AssetAllocation, AssetCategory } from "../../interface/asset";
import {
  useAddAllocation,
  useDeleteAllocation,
  useMoveBetweenAllocations,
  useSetDefaultAllocation,
  useUpdateAllocation,
} from "../../services/asset";
import { round2 } from "../../local/money";

// Pixel port of mobile/components/asset/allocation-sheet.tsx (create + edit
// one allocation line) and, below, mobile/components/asset/move-money-sheet.tsx.
// Mobile geometry kept exactly: label, category tiles (min-h 64, icon 20),
// amount, quantity+unit row, live-gold switch, collapsed Track-profit
// disclosure for the amount paid, default-line switch, and the single
// "Zakatable?" switch (both flags follow it; edit seeds from
// is_zakatable && is_mine, as in mobile). Sheet is not `fill` and the body
// caps at maxHeight 460, as in mobile.
// Nitro-retained divergences: the Delete allocation button in edit mode
// (mobile puts Delete on its AllocationDetailSheet, which has no nitro
// component file; the detail screen's edit flow relies on this), inline
// validation errors, and busy guards on the footer/switches. Mobile's
// optional defaultCategory prop is not adopted: no nitro caller passes it.

/** What the default (payment) line is (mobile components/asset/default-line). */
export const DEFAULT_LINE_EXPLAINER =
  "This is the account's payment line. Transactions linked to this account, typed in or caught from " +
  "payment alerts, add to or deduct from this line. Anything not tied to a specific line lands here too.";

type Props = {
  visible: boolean;
  onClose: () => void;
  asset: { id: number; name: string };
  /** When set, the sheet edits this allocation instead of creating one. */
  allocation?: AssetAllocation | null;
  onSaved?: () => void;
};

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function AllocationSheet({ visible, onClose, asset, allocation, onSaved }: Props) {
  const isEditing = !!allocation;
  const { error, isVisible, hideError, showError } = useErrorModal();
  const { mutateAsync: addAllocation } = useAddAllocation();
  const { mutateAsync: updateAllocation } = useUpdateAllocation();
  const { mutateAsync: deleteAllocation } = useDeleteAllocation();
  const { mutateAsync: setDefaultAllocation } = useSetDefaultAllocation();

  const [label, setLabel] = useState("");
  const [category, setCategory] = useState<AssetCategory>("CASH");
  const [amount, setAmount] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [showTrack, setShowTrack] = useState(false);
  const [costBasis, setCostBasis] = useState("");
  const [zakatable, setZakatable] = useState(true);
  const [liveGold, setLiveGold] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Re-seed every open (and when the target allocation changes). The
  // renderer's TextInput is uncontrolled, so seedKey remounts push the
  // seeded defaultValue into label/quantity/unit.
  useEffect(() => {
    if (!visible) return;
    setBusy(false);
    setAttempted(false);
    setConfirmingDelete(false);
    if (allocation) {
      setLabel(allocation.label ?? "");
      setCategory(allocation.category);
      setAmount(toAmountText(allocation.amount));
      setQuantity(allocation.quantity != null ? String(allocation.quantity) : "");
      setUnit(allocation.unit ?? "");
      setCostBasis(allocation.cost_basis != null ? toAmountText(allocation.cost_basis) : "");
      setShowTrack(allocation.cost_basis !== null && allocation.cost_basis !== undefined);
      setZakatable(allocation.is_zakatable && allocation.is_mine);
      setLiveGold(allocation.category === "GOLD" && allocation.use_live_gold_price);
      setIsDefault(allocation.is_default);
    } else {
      setLabel("");
      setCategory("CASH");
      setAmount("");
      setQuantity("");
      setUnit("");
      setCostBasis("");
      setShowTrack(false);
      setZakatable(true);
      setLiveGold(false);
      setIsDefault(false);
    }
    setSeedKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, allocation?.id]);

  const isGold = category === "GOLD";
  const useLive = isGold && liveGold;

  // Live gold pricing only applies to GOLD — drop it if the category changes.
  useEffect(() => {
    if (category !== "GOLD") setLiveGold(false);
  }, [category]);

  const amountNum = amount.trim() === "" ? null : Number(amount);
  const amountError = useLive
    ? null
    : amountNum == null
      ? "Enter an amount"
      : !Number.isFinite(amountNum)
        ? "Enter a valid amount"
        : amountNum === 0
          ? "Amount can't be zero — delete the line instead"
          : null;
  const quantityNum = quantity.trim() === "" ? null : Number(quantity);
  const qtyOk = quantityNum != null && Number.isFinite(quantityNum) && quantityNum > 0;
  const quantityError =
    quantityNum != null && (!Number.isFinite(quantityNum) || quantityNum < 0)
      ? "Enter a quantity of 0 or more"
      : useLive && !qtyOk
        ? "Enter a weight above 0 to use the live gold price"
        : null;
  const costNum = costBasis.trim() === "" ? null : Number(costBasis);
  const costErrorRaw =
    costNum != null && (!Number.isFinite(costNum) || costNum < 0) ? "Enter an amount paid of 0 or more" : null;
  // A hidden Track-profit cost basis is not sent (mobile), so it must not
  // block saving either.
  const costError = showTrack ? costErrorRaw : null;

  const showAmountError = amountError && (attempted || amount.trim() !== "");
  const showQuantityError = quantityError && (attempted || quantity.trim() !== "");
  const showCostError = costError && (attempted || costBasis.trim() !== "");
  const footerDisabled =
    busy || !!amountError || !!quantityError || !!costError || (useLive && !qtyOk);

  const handleSave = async () => {
    setAttempted(true);
    if (amountError || quantityError || costError) return;
    setBusy(true);
    try {
      const payload = {
        label: label.trim(),
        category,
        amount: useLive ? 0 : amountNum!,
        quantity: quantityNum,
        unit: useLive ? "gram" : unit.trim() || null,
        cost_basis: showTrack ? costNum : null,
        is_zakatable: zakatable,
        is_mine: zakatable,
        use_live_gold_price: useLive,
      };
      const saved = allocation
        ? await updateAllocation({ id: allocation.id, ...payload })
        : await addAllocation({ asset_id: asset.id, ...payload });
      if (isDefault && !saved.is_default) await setDefaultAllocation(saved.id);
      haptic.success();
      onSaved?.();
      onClose();
    } catch (err) {
      haptic.error();
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!allocation) return;
    setDeleting(true);
    try {
      await deleteAllocation(allocation.id);
      setConfirmingDelete(false);
      haptic.success();
      onSaved?.();
      onClose();
    } catch (err) {
      haptic.error();
      setConfirmingDelete(false);
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setDeleting(false);
    }
  };

  const allocLabel = allocation?.label?.trim() ? allocation.label.trim() : asset.name;

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill
          title={isEditing ? "Edit allocation" : "Add allocation"}
          subtitle={`In ${asset.name}`}
          onClose={onClose}
          footer={
            <SilverButton
              label={busy ? "Saving" : "Save"}
              variant="primary"
              full
              loading={busy}
              disabled={footerDisabled}
              onPress={handleSave}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <ScrollViewContent>
              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Label (optional)</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`label-${seedKey}`}
                    defaultValue={label}
                    placeholder="e.g. BTC, Cashback, Held for Ali"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setLabel(change.text)}
                  />
                </View>
              </View>

              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Category</AppText>
                <CategoryTiles
                  value={category}
                  onChange={setCategory}
                  minHeight={64}
                  paddingVertical={8}
                  iconSize={20}
                  labelMarginTop={6}
                />
              </View>

              <View layout={{ marginBottom: 16 }}>
                <AmountField
                  label="Amount"
                  value={amount}
                  onChangeText={setAmount}
                  allowNegative
                  editable={!busy}
                  derivedNote={useLive ? "Auto-computed from live gold price × weight" : undefined}
                  hint={showAmountError || useLive ? undefined : "Type a minus for a withdrawal"}
                />
                {showAmountError ? <AppText {...errorText()}>{amountError}</AppText> : null}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <View layout={{ flexDirection: "row", gap: 12 }}>
                  <View layout={{ flex: 1 }}>
                    <AppText {...fieldLabelText()}>{useLive ? "Weight (grams)" : "Quantity (optional)"}</AppText>
                    <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                      <TextInput
                        key={`quantity-${seedKey}`}
                        defaultValue={quantity}
                        placeholder="e.g. 15"
                        isUserInteractionEnabled={!busy}
                        layout={{ flex: 1 }}
                        onTextChanged={(change) => setQuantity(change.text)}
                      />
                    </View>
                  </View>
                  <View layout={{ flex: 1 }}>
                    <AppText {...fieldLabelText()}>Unit</AppText>
                    <View
                      layout={fieldBoxLayout()}
                      style={{ ...fieldBoxStyle(), opacity: useLive ? 0.5 : 1 }}
                    >
                      <TextInput
                        key={`unit-${seedKey}-${useLive ? "live" : "manual"}`}
                        defaultValue={useLive ? "gram" : unit}
                        placeholder="e.g. gram, BTC"
                        isUserInteractionEnabled={!busy && !useLive}
                        layout={{ flex: 1 }}
                        onTextChanged={(change) => setUnit(change.text)}
                      />
                    </View>
                  </View>
                </View>
                {showQuantityError ? <AppText {...errorText()}>{quantityError}</AppText> : null}
              </View>

              {isGold ? (
                <View layout={{ marginBottom: 16 }}>
                  <SwitchRow
                    title="Use live gold price"
                    description={
                      qtyOk || liveGold
                        ? "Value updates daily from Bank Negara Malaysia's gold price"
                        : "Enter the weight in grams above first"
                    }
                    value={liveGold}
                    disabled={busy || (!qtyOk && !liveGold)}
                    onValueChange={setLiveGold}
                  />
                </View>
              ) : null}

              <TrackToggle open={showTrack} onToggle={() => setShowTrack((prev) => !prev)} />
              {showTrack ? (
                <View layout={{ marginBottom: 16 }}>
                  <AmountField
                    label="Amount paid (cost basis)"
                    value={costBasis}
                    onChangeText={setCostBasis}
                    editable={!busy}
                    hint={showCostError ? undefined : "Used to work out your profit. Leave empty to skip."}
                  />
                  {showCostError ? <AppText {...errorText()}>{costError}</AppText> : null}
                </View>
              ) : null}

              <View layout={{ marginTop: 8 }}>
                <SwitchRow
                  title="Default payment line"
                  description={
                    allocation?.is_default
                      ? `${DEFAULT_LINE_EXPLAINER} To change it, turn this on for another line.`
                      : DEFAULT_LINE_EXPLAINER
                  }
                  value={isDefault}
                  disabled={busy || !!allocation?.is_default}
                  onValueChange={setIsDefault}
                />
              </View>

              <View layout={{ marginTop: 12, marginBottom: 12 }}>
                <SwitchRow
                  title="Zakatable?"
                  description="Counts toward your assets, net worth and zakat. Turn off if it isn't yours."
                  value={zakatable}
                  disabled={busy}
                  onValueChange={setZakatable}
                />
              </View>

              {isEditing ? (
                <View layout={{ marginTop: 16, marginBottom: 8 }}>
                  <SilverButton
                    label="Delete allocation"
                    variant="danger"
                    full
                    disabled={busy || deleting}
                    onPress={() => setConfirmingDelete(true)}
                  />
                </View>
              ) : null}
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        visible={confirmingDelete}
        title="Delete allocation?"
        description={`Remove “${allocLabel}” from this account? This cannot be undone.${
          allocation?.is_default
            ? " It is the default payment line; the next oldest line becomes the default."
            : ""
        }`}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        isLoading={deleting}
      />
    </>
  );
}

/** Mobile Track-profit disclosure row (min-h 44, Show/Hide at right). */
function TrackToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const latest = useRef(onToggle);
  latest.current = onToggle;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current();
    return recognizer;
  }, []);
  return (
    <View
      layout={{
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
      }}
      gestureRecognizers={[tap]}
    >
      <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink}>
        Track profit (optional)
      </AppText>
      <AppText fontSize={14} lineHeight={20} color={palette.inkSoft}>
        {open ? "Hide" : "Show"}
      </AppText>
    </View>
  );
}

// Port of mobile/components/asset/move-money-sheet.tsx: move money between
// two lines of the same account (not a transaction; total unchanged).
// Lives here because only allocation-sheet.tsx may be created in this
// pass. Eligible lines mirror mobile's canTakeDifference: lines valued by
// live gold price hold a derived amount and can't take a typed move.
// From/To are mobile's radio rows (not dropdowns); amounts precompute
// through the caller's formatRM prop, masked sign-less ("RM****") while
// hide-amounts is on, matching mobile useFormatRM semantics.

export function canMoveMoney(allocations: AssetAllocation[]): boolean {
  return allocations.filter((a) => !a.use_live_gold_price).length >= 2;
}

type MoveMoneyProps = {
  visible: boolean;
  onClose: () => void;
  asset: { id: number; name: string };
  allocations: AssetAllocation[];
  formatRM: (value: number) => string;
  onSaved?: () => void;
};

export function MoveMoneySheet({ visible, onClose, asset, allocations, formatRM, onSaved }: MoveMoneyProps) {
  const { error, isVisible, hideError, showError } = useErrorModal();
  const { mutateAsync: moveBetweenAllocations } = useMoveBetweenAllocations();
  const [hideAmounts] = useAtom(hideAmountsAtom);
  const [value, setValue] = useState("");
  const [fromId, setFromId] = useState<number | null>(null);
  const [toId, setToId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const lines = allocations.filter((a) => !a.use_live_gold_price);
  const nameOf = (a: AssetAllocation) => a.label?.trim() || asset.name;
  const displayAmount = (v: number) => (hideAmounts ? "RM****" : formatRM(v));

  // Seed only when the sheet opens: From is the default line if it holds
  // money, else the first line that does (mobile).
  useEffect(() => {
    if (!visible) return;
    setBusy(false);
    setValue("");
    const from = lines.find((a) => a.is_default && a.amount > 0) ?? lines.find((a) => a.amount > 0) ?? lines[0];
    setFromId(from?.id ?? null);
    setToId(lines.find((a) => a.id !== from?.id)?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const from = lines.find((a) => a.id === fromId);
  const to = lines.find((a) => a.id === toId);
  const parsed = value.trim() === "" ? NaN : round2(Number(value));
  const valid = Number.isFinite(parsed) && parsed > 0;
  const tooMuch = valid && !!from && parsed > round2(from.amount);
  const disabled = busy || !valid || tooMuch || !from || !to;

  const pickFrom = (id: number) => {
    haptic.select();
    setFromId(id);
    if (id === toId) setToId(lines.find((a) => a.id !== id)?.id ?? null);
  };
  const pickTo = (id: number) => {
    haptic.select();
    setToId(id);
    if (id === fromId) setFromId(lines.find((a) => a.id !== id)?.id ?? null);
  };

  const handleMove = async () => {
    if (!from || !to) return;
    setBusy(true);
    try {
      await moveBetweenAllocations({ fromId: from.id, toId: to.id, amount: parsed });
      haptic.success();
      onSaved?.();
      onClose();
    } catch (err) {
      haptic.error();
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const hint = !valid
    ? "Type how much to move. The account total stays the same and it's not counted as spending."
    : tooMuch
      ? `${nameOf(from!)} only holds ${displayAmount(from!.amount)}.`
      : from && to
        ? `${nameOf(from)} goes to ${displayAmount(round2(from.amount - parsed))}, ${nameOf(to)} to ${displayAmount(round2(to.amount + parsed))}. Total stays the same.`
        : "";

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill
          title="Move money"
          subtitle={`Between lines of ${asset.name}`}
          onClose={onClose}
          footer={
            <SilverButton
              label={busy ? "Moving" : "Move"}
              variant="primary"
              full
              loading={busy}
              disabled={disabled}
              onPress={handleMove}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <ScrollViewContent>
              <View layout={{ marginBottom: 16 }}>
                <AmountField label="Amount" value={value} onChangeText={setValue} editable={!busy} />
              </View>

              <AppText {...fieldLabelText()}>From</AppText>
              {lines.map((a, i) => (
                <LineChoiceRow
                  key={a.id}
                  title={`${nameOf(a)}${a.is_default ? "  ·  Default" : ""}`}
                  amountLabel={displayAmount(a.amount)}
                  selected={a.id === fromId}
                  divider={i > 0}
                  onPick={() => pickFrom(a.id)}
                />
              ))}

              <AppText {...fieldLabelText()} layout={{ marginTop: 16, marginBottom: 6 }}>
                To
              </AppText>
              {lines.map((a, i) => (
                <LineChoiceRow
                  key={a.id}
                  title={`${nameOf(a)}${a.is_default ? "  ·  Default" : ""}`}
                  amountLabel={displayAmount(a.amount)}
                  selected={a.id === toId}
                  divider={i > 0}
                  onPick={() => pickTo(a.id)}
                />
              ))}

              <AppText
                fontSize={13}
                lineHeight={20}
                color={tooMuch ? palette.ink : palette.inkSoft}
                layout={{ marginTop: 12, marginBottom: 12 }}
              >
                {hint}
              </AppText>
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  );
}

/** One mobile radio row for a line choice (min-h 52, py-2, gap-3). */
function LineChoiceRow({
  title,
  amountLabel,
  selected,
  divider,
  onPick,
}: {
  title: string;
  amountLabel: string;
  selected: boolean;
  divider: boolean;
  onPick: () => void;
}) {
  const latest = useRef(onPick);
  latest.current = onPick;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current();
    return recognizer;
  }, []);
  return (
    <>
      {divider ? (
        <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
      ) : null}
      <View
        layout={{
          minHeight: 52,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingVertical: 8,
        }}
        gestureRecognizers={[tap]}
      >
        <View
          layout={{ width: 20, height: 20, alignItems: "center", justifyContent: "center", borderWidth: 1 }}
          style={{
            borderColor: selected ? palette.verdigrisLt : palette.hairline,
            cornerRadius: 10,
          }}
        >
          {selected ? (
            <View layout={{ width: 10, height: 10 }} style={{ background: palette.verdigrisLt, cornerRadius: 5 }} />
          ) : null}
        </View>
        <View layout={{ flex: 1 }}>
          <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1}>
            {title}
          </AppText>
        </View>
        <AppText fontSize={14} lineHeight={20} color={palette.inkSoft}>
          {amountLabel}
        </AppText>
      </View>
    </>
  );
}
