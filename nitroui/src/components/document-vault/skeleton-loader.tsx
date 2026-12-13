import type { ReactNode } from "react";
import { View, type ViewProps } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { SkeletonLine } from "../silver/skeleton";

// Port of mobile/components/document-vault/skeleton-loader.tsx, mirroring
// the loaded layout it stands for:
//   hero card (label, 54pt count, verdict line)          -> VaultHeroSkeleton
//   [real search field sits here]
//   "Your documents" heading + "Collapse all" link        -> VaultSkeletonLoader
//   folder plate (52px header + document rows), mb-3
//   "Unfiled" plate (52px header + document rows)
// Each document row is py-3.5 with a top hairline: name (20), mt-1, type/size
// line (20), mt-1, 44px action row. Port notes: the renderer's single
// borderWidth has no per-edge widths, so top hairlines are 1px divider
// Views (the BackupScreen pattern); FlatPlate's overlay border and the
// hero's plain (ungraduated) plate keep mobile's exact boxes.

export function VaultHeroSkeleton() {
  return (
    <View
      layout={{ paddingHorizontal: 21, paddingVertical: 21, borderWidth: 1 }}
      style={{ background: palette.plate, borderColor: palette.hairline, cornerRadius: 28 }}
    >
      <SkeletonLine width={90} lineHeight={20} barHeight={14} />
      <SkeletonLine width={64} lineHeight={60} barHeight={44} radius={10} layout={{ marginTop: 4 }} />
      <SkeletonLine width="60%" lineHeight={20} barHeight={13} layout={{ marginTop: 12 }} />
    </View>
  );
}

function DocumentRowSkeleton({ nameWidth, metaWidth }: { nameWidth: number | `${number}%`; metaWidth: number }) {
  return (
    <View>
      <View layout={{ height: 1, width: "100%" }} style={{ background: palette.hairlineSoft }} />
      <View layout={{ paddingHorizontal: 18, paddingVertical: 14 }}>
        <SkeletonLine width={nameWidth} lineHeight={20} barHeight={14} />
        <SkeletonLine width={metaWidth} lineHeight={20} barHeight={13} layout={{ marginTop: 4 }} />
        <View layout={{ marginTop: 4, flexDirection: "row", alignItems: "center", gap: 20, minHeight: 44 }}>
          <SkeletonLine width={48} lineHeight={20} barHeight={13} />
          <SkeletonLine width={64} lineHeight={20} barHeight={13} />
          <SkeletonLine width={28} lineHeight={20} barHeight={13} />
          <View layout={{ flex: 1 }} />
          <SkeletonLine width={40} lineHeight={20} barHeight={13} />
        </View>
      </View>
    </View>
  );
}

// Plate with padded={false}: no padding, hairline drawn as an overlay (no layout space).
function FlatPlate({ children, layout }: { children: ReactNode; layout?: ViewProps["layout"] }) {
  return (
    <View layout={{ overflow: "hidden", ...layout }} style={{ background: palette.plate, cornerRadius: 20 }}>
      {children}
      <View
        isUserInteractionEnabled={false}
        layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1 }}
        style={{ borderColor: palette.hairlineSoft, cornerRadius: 20 }}
      />
    </View>
  );
}

function GroupHeaderSkeleton({ titleWidth, countWidth, chevron }: { titleWidth: number; countWidth: number; chevron: boolean }) {
  return (
    <View layout={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 18 }}>
      <SkeletonLine width={titleWidth} lineHeight={24} barHeight={16} />
      {chevron ? (
        <>
          <View layout={{ flex: 1 }}>
            <SkeletonLine width={countWidth} lineHeight={16} barHeight={10} />
          </View>
          <View layout={{ width: 16, height: 16 }} style={{ background: palette.plateHi, cornerRadius: 8 }} />
        </>
      ) : null}
    </View>
  );
}

export function VaultSkeletonLoader() {
  return (
    <View layout={{ marginTop: 24 }}>
      <View layout={{ marginBottom: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
        <SkeletonLine width={132} lineHeight={24} barHeight={16} />
        <SkeletonLine width={84} lineHeight={20} barHeight={13} />
      </View>

      <FlatPlate layout={{ marginBottom: 12 }}>
        <GroupHeaderSkeleton titleWidth={96} countWidth={72} chevron />
        <DocumentRowSkeleton nameWidth={180} metaWidth={110} />
        <DocumentRowSkeleton nameWidth={140} metaWidth={130} />
      </FlatPlate>

      <FlatPlate>
        <GroupHeaderSkeleton titleWidth={64} countWidth={0} chevron={false} />
        <DocumentRowSkeleton nameWidth={160} metaWidth={100} />
      </FlatPlate>
    </View>
  );
}
