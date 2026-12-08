import { Plate } from "@/components/silver/plate";
import { PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { useGetLiabilities } from "@/services/liability";
import { useAccountCaptureRules } from "@/services/transaction-capture";
import { Ionicons } from "@expo/vector-icons";
import { Text, TouchableOpacity, View } from "react-native";

/**
 * What else points at this account: commitments and debts paid from it, and
 * apps whose payment alerts are recorded in it. Renders nothing when neither exists.
 */
export function AccountLinks({ assetId, onOpenCommitments }: { assetId: number; onOpenCommitments: () => void }) {
  const { formatRM } = useFormatRM();
  const { data: liabilities = [] } = useGetLiabilities();
  const { data: rules = [] } = useAccountCaptureRules(assetId);
  const paid = liabilities.filter((l) => l.pay_from_asset_id === assetId && l.status !== "INACTIVE");
  if (paid.length === 0 && rules.length === 0) return null;

  return (
    <View className="mb-9">
      <Text className="mb-3 font-sans-semibold text-[17px] leading-6 text-ink-bright">Linked</Text>
      <Plate>
        {paid.length > 0 && (
          <View>
            <Text className="font-sans-semibold text-[13px] leading-[18px] text-ink-soft">Paid from this account</Text>
            {paid.map((l) => (
              <TouchableOpacity
                key={l.id}
                onPress={onOpenCommitments}
                activeOpacity={PRESSED_OPACITY}
                accessibilityRole="link"
                accessibilityLabel={`${l.name}, ${formatRM(l.monthly_payment, { decimals: true })} a month. Open commitments`}
                className="min-h-[44px] flex-row items-center gap-3 py-1.5"
              >
                <Text className="flex-1 font-sans-semibold text-[14px] leading-5 text-ink" numberOfLines={1}>
                  {l.name}
                </Text>
                <Text className="font-sans text-[14px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatRM(l.monthly_payment, { decimals: true })} / month
                </Text>
                <Ionicons name="chevron-forward" size={16} color={palette.inkSoft} />
              </TouchableOpacity>
            ))}
          </View>
        )}
        {rules.length > 0 && (
          <View className={paid.length > 0 ? "mt-2 pt-3" : ""} style={paid.length > 0 ? { borderTopWidth: 1, borderTopColor: palette.hairlineSoft } : undefined}>
            <Text className="font-sans-semibold text-[13px] leading-[18px] text-ink-soft">Payment alerts recorded here</Text>
            {rules.map((r) => (
              <Text key={`${r.source_app}|${r.account_hint}`} className="mt-1 font-sans text-[14px] leading-5 text-ink" numberOfLines={1}>
                {r.source_app}
                {r.account_hint ? <Text className="text-ink-soft">  ·  {r.account_hint}</Text> : null}
              </Text>
            ))}
          </View>
        )}
      </Plate>
    </View>
  );
}
