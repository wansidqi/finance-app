import { CATEGORY_LABEL } from "@/components/asset/add-asset";
import { EngravedBar } from "@/components/silver/engraved-bar";
import { Plate } from "@/components/silver/plate";
import { Seal } from "@/components/silver/seal";
import { PRESSED_OPACITY } from "@/constants/motion";
import { categoryColor, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetAllocation } from "@/interface/asset";
import { MALAYSIA_STATE_LABELS } from "@/interface/nisab-state";
import { ZakatTrackerDto } from "@/interface/zakat";
import { useGetZakatCategories } from "@/services/zakat";
import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

const TABULAR = { fontVariant: ["tabular-nums" as const] };

function sourceLabel(s: ZakatTrackerDto["nisab_source"]): string | null {
  switch (s.kind) {
    case "state":
      return MALAYSIA_STATE_LABELS[s.state];
    case "ai_fallback":
      return `${MALAYSIA_STATE_LABELS[s.state]} (estimated)`;
    case "ppz_fallback":
      return "PPZ-MAIWP (fallback)";
    default:
      return null;
  }
}

function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });
}

function daysUntil(iso: string): number {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

/** Why an allocation is left out of zakat, in the user's words. */
export function exclusionReason(a: AssetAllocation): string | null {
  if (!a.is_mine) return "Held for someone else, so it isn't counted";
  if (!a.is_zakatable) return "Marked not zakatable";
  return null;
}

/** One category: this account's part up front, then where the category stands against nisab and its haul. */
function CategoryBlock({
  category,
  here,
  dto,
  first,
}: {
  category: string;
  here: number;
  dto: ZakatTrackerDto | undefined;
  first: boolean;
}) {
  const { formatRM } = useFormatRM();
  const [barW, setBarW] = useState(0);
  const reached = dto?.nisab_reached === true;
  const unknown = !dto || dto.nisab_reached === null || dto.nisab === null;
  const share = dto && dto.value > 0 ? (here / dto.value) * dto.zakat_due : 0;
  const days = dto?.next_due_date ? daysUntil(dto.next_due_date) : null;
  const due = dto?.haul_status === "DUE" || dto?.haul_status === "OVERDUE";
  const ratio = dto && dto.nisab ? Math.min(dto.value / dto.nisab, 1) : 0;
  const status = unknown ? "Nisab unavailable" : reached ? "Above nisab" : "Below nisab";

  return (
    <View className="py-4" style={first ? { paddingTop: 0 } : { borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor(category), borderWidth: 1, borderColor: palette.hairline }} />
          <Text className="font-sans-semibold text-[15px] leading-5 text-ink">
            {CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL] ?? category}
          </Text>
        </View>
        {due && dto?.next_due_date ? (
          <Seal
            label={dto.haul_status === "OVERDUE" ? "Overdue" : `Due ${new Date(dto.next_due_date).toLocaleDateString("en-MY", { day: "numeric", month: "short" })}`}
            delay={300}
          />
        ) : (
          <Text className={`font-sans-semibold text-[13px] leading-[18px] ${reached ? "text-verdigris-lt" : "text-ink-soft"}`}>{status}</Text>
        )}
      </View>

      <Text className="mt-2 font-sans-semibold text-[22px] leading-7 text-ink-bright" style={TABULAR}>
        {formatRM(here, { decimals: true })}
      </Text>
      <Text className="font-sans text-[12px] leading-4 text-ink-soft">in this account</Text>

      {!unknown && dto && dto.nisab !== null && (
        <View className="mt-3">
          <View onLayout={(e) => setBarW(e.nativeEvent.layout.width)}>
            {barW > 0 && <EngravedBar width={Math.max(ratio * barW, 8)} height={8} tone={reached ? "ok" : "plain"} />}
          </View>
          <View className="mt-1.5 flex-row justify-between">
            <Text className="font-sans text-[12px] leading-4 text-ink-soft" style={TABULAR}>
              {formatRM(dto.value)} in all accounts
            </Text>
            <Text className="font-sans text-[12px] leading-4 text-ink-soft" style={TABULAR}>
              Nisab {formatRM(dto.nisab, { alwaysShow: true })}
            </Text>
          </View>
        </View>
      )}
      {unknown && (
        <Text className="mt-2 font-sans text-[13px] leading-[18px] text-ink-soft">
          {"Zakat can't be worked out until nisab is available."}
        </Text>
      )}

      {!unknown && dto && (
        <View className="mt-4 flex-row">
          <View className="flex-1 pr-3">
            <Text className="font-sans text-[12px] leading-4 text-ink-soft">Zakat on this account</Text>
            <Text className={`mt-0.5 font-sans-semibold text-[15px] leading-5 ${reached ? "text-ink" : "text-ink-soft"}`} style={TABULAR}>
              {reached ? formatRM(share, { decimals: true }) : "None due"}
            </Text>
            <Text className="font-sans text-[12px] leading-4 text-ink-faint">{reached ? "2.5% of its part" : "Under nisab"}</Text>
          </View>
          <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 2 }} />
          <View className="flex-1 pl-4">
            <Text className="font-sans text-[12px] leading-4 text-ink-soft">
              {days !== null && days <= 0 ? "Haul completed" : "Haul completes"}
            </Text>
            <Text className="mt-0.5 font-sans-semibold text-[15px] leading-5 text-ink" style={TABULAR}>
              {dto.next_due_date ? longDate(dto.next_due_date) : "Not started"}
            </Text>
            <Text className="font-sans text-[12px] leading-4 text-ink-faint" numberOfLines={1}>
              {dto.next_due_date
                ? [days !== null && days > 0 ? `in ${days} ${days === 1 ? "day" : "days"}` : null, dto.next_due_date_hijri].filter(Boolean).join(" · ")
                : "Starts when nisab is held"}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * Zakat for this account. Zakat is worked out per category across every
 * account, so each category here leads with this account's part, then shows
 * the category against nisab and its haul. Lines left out say why.
 */
export function AccountZakat({
  allocations,
  accountName,
  onOpenZakat,
}: {
  allocations: AssetAllocation[];
  accountName: string;
  onOpenZakat: () => void;
}) {
  const { data: categories = [] } = useGetZakatCategories();

  const counted = allocations.filter((a) => a.is_mine && a.is_zakatable);
  const left = allocations.filter((a) => exclusionReason(a) !== null);
  const byCategory = new Map<string, number>();
  for (const a of counted) byCategory.set(a.category, (byCategory.get(a.category) ?? 0) + a.amount);
  const rows = [...byCategory.entries()]
    .map(([category, here]) => ({ category, here, dto: categories.find((c) => c.category === category) }))
    .sort((a, b) => b.here - a.here);
  const source = rows.find((r) => r.dto)?.dto?.nisab_source;
  const src = source ? sourceLabel(source) : null;

  return (
    <View className="mb-9">
      <View className="mb-3 flex-row items-center justify-between">
        <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Zakat</Text>
        <TouchableOpacity
          onPress={onOpenZakat}
          activeOpacity={PRESSED_OPACITY}
          accessibilityRole="link"
          accessibilityHint="Opens the Zakat page"
          className="min-h-[44px] flex-row items-center gap-1"
        >
          <Text className="font-sans-semibold text-[14px] leading-5 text-verdigris-lt">All zakat</Text>
          <Ionicons name="chevron-forward" size={16} color={palette.verdigrisLt} />
        </TouchableOpacity>
      </View>

      <Plate>
        {rows.length === 0 ? (
          <Text className="font-sans text-[14px] leading-5 text-ink-soft">
            Nothing in {accountName} counts toward zakat yet.
          </Text>
        ) : (
          rows.map((r, i) => <CategoryBlock key={r.category} {...r} first={i === 0} />)
        )}

        {left.length > 0 && (
          <View className="pt-3" style={rows.length > 0 ? { borderTopWidth: 1, borderTopColor: palette.hairlineSoft } : undefined}>
            {left.map((a) => (
              <View key={a.id} className="mb-1.5 flex-row items-start gap-2">
                <Ionicons name="remove-circle-outline" size={15} color={palette.inkSoft} style={{ marginTop: 2 }} />
                <Text className="flex-1 font-sans text-[13px] leading-[18px] text-ink-soft">
                  <Text className="font-sans-semibold text-ink">{a.label?.trim() || accountName}</Text> is left out. {exclusionReason(a)}.
                </Text>
              </View>
            ))}
          </View>
        )}

        {src && <Text className="mt-2 font-sans text-[12px] leading-4 text-ink-faint">Nisab from {src}</Text>}
      </Plate>
    </View>
  );
}
