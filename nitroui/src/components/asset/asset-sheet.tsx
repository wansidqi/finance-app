import { useEffect, useState } from "react";
import { ScrollView, ScrollViewContent, Text, TextInput, View } from "nitro-ui-renderer";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { Dropdown } from "../silver/dropdown";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { MoneyInput } from "../silver/money-input";
import { Sheet } from "../silver/sheet";
import { SwitchRow } from "../silver/switch-row";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { palette } from "../../constants/palette";
import type { AssetCategory, AssetInterface } from "../../interface/asset";
import {
  addAllocation,
  createAsset,
  deleteAsset,
  getAllocations,
  updateAllocation,
  updateAsset,
} from "../../local/asset-service";

// Port of mobile/components/asset/add-asset.tsx (create form), extended with
// the edit mode the mobile app drives from the account detail / options sheet.
// Port note: allocation-carried fields from mobile's create form are wired
// through createAsset's first-allocation input (quantity/unit, cost basis,
// is_zakatable, is_mine, use_live_gold_price). Mobile conflates the last two
// switches (is_mine follows isZakatable); here they are independent switches.
// Skipped vs mobile: the first-allocation label field. On edit, updateAsset
// only carries account fields (name/platform/note), so the allocation fields
// are applied to the account's single allocation when there is exactly one
// (or added as the first allocation when there is none, provided an amount
// or live-gold quantity exists — the service rejects a zero-amount first
// allocation); multi-allocation accounts keep them editable per-allocation
// elsewhere, and this sheet then only saves the account fields.

type Props = {
  visible: boolean;
  onClose: () => void;
  /** When set, the sheet edits this account instead of creating a new one. */
  asset?: AssetInterface | null;
  onSaved?: () => void;
};

const CATEGORY_OPTIONS: { value: AssetCategory; label: string }[] = [
  { value: "CASH", label: "Cash & Savings" },
  { value: "GOLD", label: "Gold" },
  { value: "CRYPTO", label: "Crypto" },
  { value: "STOCK", label: "Stock" },
];

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function AssetSheet({ visible, onClose, asset, onSaved }: Props) {
  const isEditing = !!asset;
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("");
  const [category, setCategory] = useState<AssetCategory>("CASH");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [costBasis, setCostBasis] = useState("");
  const [isZakatable, setIsZakatable] = useState(true);
  const [isMine, setIsMine] = useState(true);
  const [useLiveGoldPrice, setUseLiveGoldPrice] = useState(false);
  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Re-seed every open. The renderer's TextInput is uncontrolled, so the
  // seedKey remount pushes the seeded defaultValue into the fields.
  useEffect(() => {
    if (!visible) return;
    setName(asset?.name ?? "");
    setPlatform(asset?.platform ?? "");
    setCategory(asset?.categories?.[0] ?? "CASH");
    setAmount(asset && asset.price !== 0 ? toAmountText(asset.price) : "");
    setNote(asset?.note ?? "");
    setQuantity("");
    setUnit("");
    setCostBasis("");
    setIsZakatable(true);
    setIsMine(true);
    setUseLiveGoldPrice(false);
    setAttempted(false);
    setConfirmingDelete(false);
    setSeedKey((k) => k + 1);
  }, [visible, asset]);

  // Allocation-carried fields live on the first allocation; seed from it on
  // edit (AssetInterface aggregates them away). Applying it bumps seedKey so
  // the uncontrolled quantity/unit inputs remount with the fetched values.
  useEffect(() => {
    if (!visible || !asset) return;
    let cancelled = false;
    getAllocations(asset.id)
      .then((allocations) => {
        if (cancelled || allocations.length === 0) return;
        const a = allocations[0];
        setCategory(a.category);
        setQuantity(a.quantity != null ? String(a.quantity) : "");
        setUnit(a.unit ?? "");
        setCostBasis(a.cost_basis != null ? toAmountText(a.cost_basis) : "");
        setIsZakatable(a.is_zakatable);
        setIsMine(a.is_mine);
        setUseLiveGoldPrice(a.use_live_gold_price);
        setSeedKey((k) => k + 1);
      })
      .catch(() => {
        // Seeding is best-effort: defaults stay, saving still works.
      });
    return () => {
      cancelled = true;
    };
  }, [visible, asset]);

  // Live gold pricing only applies to GOLD — drop it if the category changes.
  useEffect(() => {
    if (category !== "GOLD") setUseLiveGoldPrice(false);
  }, [category]);

  const nameError = name.trim() ? null : "Account name is required";
  const amountNum = amount.trim() === "" ? null : Number(amount);
  const amountError =
    amountNum != null && amountNum !== 0 && !Number.isFinite(amountNum)
      ? "Enter a valid amount"
      : null;
  const quantityNum = quantity.trim() === "" ? null : Number(quantity);
  const quantityError =
    quantityNum != null && (!Number.isFinite(quantityNum) || quantityNum < 0)
      ? "Enter a weight/quantity of 0 or more"
      : useLiveGoldPrice && (quantityNum == null || quantityNum <= 0)
        ? "Enter a weight above 0 to use the live gold price"
        : null;
  const costNum = costBasis.trim() === "" ? null : Number(costBasis);
  const costError =
    costNum != null && (!Number.isFinite(costNum) || costNum < 0) ? "Enter an amount paid of 0 or more" : null;
  // Gold kinds carry quantity as weight (grams); other categories carry quantity + unit text.
  const isGold = category === "GOLD";
  const unitValue = useLiveGoldPrice ? "gram" : isGold ? null : unit.trim() || null;

  const handleSave = async () => {
    setAttempted(true);
    if (nameError || amountError || quantityError || costError) return;
    setBusy(true);
    try {
      if (asset) {
        await updateAsset(asset.id, {
          name: name.trim(),
          platform: platform.trim() || null,
          note: note.trim() || null,
        });
        // Balance/category/quantity/cost/switches live on allocations: sync
        // the single-allocation case, seed the first allocation when the
        // account has none (needs an amount, or a live-gold quantity).
        const allocations = await getAllocations(asset.id);
        if (allocations.length === 0) {
          if ((amountNum != null && amountNum !== 0) || useLiveGoldPrice) {
            await addAllocation({
              asset_id: asset.id,
              category,
              amount: useLiveGoldPrice ? undefined : amountNum!,
              quantity: quantityNum,
              unit: unitValue,
              cost_basis: costNum,
              is_zakatable: isZakatable,
              is_mine: isMine,
              use_live_gold_price: useLiveGoldPrice,
            });
          }
        } else if (allocations.length === 1) {
          const a = allocations[0];
          // An empty/0 amount keeps the stored value (existing behaviour),
          // except when switching live pricing off, where the derived value
          // the user saw must become the stored amount.
          const amountChanged =
            amountNum != null && amountNum !== 0 && Math.abs(amountNum - a.amount) > 0.005;
          const desiredUnit = isGold && !useLiveGoldPrice ? a.unit : unitValue;
          const patch: {
            category?: AssetCategory;
            amount?: number;
            quantity?: number | null;
            unit?: string | null;
            cost_basis?: number | null;
            is_zakatable?: boolean;
            is_mine?: boolean;
            use_live_gold_price?: boolean;
          } = {};
          if (a.category !== category) patch.category = category;
          if (amountChanged || (a.use_live_gold_price && !useLiveGoldPrice)) {
            patch.amount = amountNum != null && amountNum !== 0 ? amountNum : a.amount;
          }
          if (quantityNum !== a.quantity) patch.quantity = quantityNum;
          if (desiredUnit !== a.unit) patch.unit = desiredUnit;
          if (costNum !== a.cost_basis) patch.cost_basis = costNum;
          if (a.is_zakatable !== isZakatable) patch.is_zakatable = isZakatable;
          if (a.is_mine !== isMine) patch.is_mine = isMine;
          if (a.use_live_gold_price !== useLiveGoldPrice) {
            patch.use_live_gold_price = useLiveGoldPrice;
            if (useLiveGoldPrice && patch.amount === undefined) patch.amount = a.amount;
          }
          if (Object.keys(patch).length > 0) {
            await updateAllocation(a.id, patch);
          }
        }
      } else {
        await createAsset({
          name: name.trim(),
          platform: platform.trim() || null,
          note: note.trim() || null,
          category,
          amount:
            useLiveGoldPrice || amountNum == null || amountNum === 0 ? undefined : amountNum,
          quantity: quantityNum ?? undefined,
          unit: unitValue ?? undefined,
          cost_basis: costNum ?? undefined,
          is_zakatable: isZakatable,
          is_mine: isMine,
          use_live_gold_price: useLiveGoldPrice,
        });
      }
      onSaved?.();
      onClose();
    } catch (err) {
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!asset) return;
    setDeleting(true);
    try {
      await deleteAsset(asset.id);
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

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill
          title={isEditing ? "Edit account" : "New account"}
          subtitle="Where you keep it. Add what it holds now or later"
          onClose={onClose}
          footer={
            <SilverButton
              label={busy ? "Saving…" : isEditing ? "Save changes" : "Create account"}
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
                <Text {...fieldLabelText()}>Account name</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`name-${seedKey}`}
                    defaultValue={name}
                    placeholder="e.g., Maybank, Luno, Moomoo"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setName(change.text)}
                  />
                </View>
                {attempted && nameError ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {nameError}
                  </Text>
                ) : null}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Platform (optional)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`platform-${seedKey}`}
                    defaultValue={platform}
                    placeholder="e.g., Maybank, Luno, Moomoo"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setPlatform(change.text)}
                  />
                </View>
                <Text {...hintText()}>Where the account is held. Leave empty if the name says it.</Text>
              </View>

              <Dropdown
                label="Category"
                value={category}
                options={CATEGORY_OPTIONS}
                onChange={(v) => setCategory(v)}
                resetKey={seedKey}
              />

              {isGold ? (
                <View layout={{ marginBottom: 16 }}>
                  <Text {...fieldLabelText()}>Weight (grams)</Text>
                  <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                    <TextInput
                      key={`quantity-${seedKey}`}
                      defaultValue={quantity}
                      placeholder="e.g., 42"
                      isUserInteractionEnabled={!busy}
                      layout={{ flex: 1 }}
                      onTextChanged={(change) => setQuantity(change.text)}
                    />
                  </View>
                  {attempted && quantityError ? (
                    <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                      {quantityError}
                    </Text>
                  ) : null}
                  <View layout={{ marginTop: 12 }}>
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
                </View>
              ) : null}

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>{isEditing ? "Balance" : "Amount (optional)"}</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                    RM
                  </Text>
                  <MoneyInput
                    placeholder="0.00"
                    value={amount}
                    onChangeText={setAmount}
                    editable={!busy}
                    layout={{ flex: 1 }}
                  />
                </View>
                {attempted && amountError ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {amountError}
                  </Text>
                ) : useLiveGoldPrice ? (
                  <Text {...hintText()}>Worked out from today's gold price × your weight.</Text>
                ) : (
                  <Text {...hintText()}>
                    {isEditing
                      ? "Updates this account's balance when it has a single holding line."
                      : "Leave empty to add allocations later, like different tokens."}
                  </Text>
                )}
              </View>

              {!isGold ? (
                <View layout={{ marginBottom: 16 }}>
                <View layout={{ flexDirection: "row" }}>
                  <View layout={{ flex: 1, marginRight: 12 }}>
                    <Text {...fieldLabelText()}>Quantity</Text>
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
                        defaultValue={unit}
                        placeholder="e.g., shares"
                        isUserInteractionEnabled={!busy}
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

              <View layout={{ marginBottom: 16 }}>
                <SwitchRow
                  title="Mine"
                  description="Held for others when off — excluded from your net worth."
                  value={isMine}
                  disabled={busy}
                  onValueChange={setIsMine}
                />
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Note (optional)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`note-${seedKey}`}
                    defaultValue={note}
                    placeholder="e.g., Held for Ali, repay by Sept"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setNote(change.text)}
                  />
                </View>
              </View>

              {isEditing ? (
                <SilverButton
                  label="Delete account"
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
        title="Delete this account?"
        description={`“${asset?.name ?? ""}” and its allocations will be removed. This cannot be undone.`}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        isLoading={deleting}
      />
    </>
  );
}
