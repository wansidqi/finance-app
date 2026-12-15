import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ScrollView, ScrollViewContent, TapGestureRecognizer, TextInput, View } from "nitro-ui-renderer";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AmountField } from "../silver/amount-field";
import { AppText } from "../silver/app-text";
import { errorText, fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SilverIcon } from "../silver/silver-icon";
import { SwitchRow } from "../silver/switch-row";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import type { AssetCategory, AssetInterface } from "../../interface/asset";
import {
  useAddAllocation,
  useCreateAsset,
  useDeleteAsset,
  useGetAllocations,
  useSetAccountTotal,
  useUpdateAllocation,
  useUpdateAsset,
} from "../../services/asset";
import { round2 } from "../../local/money";

// Pixel port of mobile/components/asset/add-asset.tsx (create form), extended
// with the edit mode the mobile app drives from the account detail / options
// sheet. Mobile geometry kept exactly: category tiles first (mb-5), name,
// gold weight, amount, the single "Zakatable?" switch, then a collapsed
// "More details" disclosure (label / quantity+unit / amount paid / note).
// Nitro-retained divergences (no mobile counterpart in this merged sheet):
// the Platform field (edit mode only, after the name — create sends null),
// the Delete account button at the foot (mobile AccountOptionsSheet
// placement), and inline validation errors under invalid fields.
//
// Port note: mobile conflates is_mine behind the one "Zakatable?" switch
// (is_mine follows isZakatable); kept pixel-exact here — on edit the switch
// seeds from is_zakatable && is_mine and writes both flags. Allocation-
// carried fields are wired through createAsset's first-allocation input
// (label/quantity/unit, cost basis, flags); on edit, updateAsset only
// carries account fields (name/platform/note), so the allocation fields
// are applied to the account's single allocation when there is exactly one
// (or added as the first allocation when there is none, provided an amount
// or live-gold quantity exists — the service rejects a zero-amount first
// allocation); on multi-allocation accounts the Balance field instead goes
// through set-total (the typed total minus the current total lands on the
// default line), as mobile's SetTotalSheet does.

type Props = {
  visible: boolean;
  onClose: () => void;
  /** When set, the sheet edits this account instead of creating a new one. */
  asset?: AssetInterface | null;
  onSaved?: () => void;
  /** Quick-add mode: the parent popup supplies the scrim/drag (mobile parity). */
  embedded?: boolean;
  /** Rendered under the sheet title (the quick-add mode switcher). */
  switcher?: ReactNode;
  /** Fill-mode sheet height override (quick-add popup: one shared height for every mode). */
  heightOverride?: number;
};

export const CATEGORIES = ["CASH", "GOLD", "CRYPTO", "STOCK"] as const;

export const CATEGORY_LABEL: Record<(typeof CATEGORIES)[number], string> = {
  CASH: "Cash",
  GOLD: "Gold",
  CRYPTO: "Crypto",
  STOCK: "Stocks",
};

export const CATEGORY_ICON: Record<(typeof CATEGORIES)[number], string> = {
  CASH: "cash",
  GOLD: "diamond",
  CRYPTO: "logo-bitcoin",
  STOCK: "trending-up",
};

/**
 * Four equal category choices in one row (mobile add-asset tiles, gap-2).
 * Size props default to the add-asset geometry (min-h 56, icon 18, py-1.5,
 * label mt-1); the allocation sheet passes its larger mobile geometry
 * (min-h 64, icon 20, py-2, label mt-1.5).
 */
export function CategoryTiles({
  value,
  onChange,
  minHeight = 56,
  paddingVertical = 6,
  iconSize = 18,
  labelMarginTop = 4,
}: {
  value: AssetCategory;
  onChange: (category: AssetCategory) => void;
  minHeight?: number;
  paddingVertical?: number;
  iconSize?: number;
  labelMarginTop?: number;
}) {
  return (
    <View layout={{ flexDirection: "row", gap: 8 }}>
      {CATEGORIES.map((item) => (
        <CategoryTile
          key={item}
          selected={value === item}
          icon={CATEGORY_ICON[item]}
          label={CATEGORY_LABEL[item]}
          minHeight={minHeight}
          paddingVertical={paddingVertical}
          iconSize={iconSize}
          labelMarginTop={labelMarginTop}
          onPress={() => onChange(item)}
        />
      ))}
    </View>
  );
}

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function AssetSheet({ visible, onClose, asset, onSaved, embedded, switcher, heightOverride }: Props) {
  const isEditing = !!asset;
  const { error, isVisible, hideError, showError } = useErrorModal();

  // Mobile parity: reads/writes go through the ported react-query services so
  // a mutation invalidates ["assets"]/["assets/allocations"], and a sign-in's
  // resetQueries in App.tsx refetches them (no stale signed-out data).
  const { data: allocations } = useGetAllocations(asset?.id ?? 0);
  const { mutateAsync: createAsset } = useCreateAsset();
  const { mutateAsync: updateAsset } = useUpdateAsset();
  const { mutateAsync: deleteAsset } = useDeleteAsset(asset?.id);
  const { mutateAsync: addAllocation } = useAddAllocation();
  const { mutateAsync: updateAllocation } = useUpdateAllocation();
  const { mutateAsync: setAccountTotal } = useSetAccountTotal();

  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("");
  const [category, setCategory] = useState<AssetCategory>("CASH");
  const [amount, setAmount] = useState("");
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [costBasis, setCostBasis] = useState("");
  const [isZakatable, setIsZakatable] = useState(true);
  const [useLiveGoldPrice, setUseLiveGoldPrice] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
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
    setLabel("");
    setNote(asset?.note ?? "");
    setQuantity("");
    setUnit("");
    setCostBasis("");
    setIsZakatable(true);
    setUseLiveGoldPrice(false);
    setShowDetails(false);
    setAttempted(false);
    setConfirmingDelete(false);
    setSeedKey((k) => k + 1);
  }, [visible, asset]);

  // Allocation-carried fields live on the first allocation; seed from it on
  // edit (AssetInterface aggregates them away). Applying it bumps seedKey so
  // the uncontrolled label/quantity/unit inputs remount with the fetched
  // values. The one Zakatable? switch seeds from both flags (mobile).
  const seededAllocationForRef = useRef<number | null>(null);
  useEffect(() => {
    if (!visible) {
      seededAllocationForRef.current = null;
      return;
    }
    if (!asset || !allocations || allocations.length === 0) return;
    // Seed once per open/account: a cache refetch must not wipe edits.
    if (seededAllocationForRef.current === asset.id) return;
    seededAllocationForRef.current = asset.id;
    const a = allocations[0];
    setCategory(a.category);
    setLabel(a.label ?? "");
    setQuantity(a.quantity != null ? String(a.quantity) : "");
    setUnit(a.unit ?? "");
    setCostBasis(a.cost_basis != null ? toAmountText(a.cost_basis) : "");
    setIsZakatable(a.is_zakatable && a.is_mine);
    setUseLiveGoldPrice(a.use_live_gold_price);
    setSeedKey((k) => k + 1);
  }, [visible, asset, allocations]);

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
  const qtyPositive = quantityNum != null && Number.isFinite(quantityNum) && quantityNum > 0;
  const quantityError =
    quantityNum != null && (!Number.isFinite(quantityNum) || quantityNum < 0)
      ? "Enter a weight/quantity of 0 or more"
      : useLiveGoldPrice && !qtyPositive
        ? "Enter a weight above 0 to use the live gold price"
        : null;
  const costNum = costBasis.trim() === "" ? null : Number(costBasis);
  const costError =
    costNum != null && (!Number.isFinite(costNum) || costNum < 0) ? "Enter an amount paid of 0 or more" : null;
  // Gold kinds carry quantity as weight (grams); other categories carry quantity + unit text.
  const isGold = category === "GOLD";
  const unitValue = useLiveGoldPrice ? "gram" : isGold ? null : unit.trim() || null;

  const showNameError = attempted && nameError;
  const showAmountError = amountError && (attempted || amount.trim() !== "");
  const showQuantityError =
    quantityError && (attempted || quantity.trim() !== "" || useLiveGoldPrice);
  const showCostError = costError && (attempted || costBasis.trim() !== "");
  // Mobile disables Create while the name is empty or live gold has no
  // weight; here a tap on an empty name still reveals its error (nitro
  // functional fix), while genuinely invalid numbers disable the button.
  const footerDisabled = busy || !!amountError || !!quantityError || !!costError;

  const handleSave = async () => {
    setAttempted(true);
    if (nameError || amountError || quantityError || costError) return;
    setBusy(true);
    try {
      if (asset) {
        await updateAsset({
          id: asset.id,
          name: name.trim(),
          platform: platform.trim() || null,
          note: note.trim() || null,
        });
        // Balance/category/label/quantity/cost/switch live on allocations:
        // sync the single-allocation case, seed the first allocation when
        // the account has none (needs an amount, or a live-gold quantity).
        const rows = allocations ?? [];
        if (rows.length === 0) {
          if ((amountNum != null && amountNum !== 0) || useLiveGoldPrice) {
            await addAllocation({
              asset_id: asset.id,
              label: label.trim(),
              category,
              amount: useLiveGoldPrice ? undefined : amountNum!,
              quantity: quantityNum,
              unit: unitValue,
              cost_basis: costNum,
              is_zakatable: isZakatable,
              is_mine: isZakatable,
              use_live_gold_price: useLiveGoldPrice,
            });
          }
        } else if (rows.length === 1) {
          const a = rows[0];
          // An empty/0 amount keeps the stored value (existing behaviour),
          // except when switching live pricing off, where the derived value
          // the user saw must become the stored amount.
          const amountChanged =
            amountNum != null && amountNum !== 0 && Math.abs(amountNum - a.amount) > 0.005;
          const desiredUnit = isGold && !useLiveGoldPrice ? a.unit : unitValue;
          const patch: {
            label?: string;
            category?: AssetCategory;
            amount?: number;
            quantity?: number | null;
            unit?: string | null;
            cost_basis?: number | null;
            is_zakatable?: boolean;
            is_mine?: boolean;
            use_live_gold_price?: boolean;
          } = {};
          if (label.trim() !== a.label) patch.label = label.trim();
          if (a.category !== category) patch.category = category;
          if (amountChanged || (a.use_live_gold_price && !useLiveGoldPrice)) {
            patch.amount = amountNum != null && amountNum !== 0 ? amountNum : a.amount;
          }
          if (quantityNum !== a.quantity) patch.quantity = quantityNum;
          if (desiredUnit !== a.unit) patch.unit = desiredUnit;
          if (costNum !== a.cost_basis) patch.cost_basis = costNum;
          if (a.is_zakatable !== isZakatable) patch.is_zakatable = isZakatable;
          if (a.is_mine !== isZakatable) patch.is_mine = isZakatable;
          if (a.use_live_gold_price !== useLiveGoldPrice) {
            patch.use_live_gold_price = useLiveGoldPrice;
            if (useLiveGoldPrice && patch.amount === undefined) patch.amount = a.amount;
          }
          if (Object.keys(patch).length > 0) {
            await updateAllocation({ id: a.id, ...patch });
          }
        } else if (rows.length > 1 && amountNum != null && amountNum !== 0) {
          // Multiple lines: the Balance field holds the account total (the
          // is_mine lines, as seeded from asset.price), so apply it as a
          // set-total — the difference goes to the default line that can
          // take it, on top of whatever held-for-others lines hold.
          const mineTotal = round2(rows.filter((a) => a.is_mine).reduce((s, a) => s + a.amount, 0));
          if (Math.abs(amountNum - mineTotal) > 0.005) {
            const notMineTotal = round2(rows.filter((a) => !a.is_mine).reduce((s, a) => s + a.amount, 0));
            const target =
              rows.find((a) => a.is_default && !a.use_live_gold_price) ?? rows.find((a) => !a.use_live_gold_price);
            if (target) {
              await setAccountTotal({
                assetId: asset.id,
                total: round2(amountNum + notMineTotal),
                allocationId: target.id,
              });
            }
          }
        }
      } else {
        await createAsset({
          name: name.trim(),
          platform: platform.trim() || null,
          label: label.trim() || undefined,
          note: note.trim() || null,
          category,
          amount:
            useLiveGoldPrice || amountNum == null || amountNum === 0 ? undefined : amountNum,
          quantity: quantityNum ?? undefined,
          unit: unitValue ?? undefined,
          cost_basis: costNum ?? undefined,
          is_zakatable: isZakatable,
          is_mine: isZakatable,
          use_live_gold_price: useLiveGoldPrice,
        });
      }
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
    if (!asset) return;
    setDeleting(true);
    try {
      await deleteAsset();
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

  return (
    <>
      <SheetHost visible={visible} onClose={onClose} embedded={embedded}>
        <Sheet
          fill
          heightOverride={heightOverride}
          title={isEditing ? "Edit account" : "New account"}
          subtitle="Where you keep it. Add what it holds now or later"
          onClose={onClose}
          header={switcher}
          footer={
            <SilverButton
              label={busy ? "Saving" : isEditing ? "Save changes" : "Create account"}
              variant="primary"
              full
              loading={busy}
              disabled={footerDisabled}
              onPress={handleSave}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 4 }}>
              {/* Category: four equal choices in one row (mobile mb-5) */}
              <View layout={{ marginBottom: 20 }}>
                <AppText {...fieldLabelText()}>Category</AppText>
                <CategoryTiles value={category} onChange={setCategory} />
              </View>

              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Account name</AppText>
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
                {showNameError ? <AppText {...errorText()}>{nameError}</AppText> : null}
              </View>

              {isEditing ? (
                <View layout={{ marginBottom: 16 }}>
                  <AppText {...fieldLabelText()}>Platform (optional)</AppText>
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
                  <AppText {...hintText()}>Where the account is held. Leave empty if the name says it.</AppText>
                </View>
              ) : null}

              {isGold ? (
                <View layout={{ marginBottom: 16 }}>
                  <AppText {...fieldLabelText()}>Weight (grams)</AppText>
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
                  {showQuantityError ? <AppText {...errorText()}>{quantityError}</AppText> : null}
                  <View layout={{ marginTop: 12 }}>
                    <SwitchRow
                      title="Use live gold price"
                      description={
                        qtyPositive
                          ? "Updates daily from Bank Negara Malaysia, so you never edit it yourself"
                          : "Enter the weight first"
                      }
                      value={useLiveGoldPrice}
                      disabled={busy || !qtyPositive}
                      onValueChange={setUseLiveGoldPrice}
                    />
                  </View>
                </View>
              ) : null}

              <View layout={{ marginBottom: 16 }}>
                <AmountField
                  label={isEditing ? "Balance" : "Amount (optional)"}
                  value={amount}
                  onChangeText={setAmount}
                  editable={!busy}
                  derivedNote={
                    useLiveGoldPrice ? "Worked out from today's gold price × your weight" : undefined
                  }
                  hint={
                    showAmountError || useLiveGoldPrice
                      ? undefined
                      : isEditing
                        ? "Updates this account's balance — on multi-line accounts the difference goes to the default line."
                        : "Leave empty to add allocations later, like different tokens."
                  }
                />
                {showAmountError ? <AppText {...errorText()}>{amountError}</AppText> : null}
              </View>

              <View layout={{ marginBottom: 20 }}>
                <SwitchRow
                  title="Zakatable?"
                  description="Counts toward your assets, net worth and zakat. Turn off if it isn't yours."
                  value={isZakatable}
                  disabled={busy}
                  onValueChange={setIsZakatable}
                />
              </View>

              {/* Everything else, one tap away (mobile More details) */}
              <DetailsToggle
                open={showDetails}
                subtitle={isGold ? "Label, amount paid, note" : "Label, quantity, amount paid, note"}
                onToggle={() => setShowDetails((prev) => !prev)}
              />

              {showDetails ? (
                <View layout={{ marginTop: 16, gap: 16 }}>
                  <View>
                    <AppText {...fieldLabelText()}>Label</AppText>
                    <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                      <TextInput
                        key={`label-${seedKey}`}
                        defaultValue={label}
                        placeholder="e.g., Bitcoin, Emergency fund"
                        isUserInteractionEnabled={!busy}
                        layout={{ flex: 1 }}
                        onTextChanged={(change) => setLabel(change.text)}
                      />
                    </View>
                    <AppText {...hintText()}>
                      Names what you hold in this account. Leave empty to use the account name.
                    </AppText>
                  </View>

                  {/* Gold has its own Weight field above, so Quantity/Unit
                      would duplicate it. */}
                  {!isGold ? (
                    <View>
                      <View layout={{ flexDirection: "row", gap: 12 }}>
                        <View layout={{ flex: 1 }}>
                          <AppText {...fieldLabelText()}>Quantity</AppText>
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
                          <AppText {...fieldLabelText()}>Unit</AppText>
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
                      {showQuantityError ? <AppText {...errorText()}>{quantityError}</AppText> : null}
                    </View>
                  ) : null}

                  <View>
                    <AmountField
                      label="Amount paid"
                      value={costBasis}
                      onChangeText={setCostBasis}
                      placeholder="Total you paid"
                      editable={!busy}
                      hint={showCostError ? undefined : "Used to work out your profit %."}
                    />
                    {showCostError ? <AppText {...errorText()}>{costError}</AppText> : null}
                  </View>

                  <View>
                    <AppText {...fieldLabelText()}>Note</AppText>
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
                </View>
              ) : null}

              {isEditing ? (
                <View layout={{ marginTop: 16, marginBottom: 8 }}>
                  <View
                    layout={{ height: 1, marginBottom: 16 }}
                    style={{ background: palette.hairlineSoft }}
                  />
                  <SilverButton
                    label="Delete account"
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
        title="Delete this account?"
        description={`“${asset?.name ?? ""}” and its allocations will be removed. This cannot be undone.`}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        isLoading={deleting}
      />
    </>
  );
}

/** One category tile: tap-recognizer View (renderer press pattern). */
function CategoryTile({
  selected,
  icon,
  label,
  minHeight,
  paddingVertical,
  iconSize,
  labelMarginTop,
  onPress,
}: {
  selected: boolean;
  icon: string;
  label: string;
  minHeight: number;
  paddingVertical: number;
  iconSize: number;
  labelMarginTop: number;
  onPress: () => void;
}) {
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
    <View
      layout={{
        flex: 1,
        minHeight,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
        paddingVertical,
      }}
      style={{
        borderColor: selected ? palette.verdigrisLt : palette.verdigrisDeep,
        background: selected ? palette.verdigrisDeep : "transparent",
        cornerRadius: 16,
      }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon
        name={icon}
        size={iconSize}
        color={selected ? palette.verdigrisLt : palette.inkSoft}
      />
      <AppText
        fontWeight={selected ? "semibold" : "medium"}
        fontSize={12}
        lineHeight={16}
        color={selected ? palette.inkBright : palette.ink}
        layout={{ marginTop: labelMarginTop }}
      >
        {label}
      </AppText>
    </View>
  );
}

/** Mobile "More details" disclosure row (min-h 56, px-4 py-2, rounded-2xl). */
function DetailsToggle({
  open,
  subtitle,
  onToggle,
}: {
  open: boolean;
  subtitle: string;
  onToggle: () => void;
}) {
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
        minHeight: 56,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        borderWidth: 1,
        paddingHorizontal: 16,
        paddingVertical: 8,
      }}
      style={{ borderColor: palette.verdigrisDeep, cornerRadius: 16 }}
      gestureRecognizers={[tap]}
    >
      <View layout={{ flex: 1, paddingRight: 12 }}>
        <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink}>
          More details
        </AppText>
        <AppText fontSize={12} lineHeight={16} color={palette.inkSoft}>
          {subtitle}
        </AppText>
      </View>
      <SilverIcon
        name={open ? "chevron-up" : "chevron-down"}
        size={16}
        color={palette.inkSoft}
      />
    </View>
  );
}
