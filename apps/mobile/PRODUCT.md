# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

One custom design language on iOS and Android (confirmed). Platform conventions apply only to system affordances: back gesture, safe areas and edge-to-edge, keyboard, share sheet, permission prompts, notifications.

## Users

Muslim Malaysians (confirmed: zakat-led). They open the app to know whether zakat is due on their wealth, when, and how much. They also keep a personal ledger around it: net worth, debt, LHDN tax-relief claims and receipts, identity and insurance documents, and recurring bills.

## Product Purpose

A local-first personal finance and zakat app. Everything lives in an on-device SQLite database; the app works fully offline. Success is a user who trusts the zakat figure, knows the date it falls due, and never loses a receipt, document or due date.

## Positioning

Per-state nisab for Malaysia (GPS-detected, live from state zakat authorities, with a visible source and a stated fallback) combined with a per-category haul tracked on the Hijri calendar, inside a private on-device ledger. A generic finance tracker cannot truthfully copy that.

## Operating Context

Used on phones, mostly in short sessions: checking where wealth stands against nisab, recording a transaction with a receipt photo, filing tax-relief evidence around assessment time, answering a due-date reminder. Malaysian context: Ringgit (RM), Hijri and Gregorian dates, LHDN relief categories, state zakat authorities.

## Capabilities and Constraints

- Features (all current): transactions with receipt photo or PDF and LHDN relief tagging; assets by category (cash, gold, crypto, stock) and by platform; liabilities with payment commitments; per-category zakat with nisab and haul status; tax-relief caps with optional live LHDN sync shown as reviewable diffs; document vault with expiry and folders; recurring payment reminders; optional Google Drive backup with AES-256 client-side encryption and recovery key; hide-amounts privacy toggle.
- Nisab is never synthesized. When no figure can be resolved the UI says it is unavailable; it must not imply "not reached".
- No accounts or backend. Network only for nisab lookup, optional LHDN sync, and user-initiated Drive backup.
- Stack: Expo / React Native, Expo Router, uniwind (Tailwind v4 classNames), reanimated 4, TanStack Query. New native dependencies require a new development build.
- Not confirmed (question left unanswered): whether the name "Zakat Tracker", the splash artwork, or the five-tab structure must stay. Treat them as open; do not remove features or data either way.

## Brand Commitments

User-stated, binding for the visual direction (2 Dec 2026): the interface must feel elegant and premium in a refined, quiet register (not ornate, not cinematic). Dark theme is welcome but not required; a golden and teal pairing was named as liked, not mandated. The user said the earlier redesigns still felt like "the old one" in UI and layout, so screen compositions must visibly differ from the earlier structure, not only the colours and fonts. They rated the previous result as too simple: flat with no depth, plain typography, thin data presentation, little motion or feel.

Current name "Zakat Tracker". No logo mark beyond the splash artwork in `assets/images/` (`zakat.png`, `zakat-splash.jpeg`); no other binding brand assets known.

## Evidence on Hand

Real code, copy and data model in the repository (`README.md`, `local/SCRAPING.md`). No testimonials, user numbers or store listing material present; none to be invented.

## Product Principles

1. Zakat leads. The answer to "is zakat due, how much, when" is the first thing and always findable.
2. Never overstate certainty. Unknown nisab, unverified sources and pending hauls are shown as what they are.
3. Private by default. Money figures can be hidden; data stays on the device unless the user exports it.
4. Calm for something with religious and financial weight: no gamification, no pressure, no alarm styling except real overdue states.
5. Faster than the shoebox: recording an expense, attaching a receipt, or answering a reminder takes seconds.

## Accessibility & Inclusion

No product-specific standard established. Defaults apply: contrast, touch targets, Dynamic Type / font scaling, Reduce Motion. Bilingual Malay/English use is plausible but not confirmed, so leave room for text expansion.
