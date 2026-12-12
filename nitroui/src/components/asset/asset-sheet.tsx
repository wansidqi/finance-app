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
// Pragmatic scope vs mobile: name/platform/category/balance/note only.
// Skipped from the mobile create form: label (first-allocation label), gold
// weight + live-gold-price switch, quantity/unit, cost basis ("amount paid"),
// and the zakatable/is-mine switch (new allocations default to zakatable +
// is_mine in the service). On edit, updateAsset only carries account fields
// (name/platform/note), so a changed balance/category is applied to the
// account's single allocation when there is exactly one (or added as the
// first allocation when there is none); multi-allocation accounts keep their
// balances editable per-allocation elsewhere.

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
    setAttempted(false);
    setConfirmingDelete(false);
    setSeedKey((k) => k + 1);
  }, [visible, asset]);

  const nameError = name.trim() ? null : "Account name is required";
  const amountNum = amount.trim() === "" ? null : Number(amount);
  const amountError =
    amountNum != null && amountNum !== 0 && !Number.isFinite(amountNum)
      ? "Enter a valid amount"
      : null;

  const handleSave = async () => {
    setAttempted(true);
    if (nameError || amountError) return;
    setBusy(true);
    try {
      if (asset) {
        await updateAsset(asset.id, {
          name: name.trim(),
          platform: platform.trim() || null,
          note: note.trim() || null,
        });
        // Balance/category live on allocations: sync the single-allocation
        // case, seed the first allocation when the account has none.
        const allocations = await getAllocations(asset.id);
        if (allocations.length === 0) {
          if (amountNum != null && amountNum !== 0) {
            await addAllocation({ asset_id: asset.id, category, amount: amountNum });
          }
        } else if (allocations.length === 1) {
          const a = allocations[0];
          const amountChanged =
            amountNum != null && amountNum !== 0 && Math.abs(amountNum - a.amount) > 0.005;
          if (!a.use_live_gold_price && (amountChanged || a.category !== category)) {
            await updateAllocation(a.id, {
              category,
              ...(amountChanged ? { amount: amountNum! } : {}),
            });
          }
        }
      } else {
        await createAsset({
          name: name.trim(),
          platform: platform.trim() || null,
          note: note.trim() || null,
          category,
          amount: amountNum != null && amountNum !== 0 ? amountNum : undefined,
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
                ) : (
                  <Text {...hintText()}>
                    {isEditing
                      ? "Updates this account's balance when it has a single holding line."
                      : "Leave empty to add allocations later, like different tokens."}
                  </Text>
                )}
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
