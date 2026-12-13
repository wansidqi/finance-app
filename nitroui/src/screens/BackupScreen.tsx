import { useCallback, useEffect, useState } from 'react'
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { fontSansSemiBold } from '../theme/fonts'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { SwitchRow } from '../components/silver/switch-row'
import { CONTENT_INSET, palette } from '../constants/palette'
import { haptic } from '../constants/motion'
import type { BackupSettingsInterface, DriveBackupFile } from '../interface/backup'
import { getBackupSettings, updateBackupSettings } from '../local/backup-service'
import { CAN_RESTORE_OTHER_ENVIRONMENTS, backupNow, listAvailableBackups, restoreFromBackup } from '../services/backup'
import { parseBackupFilename } from '../services/backup-naming'
import { getOrCreateEncryptionKey, importEncryptionRecoveryKey } from '../services/backup-encryption'
import { connectGoogleDrive, disconnectGoogleDrive, isGoogleDriveConnected } from '../services/google-drive-client'
import { ConfirmDeleteModal } from '../components/modal/confirm-delete-modal'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { RecoveryKeySheet, type RecoveryKeySheetMode } from '../components/backup/recovery-key-sheet'
import { RestoreKeySheet } from '../components/backup/restore-key-sheet'
import { ServerAccountCard } from '../components/server-auth/server-account-card'
import { Share } from 'nitro-ui-share'
import { Directory, File, Paths } from '../platform/file-system'
import { downloadServerData } from '../services/server-export'

// Real Backup & Restore screen (pilot): Drive connection status, last-backup
// info, manual "Back up now", restorable list of available Drive backups, and
// the automatic-backup + encryption toggles. No navigation here: the parent
// (App.tsx) wires routes.
// Restore flow (mobile parity): tapping a backup opens the destructive
// confirm (ConfirmDeleteModal — its props allow no custom button labels, so
// it still reads "Delete"; title/description carry the restore wording).
// Encrypted backups first show the optional recovery-key sheet: blank uses
// this device's stored key (restoreFromBackup's same-environment path);
// a typed key is imported as this device's key (and also passed via
// options.recoveryKeyHex for any cross-environment backup) before restoring.
// Server backup (mobile parity): downloadServerData() (../services/server-export)
// fetches the full server export (every replaced table, blob tables one request
// at a time, files base64), serialized as { exported_at, tables } to
// `server-backups/server-backup-<stamp>.json` under Paths.document — same dir
// and naming as mobile — then handed to the system share sheet.
// Gap: nitro-ui-share has no file API (Share.share takes text/url/title only).
// Its iOS implementation puts the URL into UIActivityViewController, so a
// file:// URL shares the file itself; its Android implementation shares the
// URL as plain text (type text/plain), so no file attachment leaves the app
// there. The written file + its path are therefore always surfaced below the
// section (mobile's "saved to …" fallback) and sharing failure is non-fatal.
// Data server section (mobile parity): ServerAccountCard (server sign-in /
// sign-out / delete-account) sits in its own hairline group just above the
// Server backup section, as on mobile. The Google Drive "Disconnect" above
// is a separate credential and is not a duplicate of the card's sign-out.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const hours = d.getHours()
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const hour12 = hours % 12 === 0 ? 12 : hours % 12
  const minutes = String(d.getMinutes()).padStart(2, '0')
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hour12}:${minutes} ${suffix}`
}

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function driveConnected(): boolean {
  try {
    return isGoogleDriveConnected()
  } catch {
    return false
  }
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; settings: BackupSettingsInterface }

type Notice = { kind: 'success' | 'error'; text: string } | null

export function BackupScreen() {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [connected, setConnected] = useState(false)
  const [backups, setBackups] = useState<DriveBackupFile[]>([])
  const [backupsError, setBackupsError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [connectBusy, setConnectBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const { error: errorModalError, isVisible: errorModalVisible, hideError, showError } = useErrorModal()
  const [restoreTarget, setRestoreTarget] = useState<DriveBackupFile | null>(null)
  const [restoreKeyHex, setRestoreKeyHex] = useState<string | undefined>(undefined)
  const [restoreKeySheetOpen, setRestoreKeySheetOpen] = useState(false)
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false)
  const [restoreBusy, setRestoreBusy] = useState(false)
  const [recoverySheet, setRecoverySheet] = useState<{ visible: boolean; mode: RecoveryKeySheetMode }>({
    visible: false,
    mode: 'view',
  })
  const [serverBackupBusy, setServerBackupBusy] = useState(false)
  const [serverBackupProgress, setServerBackupProgress] = useState<string | null>(null)
  const [serverBackupPath, setServerBackupPath] = useState<string | null>(null)
  const [serverBackupError, setServerBackupError] = useState<string | null>(null)

  const refreshBackups = useCallback(async () => {
    try {
      const list = await listAvailableBackups()
      setBackups(list)
      setBackupsError(null)
    } catch (err) {
      setBackups([])
      setBackupsError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  const refreshSettings = useCallback(async () => {
    const settings = await getBackupSettings()
    setState({ status: 'ready', settings })
    setConnected(driveConnected())
    return settings
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const settings = await getBackupSettings()
        if (cancelled) return
        setState({ status: 'ready', settings })
        setConnected(driveConnected())
      } catch (err) {
        if (!cancelled) {
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
      if (!cancelled) await refreshBackups()
    })()
    return () => {
      cancelled = true
    }
  }, [refreshBackups])

  const handleConnect = async () => {
    setConnectBusy(true)
    setNotice(null)
    try {
      const email = await connectGoogleDrive()
      await updateBackupSettings({ google_account_email: email })
      haptic.success()
      await refreshSettings()
      await refreshBackups()
    } catch (err) {
      haptic.error()
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setConnectBusy(false)
    }
  }

  const handleDisconnect = async () => {
    setConnectBusy(true)
    setNotice(null)
    try {
      await disconnectGoogleDrive()
      await updateBackupSettings({ google_account_email: null })
      haptic.select()
      setBackups([])
      setBackupsError(null)
      await refreshSettings()
    } catch (err) {
      haptic.error()
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setConnectBusy(false)
    }
  }

  const handleBackupNow = async () => {
    setBusy(true)
    setNotice(null)
    try {
      const metadata = await backupNow()
      haptic.success()
      setNotice({ kind: 'success', text: `Backup saved: ${metadata.filename}` })
      await refreshSettings()
      await refreshBackups()
    } catch (err) {
      haptic.error()
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
      await refreshSettings().catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  const handleToggleAutoBackup = async (value: boolean) => {
    haptic.select()
    setNotice(null)
    try {
      const updated = await updateBackupSettings({ auto_backup_enabled: value })
      setState({ status: 'ready', settings: updated })
    } catch (err) {
      haptic.error()
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleToggleEncryption = async (value: boolean) => {
    haptic.select()
    setNotice(null)
    try {
      // Creating the key up front (mobile creates it lazily on first backup)
      // means "View recovery key" always has a key to show once enabled.
      if (value) await getOrCreateEncryptionKey()
      const updated = await updateBackupSettings({ encryption_enabled: value })
      setState({ status: 'ready', settings: updated })
      if (value) {
        setNotice({
          kind: 'success',
          text: 'Encryption on — new backups will be encrypted with this device’s key. View and save your recovery key below.',
        })
      }
    } catch (err) {
      haptic.error()
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleTapBackup = (backup: DriveBackupFile) => {
    if (restoreBusy || busy) return
    setNotice(null)
    setRestoreTarget(backup)
    setRestoreKeyHex(undefined)
    // DriveBackupFile has no `encrypted` field — it is encoded in the filename.
    const encrypted = parseBackupFilename(backup.filename)?.encrypted ?? false
    if (encrypted) {
      setRestoreKeySheetOpen(true)
    } else {
      setRestoreConfirmOpen(true)
    }
  }

  const handleRestoreKeyContinue = (recoveryKeyHex?: string) => {
    setRestoreKeyHex(recoveryKeyHex)
    setRestoreKeySheetOpen(false)
    setRestoreConfirmOpen(true)
  }

  const closeRestoreFlow = () => {
    if (restoreBusy) return
    setRestoreKeySheetOpen(false)
    setRestoreConfirmOpen(false)
    setRestoreTarget(null)
    setRestoreKeyHex(undefined)
  }

  const handleConfirmRestore = async () => {
    const target = restoreTarget
    if (!target || restoreBusy) return
    setRestoreBusy(true)
    setNotice(null)
    try {
      const parsed = parseBackupFilename(target.filename)
      const isOtherEnvironment =
        parsed != null && parsed.encrypted && CAN_RESTORE_OTHER_ENVIRONMENTS && !parsed.isDev
      // Same-environment restore decrypts with the stored key (the service
      // ignores options.recoveryKeyHex there), so a typed key must be
      // imported first; cross-environment restore takes it via options and
      // is never persisted (mobile behaviour).
      if (restoreKeyHex && parsed?.encrypted && !isOtherEnvironment) {
        await importEncryptionRecoveryKey(restoreKeyHex)
      }
      await restoreFromBackup(target.driveFileId, restoreKeyHex ? { recoveryKeyHex: restoreKeyHex } : {})
      haptic.success()
      setRestoreConfirmOpen(false)
      setRestoreTarget(null)
      setRestoreKeyHex(undefined)
      setNotice({
        kind: 'success',
        text: `Backup restored: ${target.filename}. Your current data was replaced — a safety copy is kept on this device.`,
      })
      await refreshSettings()
      await refreshBackups()
    } catch (err) {
      haptic.error()
      setRestoreConfirmOpen(false)
      setRestoreTarget(null)
      setRestoreKeyHex(undefined)
      showError({ message: err instanceof Error ? err.message : String(err) })
    } finally {
      setRestoreBusy(false)
    }
  }

  // Offers an already-written server backup file to the share sheet.
  // Non-fatal by design (mobile parity): the file stays on this phone and
  // its path is shown in the section whatever the sheet does — see the
  // nitro-ui-share gap in the header.
  const handleShareServerBackup = async (uri: string) => {
    try {
      await Share.share({ url: uri, title: 'Download server backup' })
    } catch {
      // Saved path below is the fallback; nothing to surface beyond it.
    }
  }

  const handleDownloadServerBackup = async () => {
    if (serverBackupBusy || busy || restoreBusy) return
    setServerBackupBusy(true)
    setServerBackupError(null)
    setServerBackupProgress('Downloading…')
    setNotice(null)
    try {
      const tables = await downloadServerData((p) => {
        setServerBackupProgress(p.table ? `Downloading ${p.table}…` : 'Downloading…')
      })
      const dir = new Directory(Paths.document, 'server-backups')
      if (!(await dir.exists())) await dir.create({ intermediates: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const file = new File(dir, `server-backup-${stamp}.json`)
      if (await file.exists()) await file.delete()
      await file.write(JSON.stringify({ exported_at: new Date().toISOString(), tables }))
      setServerBackupPath(file.uri)
      haptic.success()
      await handleShareServerBackup(file.uri)
      setNotice({ kind: 'success', text: `Server backup saved: ${file.uri}` })
    } catch (err) {
      haptic.error()
      setServerBackupError(err instanceof Error ? err.message : String(err))
    } finally {
      setServerBackupBusy(false)
      setServerBackupProgress(null)
    }
  }

  const settings = state.status === 'ready' ? state.settings : null
  const isConnected = connected || settings?.google_account_email != null

  const restoreParsed = restoreTarget ? parseBackupFilename(restoreTarget.filename) : null
  const restoreEncrypted = restoreParsed?.encrypted ?? false
  const restoreDescription = restoreTarget
    ? `${restoreTarget.filename}\n${formatDateTime(restoreTarget.createdAt)} · ${formatSize(restoreTarget.sizeBytes)}${restoreEncrypted ? ' · Encrypted' : ''}\n\nThis replaces your current financial data with this backup. A safety copy of your current data is created on this device first.`
    : ''

  return (
    <ScreenFrame title="Backup & restore" dock={false}>
      <>
      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading backup settings…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load backup settings</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <Text color={palette.inkSoft} fontSize={14} fontWeight="medium" numberOfLines={1} iosRenderer="core-text">
              Last backup
            </Text>
            <Text color={palette.inkBright} fontSize={22} fontWeight="semibold" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {state.settings.last_backup_at ? formatDateTime(state.settings.last_backup_at) : 'Never'}
            </Text>
            <Text color={palette.inkSoft} fontSize={14} layout={{ marginTop: 4 }} numberOfLines={2}>
              {isConnected ? 'Stored in your own Google Drive.' : 'Connect Google Drive to back up your data.'}
            </Text>
            {state.settings.last_backup_status === 'FAILED' ? (
              <Text color={palette.ember} fontSize={14} layout={{ marginTop: 8 }} numberOfLines={3}>
                {`Last attempt failed: ${state.settings.last_backup_error ?? 'unknown error'}`}
              </Text>
            ) : state.settings.last_backup_status === 'SUCCESS' ? (
              <Text color={palette.verdigrisLt} fontSize={14} layout={{ marginTop: 8 }} numberOfLines={1} iosRenderer="core-text">
                Last backup succeeded
              </Text>
            ) : null}

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 24, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
              Google Drive
            </Text>
            <Plate>
              {isConnected ? (
                <>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text color={palette.ink} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                      Connected
                    </Text>
                    <SilverButton
                      label={connectBusy ? 'Disconnecting…' : 'Disconnect'}
                      variant="text"
                      loading={connectBusy}
                      onPress={() => void handleDisconnect()}
                    />
                  </View>
                  {state.settings.google_account_email ? (
                    <Text color={palette.inkSoft} fontSize={14} layout={{ marginTop: 4 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                      {state.settings.google_account_email}
                    </Text>
                  ) : null}
                  <View layout={{ marginTop: 16 }}>
                    <SilverButton label="Back up now" loading={busy} disabled={busy} onPress={() => void handleBackupNow()} />
                  </View>
                </>
              ) : (
                <>
                  <Text color={palette.ink} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                    Not connected
                  </Text>
                  <Text color={palette.inkSoft} fontSize={14} layout={{ marginTop: 4, marginBottom: 16 }} numberOfLines={3}>
                    Connect your own Google account to back up to a private, hidden folder in your Drive. Your backup never goes to a Finance App server.
                  </Text>
                  <SilverButton label="Connect Google Drive" loading={connectBusy} disabled={connectBusy} onPress={() => void handleConnect()} />
                </>
              )}
            </Plate>

            {notice ? (
              <Text
                color={notice.kind === 'success' ? palette.verdigrisLt : palette.ember}
                fontSize={14}
                fontWeight="medium"
                layout={{ marginTop: 12 }}
                numberOfLines={3}
              >
                {notice.text}
              </Text>
            ) : null}

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 24, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
              Available backups
            </Text>
            <Text color={palette.inkFaint} fontSize={12} layout={{ marginBottom: 12 }} numberOfLines={2}>
              Tap Restore on a backup to replace this device&apos;s data with it.
            </Text>
            <Plate padded={false} layout={{ paddingHorizontal: 16, paddingVertical: 6 }}>
              {!isConnected ? (
                <Text color={palette.inkSoft} fontSize={14} layout={{ paddingVertical: 8 }} numberOfLines={2}>
                  Connect Google Drive to see your backups.
                </Text>
              ) : backupsError ? (
                <Text color={palette.ember} fontSize={14} layout={{ paddingVertical: 8 }} numberOfLines={3}>
                  {`Couldn’t list backups: ${backupsError}`}
                </Text>
              ) : backups.length === 0 ? (
                <Text color={palette.inkSoft} fontSize={14} layout={{ paddingVertical: 8 }} numberOfLines={2}>
                  No backups on Drive yet.
                </Text>
              ) : (
                backups.map((b, i) => {
                  const encrypted = parseBackupFilename(b.filename)?.encrypted ?? false
                  return (
                    <View key={b.driveFileId}>
                      {i > 0 ? <View layout={{ height: 1, marginHorizontal: 2 }} style={{ background: palette.hairlineSoft }} /> : null}
                      <View layout={{ paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        <View layout={{ flex: 1 }}>
                          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                            {b.filename}
                          </Text>
                          <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                            {`${formatDateTime(b.createdAt)} · ${formatSize(b.sizeBytes)}${encrypted ? ' · Encrypted' : ''}`}
                          </Text>
                        </View>
                        <SilverButton
                          label="Restore"
                          variant="secondary"
                          disabled={busy || restoreBusy}
                          onPress={() => handleTapBackup(b)}
                        />
                      </View>
                    </View>
                  )
                })
              )}
            </Plate>

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 24, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
              Settings
            </Text>
            <SwitchRow
              title="Automatic backup"
              description="Once a day, best effort, when connected"
              value={state.settings.auto_backup_enabled}
              disabled={!isConnected || busy || restoreBusy}
              onValueChange={(v) => void handleToggleAutoBackup(v)}
            />
            <View layout={{ marginTop: 12 }}>
              <SwitchRow
                title="Encrypt backups"
                description="AES-256 — new backups encrypted with this device's key"
                value={state.settings.encryption_enabled}
                disabled={busy || restoreBusy}
                onValueChange={(v) => void handleToggleEncryption(v)}
              />
            </View>
            <View layout={{ marginTop: 12, gap: 12 }}>
              <SilverButton
                label="View recovery key"
                variant="secondary"
                disabled={busy || restoreBusy}
                onPress={() => {
                  haptic.select()
                  setRecoverySheet({ visible: true, mode: 'view' })
                }}
                full
              />
              <SilverButton
                label="Import recovery key"
                variant="secondary"
                disabled={busy || restoreBusy}
                onPress={() => {
                  haptic.select()
                  setRecoverySheet({ visible: true, mode: 'import' })
                }}
                full
              />
            </View>
            <Text color={palette.inkFaint} fontSize={12} layout={{ marginTop: 12 }} numberOfLines={3}>
              Keep your recovery key somewhere safe — without it, encrypted backups can&apos;t be restored on a new
              device or after reinstalling. Only the latest backup is kept; each new backup replaces the previous one.
            </Text>

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 24, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
              Data server
            </Text>
            <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
            <ServerAccountCard />
            <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 24, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
              Server backup
            </Text>
            <Plate>
              <Text color={palette.ink} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                Download server backup
              </Text>
              <Text color={palette.inkSoft} fontSize={14} layout={{ marginTop: 4, marginBottom: 16 }} numberOfLines={3}>
                Save a full copy of your server data — every table, including receipt and document files — as a JSON
                file on this phone.
              </Text>
              <View layout={{ gap: 12 }}>
                <SilverButton
                  label={serverBackupBusy ? 'Downloading…' : 'Download server backup'}
                  loading={serverBackupBusy}
                  disabled={serverBackupBusy || busy || restoreBusy}
                  onPress={() => void handleDownloadServerBackup()}
                />
                {serverBackupPath && !serverBackupBusy ? (
                  <SilverButton
                    label="Share server backup"
                    variant="secondary"
                    disabled={busy || restoreBusy}
                    onPress={() => void handleShareServerBackup(serverBackupPath)}
                    full
                  />
                ) : null}
              </View>
              {serverBackupBusy && serverBackupProgress ? (
                <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 12 }} numberOfLines={1} iosRenderer="core-text">
                  {serverBackupProgress}
                </Text>
              ) : null}
              {serverBackupPath ? (
                <Text color={palette.inkFaint} fontSize={13} layout={{ marginTop: 12 }} numberOfLines={3}>
                  {`Saved to ${serverBackupPath}`}
                </Text>
              ) : null}
              {serverBackupError ? (
                <Text color={palette.ember} fontSize={14} layout={{ marginTop: 12 }} numberOfLines={3}>
                  {serverBackupError}
                </Text>
              ) : null}
            </Plate>
          </ScrollViewContent>
        </ScrollView>
      )}
      {/* Overlays are siblings after the content (and ErrorModal after any
          SheetHost) so they paint above the screen/she sheets. */}
      {restoreTarget ? (
        <RestoreKeySheet
          key={restoreTarget.driveFileId}
          visible={restoreKeySheetOpen}
          backupFilename={restoreTarget.filename}
          backupMeta={`${formatDateTime(restoreTarget.createdAt)} · ${formatSize(restoreTarget.sizeBytes)}`}
          onClose={closeRestoreFlow}
          onContinue={handleRestoreKeyContinue}
        />
      ) : null}
      <RecoveryKeySheet
        visible={recoverySheet.visible}
        initialMode={recoverySheet.mode}
        onClose={() => setRecoverySheet((s) => ({ ...s, visible: false }))}
        onImported={() =>
          setNotice({ kind: 'success', text: 'Recovery key imported. Encrypted backups made on that device can now be restored here.' })
        }
      />
      <ConfirmDeleteModal
        visible={restoreConfirmOpen && restoreTarget != null}
        title="Restore this backup?"
        description={restoreDescription}
        onCancel={closeRestoreFlow}
        onConfirm={() => void handleConfirmRestore()}
        isLoading={restoreBusy}
        confirmLabel="Restore"
      />
      <ErrorModal visible={errorModalVisible} error={errorModalError} onClose={hideError} />
      </>
    </ScreenFrame>
  )
}
