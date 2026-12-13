import { Text, View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { fontSansRegular, fontSansSemiBold } from "../../theme/fonts";
import { Plate } from "./plate";
import { SilverButton } from "./silver-button";
import { SkeletonLine, SkeletonPlate } from "./skeleton";

/**
 * Shared loading / empty / error states for screens.
 *
 * Mobile has no shared component for these: every screen hand-rolls its own
 * skeleton-loader (SkeletonPlate + SkeletonLine rows), empty plates (inkSoft
 * text plus a secondary SilverButton under a 12px gap) and inline ember
 * error text (the Backup failed-ops pattern). These three compose those
 * precedents so screens stop re-deriving them:
 * - LoadingRows: SkeletonPlate of title/subtitle + amount rows, 14px row
 *   padding (first row bottom-only, last top-only, middle rows both, as in
 *   the Goals loader) separated by a 1px hairlineSoft divider.
 * - EmptyState: a Plate with centred title/body in inkSoft and an optional
 *   secondary action under a 12px gap (the mobile empty-plate gap).
 * - ErrorState: a Plate with the message in ember 14/20 (the Backup
 *   last-attempt-failed text) and a secondary "Try again" button under a
 *   14px gap (the failed-ops list's mt-3.5); the button itself is the
 *   standard minHeight-48 SilverButton.
 *
 * ErrorState is a deliberate functional addition: mobile screens such as
 * Transactions have no screen-level error state at all (failures surface via
 * the ErrorModal or not at all). It is styled entirely in mobile language —
 * ember message on a plate, secondary retry — so a screen can adopt it
 * without a new visual vocabulary.
 *
 * Port note: mobile separates skeleton rows with SKELETON_RULE
 * (borderBottom); the renderer has no per-edge border widths, so rows are
 * divided by a 1px hairlineSoft View instead (the Dropdown divider pattern).
 */

const TITLE_WIDTHS = [150, 132, 168, 120];
const SUBTITLE_WIDTHS = [96, 120, 84, 104];
const AMOUNT_WIDTHS = [84, 72, 92, 64];

function LoadingRow({ index, count }: { index: number; count: number }) {
  const last = index === count - 1;
  // Matches the mobile loaders: first row pads below only, last pads above
  // only, middle rows pad both ways; the plate supplies the outer padding.
  const padding =
    count === 1 ? undefined : index === 0 ? { paddingBottom: 14 } : last ? { paddingTop: 14 } : { paddingVertical: 14 };
  return (
    <>
      <View layout={padding}>
        <View layout={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View layout={{ flex: 1 }}>
            <SkeletonLine width={TITLE_WIDTHS[index % TITLE_WIDTHS.length]} lineHeight={20} barHeight={14} />
            <SkeletonLine width={SUBTITLE_WIDTHS[index % SUBTITLE_WIDTHS.length]} lineHeight={16} barHeight={10} layout={{ marginTop: 2 }} />
          </View>
          <SkeletonLine width={AMOUNT_WIDTHS[index % AMOUNT_WIDTHS.length]} lineHeight={20} barHeight={13} />
        </View>
      </View>
      {!last ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
    </>
  );
}

/** Skeleton list rows in a plate, standing in for a screen's list while it loads. */
export function LoadingRows({ count = 3 }: { count?: number }) {
  const rows = Math.max(0, Math.floor(count));
  return (
    <SkeletonPlate>
      {Array.from({ length: rows }, (_, i) => (
        <LoadingRow key={i} index={i} count={rows} />
      ))}
    </SkeletonPlate>
  );
}

/** Centred inkSoft title/body on a plate, with an optional secondary action. */
export function EmptyState({
  title,
  body,
  actionLabel,
  onAction,
}: {
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Plate>
      <View layout={{ alignItems: "center" }}>
        <Text font={fontSansSemiBold} fontSize={15} lineHeight={22} color={palette.inkSoft} textAlign="center">
          {title}
        </Text>
        {body ? (
          <Text font={fontSansRegular} fontSize={14} lineHeight={20} color={palette.inkSoft} textAlign="center" layout={{ marginTop: 4 }}>
            {body}
          </Text>
        ) : null}
        {actionLabel && onAction ? (
          <View layout={{ marginTop: 12, width: "100%" }}>
            <SilverButton label={actionLabel} variant="secondary" full onPress={onAction} />
          </View>
        ) : null}
      </View>
    </Plate>
  );
}

/**
 * Ember message on a plate with a secondary "Try again" retry button.
 * Deliberate functional addition (see header): mobile has no screen-level
 * error state to mirror.
 */
export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Plate>
      <Text font={fontSansRegular} fontSize={14} lineHeight={20} color={palette.ember}>
        {message}
      </Text>
      <View layout={{ marginTop: 14 }}>
        <SilverButton label="Try again" variant="secondary" onPress={onRetry} />
      </View>
    </Plate>
  );
}
