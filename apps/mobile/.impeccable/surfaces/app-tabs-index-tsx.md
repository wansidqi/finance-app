---
version: 1
slug: "app-tabs-index-tsx"
primary_target: "app/(tabs)/index.tsx"
related_targets: []
---

# Surface: Zakat Tracker, whole app (replacement visual world, round 2)

Scope and mode: Operate, native phone app (iOS + Android, one design language). Replaces "Wau Bulan Cut-Paper", which the user judged too simple and still feeling like the old UI and layout. Home leads; every screen inherits the same world AND the same new composition grammar (see FIRST VIEWPORT and the Layout grammar below).

Audience, job, task: Muslim Malaysian checking whether zakat is due, how much and when; recording money, receipts, tax relief, documents, reminders. User-stated binding constraints (PRODUCT.md): elegant, premium, refined and quiet; dark welcome but optional; gold and teal liked; compositions visibly new. Constraints: nisab never synthesized, unknown shown as unavailable; no religious symbols or calligraphy as ornament; no emoji.

Chosen direction: Oxidised Silver Filigree (Kelantan and Terengganu silverwork). Memorable moment: the engraved nisab ruler, and the gold hallmark seal stamping onto the category that has become due.

## Direction contract

THESIS: Wealth is metal. One engraved vertical nisab ruler is the spine of the page; every category is an engraved bar measured outward from it, and the gold hallmark appears only where zakat is due. Refuses the card stack, the stat strip and the colour-block dashboard.

OWN-WORLD: Dark. Blackened teal ground #0a1c21; tonal plates #0f272d and #143238 for depth; silver ink #cfd8d6 and quiet silver #8fa3a1; verdigris #2e8f8a for state and #6fc3bd for verdigris text; gold #c9a45c reserved for the due hallmark and nothing else; a muted red #d4776a only for destructive and error. Depth is tonal: plates carry a subtle vertical tonal gradient (p2 to p1), a 1px inner top highlight, a 1px silver hairline border at low alpha and a soft offset shadow; no glow, no blur-as-decoration, no neon. Bars are engraved: stepped tick overlay and inner highlight. Type: Bodoni Moda 400 for the large figures only (verdict 54, net worth 28); Manrope 400/500/600/700 for everything else, tabular figures. Sentence-case labels, no tracked uppercase eyebrows.

STORY: The user sees what zakat is due and when, reads each category against the nisab ruler with its signed distance, sees the gold hallmark on the due category, opens the tracker to pay, and moves through the five destinations from a floating dock.

FIRST VIEWPORT: Blackened-teal screen. Small wordmark row (left offset to the spine) with eye and bell as 34px round plate buttons. Left spine: a hairline ruler with graduated ticks from y=92 to above the dock. Verdict at the spine's offset: "Zakat due now" label, "RM 797.50" in Bodoni 54 with a small RM, then a gold hallmark seal "Due 14 Dec" and a line "Gold, haul complete, 3 Jumada II 1448 / 2.5% of RM 31,900.00". A verdigris nisab line with "Nisab RM 24,310.00 Selangor, live from state authority". Four engraved bars measured from the ruler with a dashed verdigris nisab line crossing them and the signed distance at each bar's end. Two plates: net worth (Bodoni 28, assets and debt) and tax relief (progress). Floating inset dock at the bottom, five icons, active one in an inset verdigris-ringed well.

Layout grammar for every screen: left spine at x=24 with content offset 40; a verdict or total at the top in the same position and role as Home; sections as plates or spine-measured rows (never a stack of identical cards); the floating dock persists on tab screens; pushed screens show a back control in the wordmark row.

FORM: Assigned direction, position 4 of 7 on my grounded list. seed:9f149b5e09c831cc. Raises: total commitment to a matte dark ground with vast unprinted space and hairline ink (from Catalog Sleeve, competitive); a newly due category moves to the top in place and stays marked until opened (from Boarding Pass, declined).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved
Native dependencies added for this build (expo-linear-gradient, react-native-svg) need a new development build. Icon and splash must be redrawn for the new palette. No emulator: the finish review is source-only.
