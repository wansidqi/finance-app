# NitroUI Port Verification Checklist

Human-verified port progress: an item is ticked **only after a person has
checked it on-device against the mobile (Expo) app** — not by code review.
Unticked items are ported in code but not yet human-verified.

Code port: **complete** — every mobile screen/sheet/component below exists in
`nitroui/src/` and typechecks clean (see `MIGRATION_PLAN.md`). Remaining work
is this verification pass. A top-level screen tick means the screen was
walked on-device; sub-items tick only when that specific flow was checked.
Last updated: 2026-12-15.

Legend: `- [x]` verified by human · `- [ ]` not yet verified

## Screens

- [x] **Home** (`src/screens/HomeScreen.tsx`)
  - [x] Reorder accounts sheet (close without changes keeps position; save resets to first card)
  - [x] Hero carousel (pages, dots, swipe/scrub)
  - [x] Card stack (hold-drag across many cards, fling settle)
  - [x] Pull-to-refresh
  - [x] Account activity plate (front card's transactions, open/edit transaction)
  - [ ] Due repeats (record / skip this / skip all)
  - [x] Add asset (`AssetSheet` create)
  - [x] Edit account (`AssetSheet` edit, incl. delete account)
  - [x] Edit amount / Set total flow
  - [x] Move money between allocations
  - [x] Allocation sheet (add / edit allocation)
  - [x] Add/edit transaction from Home (`TransactionSheet`)
  - [x] Hide amounts (eye toggle)
  - [x] Empty state (no accounts), loading skeleton, error/retry
- [x] **Asset detail — "edit card"** (`src/screens/AssetDetailScreen.tsx`, tapped from a Home card)
  - [x] Account with **more than 1 allocation**
  - [x] Account with **1 or fewer allocations**
  - [x] Set total
  - [x] Move money
  - [x] Add transaction (cash-line prefilled)
  - [x] Trend chart (30d / 6m / all)
  - [x] Linked commitments + capture rules section
  - [x] Not-found (bad id) and error states
- [x] **Goals — "My savings"** (`src/screens/GoalsScreen.tsx`)
  - [x] Goal sheet (create / edit, icon picker, target date, folder + chips)
  - [x] Goal sources (picker, picked-source amounts, fixed/what's-left)
  - [x] Sheet manage section (priority move, mark complete/reopen, delete)
  - [x] Folder collapse/expand + collapse-all/expand-all
  - [x] Completed goals section
  - [x] Pull-to-refresh (custom wrapper, ScrollView — no native PTR)
  - [x] Empty state, loading skeleton, error/retry
- [x] **Transactions / Activity** (`src/screens/TransactionsScreen.tsx`)
  - [x] Ledger list (grouping, pull-to-refresh, show-more paging)
  - [x] Transaction sheet (create/edit/delete, amount keypad, type/category)
  - [x] Liability link/unlink picker
  - [x] Repeat this transaction / repeat section (record, skip, stop, edit)
  - [x] Unacknowledged/captured transactions (acknowledge, delete)
  - [x] Receipts (attach, preview, delete)
- [x] **Commitments** (`src/screens/CommitmentsScreen.tsx`)
  - [x] Debts + commitments sections, hero totals
  - [x] Make payment (opens pay-now sheet)
  - [x] FAB/quick-add entry points
- [x] **Liability detail** (`src/screens/LiabilityDetailScreen.tsx`)
  - [x] Edit liability sheet, set total, delete (confirm + back)
  - [x] Linked transactions/expense matching
  - [x] Not-found (bad id) and error states
- [x] **Zakat tracker** (`src/screens/ZakatScreen.tsx`)
  - [x] Haul tracking per category, nisab source banner
  - [x] Pay zakat sheet
  - [x] Edit paid date modal
  - [x] Set haul start
  - [x] State nisab list modal / state detection
- [x] **Reports** (`src/screens/ReportsScreen.tsx`)
  - [x] Period charts (expenses/income), donut selection
  - [x] Zakat + tax relief summary sections
- [x] **Tax relief** (`src/screens/TaxScreen.tsx`)
  - [x] Relief summary by year, cap editing
  - [x] LHDN sync (check, review diffs, apply/dismiss)
  - [x] Export transactions
- [x] **Reminders** (`src/screens/RemindersScreen.tsx`)
  - [x] Reminder list (hero, tabs/groups)
  - [x] Reminder sheet (create/edit/pause/resume/delete, mark paid)
  - [x] Notification timing card (default/custom offsets)
  - [x] Days-before-due picker
- [x] **Document Vault** (`src/screens/VaultScreen.tsx`)
  - [x] Document list (search, folders, expiry badges)
  - [x] Add document sheet (file pick/camera, folder chips, expiry)
  - [x] Edit document sheet
  - [x] Document preview modal (PDF/image, download)
  - [x] Delete document (confirm)
- [x] **Backup** (`src/screens/BackupScreen.tsx`)
  - [x] Backup now / restore from cloud backup
  - [x] Recovery-key + restore-key sheets
  - [x] Server account card (sign-out, delete account)
  - [x] Server export/import (download data, overwrite import, seed flow)
  - [x] Waiting-to-sync / failed-sync queue display
- [x] **Theme** (`src/screens/ThemeScreen.tsx`) + **Custom theme** (`src/screens/ThemeCustomScreen.tsx`)
  - [x] Theme apply + reopen behaviour, custom color pickers
- [x] **Dock settings** (`src/screens/DockSettingsScreen.tsx`)
  - [x] Pin/unpin, reorder dock slots
- [x] **More** (`src/screens/MoreScreen.tsx`)
  - [x] Destination list navigation

## Sheets & modals (all)

- [ ] `components/asset/asset-sheet.tsx` — create/edit account (+ delete)
- [ ] `components/asset/allocation-sheet.tsx` — add/edit allocation, move money (+ delete allocation)
- [ ] `components/transactions/transaction-sheet.tsx` — create/edit/delete transaction, liability matching, repeat, receipts entry
- [ ] `components/transactions/receipts-section.tsx` — receipt list/add/delete/preview inside the transaction sheet
- [ ] `components/liability/liability-sheet.tsx` — create/edit/delete liability
- [ ] `components/liability/pay-now-sheet.tsx` — pay commitment/debt (account picker, payment date)
- [ ] `components/goals/goal-sheet.tsx` — create/edit goal (+ source picker view)
- [ ] `components/reminders/reminder-sheet.tsx` — create/edit reminder
- [ ] `components/reminders/notification-timing-card.tsx` — notification timing settings
- [ ] `components/reminders/days-before-due-picker.tsx`
- [ ] `components/document-vault/add-document-sheet.tsx`
- [ ] `components/document-vault/edit-document-sheet.tsx`
- [ ] `components/document-vault/document-preview-modal.tsx`
- [ ] `components/zakat/pay-zakat-sheet.tsx`
- [ ] `components/zakat/edit-paid-date-modal.tsx`
- [ ] `components/zakat/state-nisab-list-modal.tsx`
- [ ] `components/backup/recovery-key-sheet.tsx`
- [ ] `components/backup/restore-key-sheet.tsx`
- [ ] `components/silver/quick-add.tsx` — centre "+" quick add (asset/transaction/commitment/goal)
- [ ] `components/modal/confirm-delete-modal.tsx` — shared, used by sheets/screens above
- [ ] `components/modal/error-modal.tsx` — shared error surface

## Shared components (`components/silver/` + shell pieces)

- [ ] `silver/screen-frame.tsx` — title/back/right actions, dock clearance
- [ ] `silver/sheet.tsx` + `silver/sheet-host.tsx` — sheet chrome, drag/back handling
- [ ] `silver/dock.tsx` — custom dock/tab bar (pinned slots + centre +)
- [ ] `silver/screen-mode.tsx` — tab/pushed wrappers
- [ ] `silver/plate.tsx`, `silver/hero-card.tsx`, `silver/seal.tsx`, `silver/spine.tsx`, `silver/veins.tsx`
- [ ] `silver/verdict-figure.tsx`, `silver/rolling-figure.tsx` — animated figures
- [ ] `silver/engraved-bar.tsx`
- [ ] `silver/silver-button.tsx`, `silver/icon-button.tsx`, `silver/page-add.tsx`
- [ ] `silver/amount-field.tsx`, `silver/money-input.tsx`
- [ ] `silver/date-field.tsx`
- [ ] `silver/dropdown.tsx`, `silver/switch-row.tsx`
- [ ] `silver/screen-state.tsx` — loading rows / empty / error states
- [ ] `silver/skeleton.tsx`
- [ ] `silver/app-text.tsx`, `silver/silver-icon.tsx` (glyph coverage)
- [ ] `silver/dismiss-keyboard.tsx`
- [ ] `silver/pull-refresh.tsx` — custom pull-to-refresh wrapper (Home, Goals)
- [ ] `splash-screen.tsx` — branded splash
- [ ] `theme-veil.tsx` — theme transition veil

## Feature sub-components

- [ ] `components/document-vault/capture-buttons.tsx` — camera/file capture buttons
- [ ] `components/document-vault/document-list-item.tsx`
- [ ] `components/document-vault/expiry-field.tsx`
- [ ] `components/document-vault/folder-chips.tsx`
- [ ] `components/document-vault/skeleton-loader.tsx`
- [ ] `components/zakat/measure-row.tsx`
- [ ] `components/zakat/nisab-source-banner.tsx`
- [ ] `components/server-auth/server-sign-in-gate.tsx` — signed-out gate overlay
- [ ] `components/server-auth/sign-in-form.tsx` — Google sign-in button/flow
- [ ] `components/server-auth/server-account-card.tsx` — account card in Backup

## Background syncs (`components/syncs/` — verify behaviour, no UI of their own)

- [ ] `syncs/server-mirror-sync.tsx` — account activation + mirror refresh on launch/sign-in/foreground
- [ ] `syncs/offline-banner.tsx` — offline/API-version banner
- [ ] `syncs/backup-foreground-sync.tsx`
- [ ] `syncs/capture-sync.tsx` — captured-payment ingesting + transaction invalidation
- [ ] `syncs/privacy-sync.tsx` — hide-amounts persistence
- [ ] `syncs/reminder-sync.tsx` — reminder notification scheduling
- [ ] `syncs/zakat-reminder-sync.tsx` — zakat reminders + nisab change alerts
- [ ] `syncs/state-nisab-sync.tsx` — state nisab rates + location detection

## App shell (`src/App.tsx`)

- [ ] Splash → navigator handoff, sign-in gate over screens
- [ ] Sign-in: lands on first dock tab, caches dropped (first paint = loading)
- [ ] Sign-out: gate reappears, no stale data visible
- [ ] Deep links (`zakattracker://` asset/liability/destination/theme-custom)
- [ ] Android hardware Back (sheet interceptors, pushed pop, root exit)
- [ ] Theme reload/hydration, dock slots hydration
- [ ] Foreground/background: query refetch-on-focus, background-task drain
