import { View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { SkeletonLine, SkeletonPlate } from "../silver/skeleton";

// Port of mobile/components/liability/detail-skeleton-loader.tsx (debt
// layout), mirroring the loaded screen:
//   hero card (label, 54pt figure, summary line)
//   pt-6, then one plate:
//     category + pencil/trash buttons (44px row), name (mb-4 mt-1)
//     repayment bar row (rule, pb-2 pt-4, MeasureRow), monthly payment |
//     commitment columns (rule, py-4)
//     "Make payment" block (rule, pt-4): title, Pay from dropdown,
//     amount input + Pay Now button
// Omitted (data-conditional): payment reminder row, settled message,
// edit-mode fields, and the commitment-only hero/layout (no repayment bar
// or months-left column).
// Port notes: SkeletonPlate supplies the plate box; hairline rules are 1px
// divider Views (the renderer has no per-edge border widths).

function Rule() {
  return <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />;
}

export function LiabilityDetailSkeletonLoader() {
  return (
    <View>
      {/* HeroCard stand-in: radius 28, padding 21, border 1 (VaultHeroSkeleton pattern) */}
      <View
        layout={{ paddingHorizontal: 21, paddingVertical: 21, borderWidth: 1 }}
        style={{ background: palette.plate, borderColor: palette.hairline, cornerRadius: 28 }}
      >
        <SkeletonLine width={110} lineHeight={20} barHeight={14} />
        <SkeletonLine width={200} lineHeight={60} barHeight={44} radius={10} layout={{ marginTop: 4 }} />
        <SkeletonLine width="70%" lineHeight={20} barHeight={13} layout={{ marginTop: 12 }} />
      </View>

      <View layout={{ paddingTop: 24 }}>
        <SkeletonPlate>
          {/* Category + edit/delete buttons (h-11 each, ml-1) */}
          <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <SkeletonLine width={56} lineHeight={20} barHeight={14} />
            <View layout={{ flexDirection: "row" }}>
              {[0, 1].map((i) => (
                <View key={i} layout={{ marginLeft: 4, width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                  <View layout={{ width: 20, height: 20 }} style={{ background: palette.plateHi, cornerRadius: 10 }} />
                </View>
              ))}
            </View>
          </View>

          {/* Name */}
          <View layout={{ marginBottom: 16, marginTop: 4 }}>
            <SkeletonLine width={160} lineHeight={20} barHeight={14} />
          </View>

          {/* Repayment bar: MeasureRow inside pb-2 pt-4 */}
          <Rule />
          <View layout={{ paddingBottom: 8, paddingTop: 16 }}>
            <View layout={{ paddingVertical: 8 }}>
              <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <SkeletonLine width={130} lineHeight={20} barHeight={14} />
                <SkeletonLine width={84} lineHeight={20} barHeight={13} />
              </View>
              <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 2, marginBottom: 8 }}>
                <SkeletonLine width={100} lineHeight={16} barHeight={10} />
                <SkeletonLine width={60} lineHeight={16} barHeight={10} />
              </View>
              <View layout={{ height: 10 }} style={{ background: palette.plateHi, cornerRadius: 5 }} />
            </View>
          </View>

          {/* Monthly payment | payment commitment */}
          <Rule />
          <View layout={{ flexDirection: "row", paddingBottom: 16, paddingTop: 16 }}>
            <View layout={{ flex: 1 }}>
              <SkeletonLine width={110} lineHeight={20} barHeight={13} layout={{ marginBottom: 4 }} />
              <SkeletonLine width={90} lineHeight={20} barHeight={14} />
            </View>
            <View layout={{ width: 1, marginVertical: 2 }} style={{ background: palette.hairlineSoft }} />
            <View layout={{ flex: 1, paddingLeft: 16 }}>
              <SkeletonLine width={110} lineHeight={20} barHeight={13} layout={{ marginBottom: 4 }} />
              <SkeletonLine width={90} lineHeight={20} barHeight={14} />
              <SkeletonLine width={40} lineHeight={16} barHeight={10} layout={{ marginTop: 2 }} />
            </View>
          </View>

          {/* Make payment */}
          <Rule />
          <View layout={{ paddingTop: 16 }}>
            <SkeletonLine width={110} lineHeight={20} barHeight={14} layout={{ marginBottom: 12 }} />
            <View layout={{ gap: 8 }}>
              <View layout={{ height: 48 }} style={{ background: palette.plateHi, cornerRadius: 12 }} />
              <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View layout={{ flex: 1, height: 48 }} style={{ background: palette.plateHi, cornerRadius: 12 }} />
                <View layout={{ width: 96, height: 48 }} style={{ background: palette.plateHi, cornerRadius: 16 }} />
              </View>
            </View>
          </View>
        </SkeletonPlate>
      </View>
    </View>
  );
}
