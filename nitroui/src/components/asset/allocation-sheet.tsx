import { useEffect, useState } from "react";
import { ScrollView, ScrollViewContent, Text, TextInput, View } from "nitro-ui-renderer";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { Dropdown } from "../silver/dropdown";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { MoneyInput } from "../silver/money-input";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SwitchRow } from "../silver/switch-row";
import { palette } from "../../constants/palette";
import type { AssetAllocation, AssetCategory } from "../../interface/asset";
import {
  addAllocation,
  deleteAllocation,
  moveBetweenAllocations,
  setDefaultAllocation,
  updateAllocation,
} from "../../local/asset-service";
import { round2 } from "../../local/money";

// Port of mobile/components/asset/allocation-sheet.tsx (create + edit one
// allocation line), following nitroui asset-sheet.tsx field patterns:
// uncontrolled TextInputs reseeded via seedKey, MoneyInput for amounts,
// Dropdown for category, SwitchRows for the flags.
// Deviations from mobile, matching asset-sheet.tsx: is_zakatable and
// is_mine are independent switches here (mobile conflates them behind one
// "Zakatable?" switch). The default flag has no service input field, so
// it is applied after save via setDefaultAllocation when the switch is on
// and the saved line is not already default (mobile does the same); the
// current default's switch is disabled — the role moves by turning it on
// for another line, never by switching it off.
// Delete lives here in edit mode: the ConfirmDeleteModal is a sibling
// after SheetHost (asset-sheet.tsx pattern), never inside the sheet.

type Props = {
  visible: boolean;
  onClose: () => void;
  asset: { id: number; name: string };
  /** When set, the sheet edits this allocation instead of creating one. */
  allocation?: AssetAllocation | null;
  onSaved?: () => void;
};

const CATEGORY_OPTIONS: { value: AssetCategory; label: string }[] = [
  { value: "CASH", label: "Cash & Savings" },
  { value: "GOLD", label: "Gold" },
  { value: "CRYPTO", label: "Crypto" },
  { value: "STOCK", label: "Stock" },
];

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function AllocationSheet({ visible, onClose, asset, allocation, onSaved }: Props) {
  const isEditing = !!allocation;
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [label, setLabel] = useState("");
  const [category, setCategory] = useState<AssetCategory>("CASH");
  const [amount, setAmount] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [costBasis, setCostBasis] = useState("");
  const [isZakatable, setIsZakatable] = useState(true);
  const [isMine, setIsMine] = useState(true);
  const [useLiveGoldPrice, setUseLiveGoldPrice] = useState(false);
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
      setIsZakatable(allocation.is_zakatable);
      setIsMine(allocation.is_mine);
      setUseLiveGoldPrice(allocation.category === "GOLD" && allocation.use_live_gold_price);
      setIsDefault(allocation.is_default);
    } else {
      setLabel("");
      setCategory("CASH");
      setAmount("");
      setQuantity("");
      setUnit("");
      setCostBasis("");
      setIsZakatable(true);
      setIsMine(true);
      setUseLiveGoldPrice(false);
      setIsDefault(false);
    }
    setSeedKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, allocation?.id]);

  const isGold = category === "GOLD";
  const useLive = isGold && useLiveGoldPrice;

  // Live gold pricing only applies to GOLD — drop it if the category changes.
  useEffect(() => {
    if (category !== "GOLD") setUseLiveGoldPrice(false);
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
  const quantityError =
    quantityNum != null && (!Number.isFinite(quantityNum) || quantityNum < 0)
      ? "Enter a quantity of 0 or more"
      : useLive && (quantityNum == null || quantityNum <= 0)
        ? "Enter a weight above 0 to use the live gold price"
        : null;
  const costNum = costBasis.trim() === "" ? null : Number(costBasis);
  const costError =
    costNum != null && (!Number.isFinite(costNum) || costNum < 0) ? "Enter an amount paid of 0 or more" : null;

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
        cost_basis: costNum,
        is_zakatable: isZakatable,
        is_mine: isMine,
        use_live_gold_price: useLive,
      };
      const saved = allocation
        ? await updateAllocation(allocation.id, payload)
        : await addAllocation({ asset_id: asset.id, ...payload });
      if (isDefault && !saved.is_default) await setDefaultAllocation(saved.id);
      onSaved?.();
      onClose();
    } catch (err) {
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
      onSaved?.();
      onClose();
    } catch (err) {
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
              label={busy ? "Saving…" : "Save"}
              variant="primary"
              full
              loading={busy}
              disabled={busy}
              onPress={handleSave}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Label (optional)</Text>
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

              <Dropdown
                label="Category"
                value={category}
                options={CATEGORY_OPTIONS}
                onChange={(v) => setCategory(v)}
                resetKey={seedKey}
              />

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Amount</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                    RM
                  </Text>
                  <MoneyInput
                    placeholder="0.00"
                    value={amount}
                    onChangeText={setAmount}
                    allowNegative
                    editable={!busy && !useLive}
                    layout={{ flex: 1 }}
                  />
                </View>
                {attempted && amountError ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {amountError}
                  </Text>
                ) : useLive ? (
                  <Text {...hintText()}>Auto-computed from live gold price × weight.</Text>
                ) : (
                  <Text {...hintText()}>Type a minus for a withdrawal.</Text>
                )}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <View layout={{ flexDirection: "row" }}>
                  <View layout={{ flex: 1, marginRight: 12 }}>
                    <Text {...fieldLabelText()}>{isGold ? "Weight (grams)" : "Quantity (optional)"}</Text>
                    <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                      <TextInput
                        key={`quantity-${seedKey}`}
                        defaultValue={quantity}
                        placeholder="e.g., 15"
                        isUserInteractionEnabled={!busy}
                        layout={{ flex: 1 }}
                        onTextChanged={(change) => setQuantity(change.text)}
                      />
                    </View>
                  </View>
                  <View layout={{ flex: 1 }}>
                    <Text {...fieldLabelText()}>Unit</Text>
                    <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                      <TextInput
                        key={`unit-${seedKey}`}
                        defaultValue={useLive ? "gram" : unit}
                        placeholder="e.g., shares"
                        isUserInteractionEnabled={!busy && !useLive}
                        layout={{ flex: 1 }}
                        onTextChanged={(change) => setUnit(change.text)}
                      />
                    </View>
                  </View>
                </View>
                {attempted && quantityError ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {quantityError}
                  </Text>
                ) : null}
              </View>

              {isGold ? (
                <View layout={{ marginBottom: 16 }}>
                  <SwitchRow
                    title="Use live gold price"
                    description={
                      quantityNum != null && quantityNum > 0
                        ? "Updates daily from Bank Negara Malaysia, so you never edit it yourself"
                        : "Enter the weight first"
                    }
                    value={useLiveGoldPrice}
                    disabled={busy || !(quantityNum != null && quantityNum > 0)}
                    onValueChange={setUseLiveGoldPrice}
                  />
                </View>
              ) : null}

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Amount paid (optional)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                    RM
                  </Text>
                  <MoneyInput
                    placeholder="Total you paid"
                    value={costBasis}
                    onChangeText={setCostBasis}
                    editable={!busy}
                    layout={{ flex: 1 }}
                  />
                </View>
                {attempted && costError ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {costError}
                  </Text>
                ) : (
                  <Text {...hintText()}>Used to work out your profit %.</Text>
                )}
              </View>

              <View layout={{ marginBottom: 12 }}>
                <SwitchRow
                  title="Counts for zakat"
                  description="Counts toward your assets, net worth and zakat. Turn off if it isn't yours."
                  value={isZakatable}
                  disabled={busy}
                  onValueChange={setIsZakatable}
                />
              </View>

              <View layout={{ marginBottom: 12 }}>
                <SwitchRow
                  title="Mine"
                  description="Held for others when off — excluded from your net worth."
                  value={isMine}
                  disabled={busy}
                  onValueChange={setIsMine}
                />
              </View>

              <View layout={{ marginBottom: 16 }}>
                <SwitchRow
                  title="Default payment line"
                  description={
                    allocation?.is_default
                      ? "Transactions linked to this account use this line. To change it, turn this on for another line."
                      : "Transactions linked to this account add to or take from the default line."
                  }
                  value={isDefault}
                  disabled={busy || !!allocation?.is_default}
                  onValueChange={setIsDefault}
                />
              </View>

              {isEditing ? (
                <SilverButton
                  label="Delete allocation"
                  variant="danger"
                  full
                  disabled={busy || deleting}
                  onPress={() => setConfirmingDelete(true)}
                />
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

// Port of mobile/components/asset/move-money-sheet.tsx: move money between
// two lines of the same account (not a transaction; total unchanged).
// Lives here because only allocation-sheet.tsx may be created in this
// pass. Eligible lines mirror mobile's canTakeDifference: lines valued by
// live gold price hold a derived amount and can't take a typed move.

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
  const [value, setValue] = useState("");
  const [fromId, setFromId] = useState<number | null>(null);
  const [toId, setToId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const lines = allocations.filter((a) => !a.use_live_gold_price);
  const nameOf = (a: AssetAllocation) => a.label?.trim() || asset.name;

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

  const lineOptions = lines.map((a) => ({
    value: String(a.id),
    label: `${nameOf(a)} · ${formatRM(a.amount)}${a.is_default ? " · Default" : ""}`,
  }));

  const pickFrom = (id: number) => {
    setFromId(id);
    if (id === toId) setToId(lines.find((a) => a.id !== id)?.id ?? null);
  };
  const pickTo = (id: number) => {
    setToId(id);
    if (id === fromId) setFromId(lines.find((a) => a.id !== id)?.id ?? null);
  };

  const handleMove = async () => {
    if (!from || !to) return;
    setBusy(true);
    try {
      await moveBetweenAllocations(from.id, to.id, parsed);
      onSaved?.();
      onClose();
    } catch (err) {
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const hint = !valid
    ? "Type how much to move. The account total stays the same and it's not counted as spending."
    : tooMuch
      ? `${nameOf(from!)} only holds ${formatRM(from!.amount)}.`
      : from && to
        ? `${nameOf(from)} goes to ${formatRM(round2(from.amount - parsed))}, ${nameOf(to)} to ${formatRM(round2(to.amount + parsed))}. Total stays the same.`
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
              label={busy ? "Moving…" : "Move money"}
              variant="primary"
              full
              loading={busy}
              disabled={disabled}
              onPress={handleMove}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Amount</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                    RM
                  </Text>
                  <MoneyInput
                    placeholder="0.00"
                    value={value}
                    onChangeText={setValue}
                    editable={!busy}
                    layout={{ flex: 1 }}
                  />
                </View>
              </View>

              <Dropdown
                label="From"
                value={fromId != null ? String(fromId) : ""}
                options={lineOptions}
                onChange={(v) => pickFrom(Number(v))}
              />
              <Dropdown
                label="To"
                value={toId != null ? String(toId) : ""}
                options={lineOptions}
                onChange={(v) => pickTo(Number(v))}
              />

              <Text color={tooMuch ? palette.ink : palette.inkSoft} fontSize={13} lineHeight={18} layout={{ marginBottom: 12 }}>
                {hint}
              </Text>
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  );
}
