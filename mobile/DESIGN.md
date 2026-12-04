---
name: Zakat Tracker
description: Oxidised silver on blackened teal, where one engraved nisab ruler measures every category and a single gold hallmark marks what is due.
colors:
  ground: "#0a1c21"
  ground-hi: "#0e2429"
  plate: "#0f272d"
  plate-hi: "#143238"
  dock-hi: "#17373d"
  bar-plain-from: "#4a6a72"
  bar-plain-to: "#6b8d95"
  bar-ok-from: "#237a76"
  track-off: "#5b7a82"
  ink-bright: "#e4ebe9"
  ink: "#cfd8d6"
  ink-soft: "#9db1af"
  ink-faint: "#8fa3a1"
  verdigris: "#2e8f8a"
  verdigris-lt: "#6fc3bd"
  verdigris-deep: "#1c5a58"
  hallmark-gold: "#c9a45c"
  ember: "#e0897c"
  data-stock: "#5b7a82"
typography:
  verdict:
    fontFamily: "BodoniModa_400Regular"
    fontSize: "54px"
    fontWeight: 400
    lineHeight: "60px"
  figure:
    fontFamily: "BodoniModa_400Regular"
    fontSize: "28px"
    fontWeight: 400
    lineHeight: "31px"
  sheet-title:
    fontFamily: "Manrope_600SemiBold"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: "24px"
  title:
    fontFamily: "Manrope_600SemiBold"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: "20px"
  body:
    fontFamily: "Manrope_400Regular"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  field:
    fontFamily: "Manrope_400Regular"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "22px"
  label:
    fontFamily: "Manrope_500Medium"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: "20px"
  distance:
    fontFamily: "Manrope_600SemiBold"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: "18px"
  note:
    fontFamily: "Manrope_400Regular"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "16px"
  button:
    fontFamily: "Manrope_700Bold"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: "20px"
rounded:
  hallmark-outer: "6px"
  hallmark-inner: "4px"
  bar-ruler-end: "2px"
  plate: "14px"
  control: "12px"
  dock-well: "14px"
  dock: "22px"
  sheet: "20px"
  round: "9999px"
spacing:
  spine-x: "24px"
  content-inset: "40px"
  screen-right: "20px"
  plate-x: "16px"
  plate-y: "13px"
  row-y: "8px"
  header-min: "44px"
  touch: "44px"
  field-min: "48px"
  dock-clearance: "112px"
components:
  screen-frame:
    backgroundColor: "{colors.ground}"
    padding: "0 20px 0 40px"
  plate:
    backgroundColor: "{colors.plate}"
    rounded: "{rounded.plate}"
    padding: "13px 16px"
  button-primary:
    backgroundColor: "{colors.verdigris-lt}"
    textColor: "{colors.ground}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    height: "48px"
    padding: "0 20px"
  button-secondary:
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    height: "48px"
    padding: "0 20px"
  button-danger:
    textColor: "{colors.ember}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    height: "48px"
  button-text:
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    height: "48px"
  icon-button:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink}"
    rounded: "{rounded.round}"
    size: "34px"
  field:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.field}"
    rounded: "{rounded.control}"
    height: "48px"
    padding: "0 12px"
  field-focus:
    backgroundColor: "{colors.ground}"
  dock:
    backgroundColor: "{colors.plate}"
    rounded: "{rounded.dock}"
    height: "64px"
  dock-item-active:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.verdigris-lt}"
    rounded: "{rounded.dock-well}"
    size: "48px"
  hallmark-seal:
    textColor: "{colors.hallmark-gold}"
    rounded: "{rounded.hallmark-outer}"
    padding: "2px"
  sheet:
    backgroundColor: "{colors.plate}"
    rounded: "{rounded.sheet}"
---

# Design System: Zakat Tracker

## Overview

**Creative North Star: "The Engraved Ruler"**

Wealth is metal. A native, dark-only phone app (iOS and Android share one language; `userInterfaceStyle` is `dark` and the root navigation theme is always `DarkTheme` on a ground background) set on a blackened-teal ground, in the register of Kelantan and Terengganu oxidised silverwork: quiet, precious, machined. One vertical hairline ruler runs down the left edge of every screen. Everything that can be measured is measured outward from it: each asset category is an engraved bar, a dashed verdigris line marks nisab across all of them, and the signed distance from nisab sits at each bar's end. The gold hallmark appears only where zakat is due or overdue.

Depth is tonal. Plates are raised pieces of blackened metal: a vertical tonal gradient, a 1px inner top highlight, a 1px silver hairline, and a soft offset shadow that reads as weight, not glow. Composition is a verdict at the top, then spine-measured rows, then a few plates and a floating dock. It is a ledger set in silver, never a stack of identical cards or a row of stat tiles. Calm: no gamification, no alarm styling except a real overdue hallmark.

**Key Characteristics:**
- Spine at x=24, content inset 40: every screen shares one left axis.
- The verdict (the answer, in Bodoni Moda) sits at the top in the same position on every screen.
- Bars are engraved (stepped tick overlay, inner highlight), square at the ruler end, round at the free end.
- Gold is a hallmark, not a color: one meaning, one place.
- Sentence-case labels in Manrope; Bodoni Moda only for large figures.
- Motion is ledger motion: decelerating, one authored moment per screen, never bouncy.

## Colors

A blackened-teal field with silver ink, verdigris for state, and one gold hallmark. Neutrals are teal-tinted, never pure black or white.

### Primary
- **Verdigris** (`colors.verdigris`): reached or ok state fills, the active dock well ring, and the free end of an "ok" bar gradient.
- **Light Verdigris** (`colors.verdigris-lt`): every verdigris that carries text or a line on dark: the nisab line label, the dashed nisab line, "ok" distances, the primary button fill, focused field border, active dock icon. Verdigris text on dark is always this value (AA).
- **Deep Verdigris** (`colors.verdigris-deep`): selected-chip fill. The ruler end of an "ok" bar is `bar-ok-from`.

### Secondary
- **Hallmark Gold** (`colors.hallmark-gold`): the Seal only. Marks a category or total that is due or overdue.

### Tertiary
- **Ember** (`colors.ember`): destructive actions and error text only (lifted to #e0897c for contrast on plates).

### Neutral
- **Blackened Teal** (`colors.ground`): the screen ground and the recessed field fill. **Lifted Teal** (`colors.ground-hi`) is the top 380px gradient lift on every frame.
- **Plate** (`colors.plate`) and **Raised Plate** (`colors.plate-hi`): plates, sheets and the dock. Plate gradients run plate-hi at the top to plate at the bottom; the dock starts a touch lighter (`colors.dock-hi`).
- **Bright Silver** (`colors.ink-bright`): figures and sheet titles.
- **Silver Ink** (`colors.ink`): primary reading text, row labels, icons.
- **Quiet Silver** (`colors.ink-soft`): labels, statuses, secondary copy, inactive icons, the ruler strokes.
- **Faint Silver** (`colors.ink-faint`): footnotes only; still the lowest text tier.
- **Engraved bar ramps** (`colors.bar-plain-from` to `colors.bar-plain-to`, `colors.bar-ok-from` to `colors.verdigris`) and **Switch Off Track** (`colors.track-off`): control and data fills tuned to hold at least 3:1 against the ground and plates.
- **Stock Slate** (`colors.data-stock`): the stocks data category.
- Hairlines are silver at low alpha: `rgba(143,163,161,0.25)` (hairline), `rgba(143,163,161,0.14)` (soft), top highlight `rgba(207,216,214,0.16)`, modal scrim `rgba(4,12,15,0.72)`. These live in `constants/palette.ts` and are the only sanctioned alpha colors.

Asset categories read from the silver and verdigris ramp, never color alone: cash verdigris, gold-asset silver ink (`#cfd8d6`), crypto light verdigris, stock slate. The gold hallmark hue is never used for the Gold category.

### Named Rules
**The Hallmark Rule.** Gold (`#c9a45c`) means due or overdue and nothing else. No gold buttons, icons, borders, tints or decoration.
**The Mirror Rule.** Ink, ember, verdigris and stock tokens live in `global.css` `@theme` and are mirrored in `constants/palette.ts`; change both or neither. `track-off` and the bar ramps are palette-only (used in JS gradients and switch props).
**The Light Verdigris Rule.** On a dark surface, verdigris used for text or thin lines is `verdigris-lt`; `verdigris` is for fills and rings.

## Typography

**Display Font:** Bodoni Moda 400 (`BodoniModa_400Regular`, figures only).
**Body Font:** Manrope 400, 500, 600, 700 (`Manrope_400Regular`, `_500Medium`, `_600SemiBold`, `_700Bold`).

**Character:** A high-contrast Didone for the large numerals against a plain, even humanist sans. Money is the one thing set like an engraving. Each weight is its own loaded family name (React Native cannot synthesize weights); classes are `font-display`, `font-sans`, `font-sans-medium`, `font-sans-semibold`, `font-sans-bold`.

### Hierarchy
- **Verdict** (Bodoni 400, 54/60): the zakat-due figure on Home and the top figure on each screen. A small unit ("RM" by default, `unit={null}` for a bare count such as the Vault document total; 40% of size, Bodoni, `ink-soft`) precedes the numeral. Sizes under 40 render as plain text rather than the odometer. Digits roll in as an odometer.
- **Figure** (Bodoni 400, 28/31): secondary figures such as net worth, same VerdictFigure component at `size={28}`.
- **Sheet title** (Manrope 600, 17/24, `ink-bright`): modal and sheet headings.
- **Title** (Manrope 600, 15/20): wordmark row title (`ink-soft`), row labels and plate titles (`ink`).
- **Body** (Manrope 400, 14/20, `ink-soft`): verdict basis lines and explanatory copy.
- **Field** (Manrope 400, 15/22, `ink`): text inputs and long-form copy.
- **Label** (Manrope 500, 14/20, `ink-soft`): the label above a figure ("Zakat due now", "Net worth"). Sentence case.
- **Distance** (Manrope 600, 13/18, tabular): the signed distance at a bar's end.
- **Note** (Manrope 400, 12/16): status beside a row label (`ink-soft`), footnotes (`ink-faint`), hallmark text (600).
- **Button** (Manrope 700, 15/20).

### Named Rules
**The Figures-Only Bodoni Rule.** Bodoni Moda sets large figures only; the splash wordmark is Manrope 600 24. No heading, label, or button uses it.
**The Tabular Rule.** Every number that can change or be compared uses `fontVariant: ["tabular-nums"]`.
**The Sentence Case Rule.** Labels are sentence case at normal tracking; there are no tracked uppercase eyebrows or kickers. Text scales with the system (cap `maxFontSizeMultiplier={1.3}` on tight rows); only the figure is fixed (`allowFontScaling={false}`), with an `accessibilityLabel` carrying the amount.

## Layout

A single column on a phone with no breakpoints; one grid for every screen. The **spine** is drawn at x=24 and content starts at **x=40** (`CONTENT_INSET`); the right gutter is 20. The frame is: a wordmark row (min 44 high, title left at the content inset; pushed screens show a 44px back control at left 12 instead), header controls on the right as 34px round plate buttons, then the verdict in the `hero` slot (top padding 12), then scrolling content. Tab screens end with 112px bottom clearance for the floating dock (`DOCK_CLEARANCE`); pushed screens do not draw the dock.

Rhythm is a 4px-based set: rows 8px vertical padding with a 6px label-to-bar gap; plates 16px by 13px padding; 8px between a hero's label, seal and basis line; 20-24px between sections (`mt-5`, `mt-6`) and 12px between adjacent plates. Touch targets are 44px minimum (icon buttons 34px visible inside a 44px hit area); form fields and buttons 48px.

Sections are either spine-measured rows (a `MeasureList` on one shared scale, so the dashed nisab line crosses every bar at the same x) or plates. Never a stack of identical cards; never a stat strip.

### Named Rules
**The One Axis Rule.** Content starts at 40, the spine sits at 24; nothing hangs left of the inset except the spine and the pushed-screen back control.
**The Verdict First Rule.** Each screen opens with its answer or total at the top, in the same slot, before any list.
**The Plates Not Stacks Rule.** Group content into measured rows or a few plates of different weight; do not repeat one card N times as the screen's structure.

## Elevation & Depth

Tonal layering with a soft offset shadow, not glow. Raised pieces are lighter at the top and darker toward the bottom, catch a 1px highlight on their top edge, hold a 1px low-alpha silver hairline, and sit on a black offset shadow. Inset pieces (fields, the active dock well) are the ground color, darker than their plate, with a hairline or verdigris ring. There is no blur-as-decoration, no neon, no colored shadow. All shadows are black.

### Shadow Vocabulary
- **Plate** (`shadowColor #000, shadowOpacity 0.5, shadowRadius 14, shadowOffset {0, 8}, elevation 4`): plates and modal plates.
- **Dock** (`shadowColor #000, shadowOpacity 0.65, shadowRadius 18, shadowOffset {0, 12}, elevation 10`): the floating dock.
- **Highlight** (`1px top edge, rgba(207,216,214,0.16)`): on plates, bars and the dock.
- **Hairline** (`1px, rgba(143,163,161,0.14)` plates and dock; `0.25` bars and icon buttons).
- **Scrim** (`rgba(4,12,15,0.72)`): behind modals and sheets.

### Named Rules
**The No Nesting Rule.** Never nest plates. Content inside a plate sits directly on it; a recessed field uses `ground`, not another plate.
**The Tonal Depth Rule.** Depth comes from the plate gradient, highlight and hairline first; the shadow is weight underneath, never a halo.

## Shapes

Machined and soft-cornered. Plates 14px, controls (buttons, fields, chips) 12px, sheets 20px, the dock 22px with 14px inner wells, header buttons fully round (34px). The hallmark is a small double-ruled stamp (6px outer, 4px inner, 2px between). Bars are asymmetric: a 2px square end at the ruler and a fully rounded free end. Lines are 1px hairlines; the spine is a ruler with minor ticks every 12px (7px long) and major ticks every 60px (13px long). Tab bar icons are outline Ionicons, 22px (18px in header buttons).

## Components

### Plate
A raised plate of blackened metal. Radius 14, gradient `plate-hi` to `plate`, top highlight, soft hairline, plate shadow, 16/13 padding. Used for net worth, tax relief, the delete-confirm dialog. Tappable plates dim to 0.6 opacity on press and carry an `accessibilityRole`.

### Spine
The engraved ruler: a 1px `ink-soft` line (55% opacity) with ticks, drawn at x=24 from just under the wordmark row to above the dock. It draws in once from the top over 700ms, and is hidden from assistive tech.

### Engraved Bar and Measure Rows
Height 14. Gradient left to right: `bar-ok-from` to `verdigris` for reached ("ok"), `bar-plain-from` to `bar-plain-to` for not reached ("plain"); both ramps hold 3:1 on ground. Overlay: 1px `ground` verticals at 45% opacity with step `max(8, ceil(width/48))` (never more than about 48 lines), top highlight, 1px hairline. A `MeasureRow` is one grouped accessible element (label, status, amount, distance) holding a single-line truncating label (15 semibold), an optional `amount` on the label line, a status (12, `ink-soft`), the bar, and the signed distance (13 semibold, tabular) after the bar's end; when it cannot sit there it folds into the status text ("status · distance"). `ok` distance is `verdigris-lt`; plain is `ink-soft`. A `MeasureList` draws one dashed 1px `verdigris-lt` line (4/4 dash, 60% opacity) at the nisab x, fading in after the bars. A missing nisab removes the line and distances; it never becomes "not reached".

### Seal (hallmark)
A double-ruled gold stamp with sentence-case text ("Due 14 Dec", "Overdue") in Manrope 600 12. Stamps on once after the bars (240ms fade, 6% settle). Appears only when a category is due or overdue.

### Buttons (SilverButton)
Min height 48, radius 12, 1px border, 20px horizontal padding, Manrope 700 15. Press opacity 0.6, disabled 0.4, selection haptic on press.
- **Primary:** fill and border `verdigris-lt`, text `ground`. One per screen or sheet.
- **Secondary:** transparent, `ink-soft` border, `ink` text.
- **Danger:** transparent, `ember` border and text.
- **Text:** no border, underlined `ink`.

### Icon Button
34px round plate (`plate`, hairline border) inside a 44px hit area, 18px `ink` outline icon. The single header button; never hand-rolled.

### Inputs / Fields
Recessed: `ground` fill, 1px `ink-soft` border, radius 12, min height 48, 12px horizontal padding, Manrope 15/22 `ink`. Focus: border becomes `verdigris-lt`. Selected choice chips: `verdigris-deep` fill with `verdigris-lt` border; unselected `ink-soft` border.

### Dock (Navigation)
A floating plate inset 24px from each side and lifted above the safe area (bottom `max(inset, 12) + 8`). Height 64, radius 22, gradient `dock-hi` to `plate`, highlight, hairline, dock shadow. Five 48px items (Home, Assets, Transactions, Liabilities, Vault) as outline icons in `ink-soft`; the active one sits in an inset `ground` well (radius 14) with a 1px `verdigris` ring and a `verdigris-lt` icon. The Liabilities glyph is `card-outline`. The dock returns null on non-dock routes and carries `accessibilityRole="tablist"` over a standard tab bar (role `tab`, selected state, labels, selection haptic).

### Sheets and Dialogs
Bottom sheets: `plate` gradient, radius 20, 8px side margin, hairline border, over the scrim, `max-h 90%`. They sit flush at the bottom with `paddingBottom: insets.bottom + 16` and no tab-bar offset. Dialogs: a padded-false Plate (radius 14, 24 padding) centered over the scrim, entering with a short fade-down. Title Manrope 600 17 `ink-bright`, body 14 `ink-soft`.

### Screen Roles
- **Home:** verdict, then the measured nisab list, the tax-relief bar, the Hijri due date and the nisab source line; nisab <= 0 reads as unavailable.
- **Zakat tracker:** per-category haul progress (days since `haul_start_date` of 354) instead of repeating Home's nisab list.
- **Backup:** one Plate (Google Drive); other settings are headed rows.
- **Vault:** the verdict is a document count (`VerdictFigure unit={null}`).
- **Reminders:** header action is `IconButton icon="add"`.
- App icons carry no gold; gold appears only in the Seal.

## Do's and Don'ts

### Do:
- **Do** open every screen with a verdict or total at the content inset, then spine-measured rows or plates.
- **Do** put numbers on one shared scale when comparing them, and show the signed distance from the threshold, not just the bar.
- **Do** use `palette` / `global.css` tokens; use `verdigris-lt` for any verdigris text on dark.
- **Do** show unknown as unknown ("Nisab unavailable", "RM—"); a missing nisab never reads as "not reached".
- **Do** gate every animation on `useReducedMotion()` and keep it to `duration` tokens (140, 240, 400, 700ms) with `easeOut` (cubic-bezier(0.16, 1, 0.3, 1)).
- **Do** give icon-only controls an `accessibilityLabel` and a 44px hit area; fire `haptic.select()` on toggles and `haptic.success()` on completed actions.
- **Do** keep amounts hide-able: figures go through `useFormatRM`.

### Don't:
- **Don't** use gold for anything but the due/overdue Seal.
- **Don't** nest plates, stack identical cards as a screen's structure, or build a row of stat tiles.
- **Don't** add glow, neon, colored shadows or blur as decoration; shadows are black and offset.
- **Don't** set Bodoni Moda on labels, headings, buttons or body copy.
- **Don't** use tracked uppercase eyebrows or kickers; labels are sentence case.
- **Don't** convey a category or state by color alone: pair it with a label, status text or distance.
- **Don't** use emoji, religious symbols or calligraphy as ornament.
- **Don't** hand-roll header buttons, plates, bars or the dock; use the `components/silver` primitives.
- **Don't** add bounce or spring overshoot; arrivals decelerate, exits are faster than entrances.
