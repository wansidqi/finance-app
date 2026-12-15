import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { ErrorState } from '../components/silver/screen-state'
import { CONTENT_INSET, palette } from '../constants/palette'
import { formatSize } from '../constants/format'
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
import { ServerAccountCard, useServerSession } from '../components/server-auth/server-account-card'
import { Share } from 'nitro-ui-share'
import { Directory, File, Paths } from '../platform/file-system'
import { downloadServerData } from '../services/server-export'
import { discardOp, listFailedOps, listPendingOps, retryFailedOps, type FailedOp, type PendingOp } from '../local/sync-outbox'
import { goBack } from '../hooks/use-destination-nav'

// Pixel-exact port of mobile/components/backup/index.tsx (+
// server-import-card.tsx inlined below as ServerImportCard). Mobile ships
// with both feature flags off (showDriveBackup / showServerBackup below):
// the Drive section, its settings and the manual server-download section
// are all hidden, so the visible screen is exactly the Data server section
// (ServerAccountCard + pending/failed sync lists). The one-time local→server
// seed push (mobile's rescue block) is retired: the server is master and
// fresh installs activate + pull the mirror instead. The NitroUI Drive/server-download code paths are kept mounted
// behind the same false flags — flipping them restores those sections
// with their existing functionality (Drive list/restore flow, recovery-key
// sheets, server JSON download/share).
//
// Renderer adaptations:
// - Mobile's RN Switch settings rows become a hand-rolled plain switch
//   (51x31 track, mobile geometry) inside the ruled settings group; the
//   boxed SwitchRow card does not match mobile's ruled rows.
// - The Drive "Load backup" modal becomes NitroUI's inline available-
//   backups list (kept functionality, inside the hidden Drive block).
// - formatDateTime stays hand-rolled ("13 Dec 2026, 2:05 PM") rather than
//   Intl en-MY, as in the previous NitroUI cut.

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

function driveConnected(): boolean {
  try {
    return isGoogleDriveConnected()
  } catch {
    return false
  }
}

const DEFAULT_SETTINGS: BackupSettingsInterface = {
  auto_backup_enabled: false,
  encryption_enabled: false,
  google_account_email: null,
  last_backup_at: null,
  last_backup_status: null,
  last_backup_error: null,
}

type Notice = { kind: 'success' | 'error'; text: string } | null

export function BackupScreen() {
  const [settings, setSettings] = useState<BackupSettingsInterface>(DEFAULT_SETTINGS)
  const [settingsError, setSettingsError] = useState<string | null>(null)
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

  // Mobile flags verbatim: Drive backup retired in favour of server-first,
  // and the manual server JSON download is hidden behind the same switch.
  const showDriveBackup = false
  const showServerBackup = false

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
    const fresh = await getBackupSettings()
    setSettings(fresh)
    setSettingsError(null)
    setConnected(driveConnected())
    return fresh
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const fresh = await getBackupSettings()
        if (cancelled) return
        setSettings(fresh)
        setConnected(driveConnected())
      } catch (err) {
        // Mobile swallows a settings failure into its undefined defaults;
        // NitroUI surfaces it only inside the (hidden) Drive block.
        if (!cancelled) setSettingsError(err instanceof Error ? err.message : String(err))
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
      setSettings(updated)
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
      setSettings(updated)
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
  // its path is shown in the section whatever the sheet does.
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

  const isConnected = connected || settings.google_account_email != null

  const restoreParsed = restoreTarget ? parseBackupFilename(restoreTarget.filename) : null
  const restoreEncrypted = restoreParsed?.encrypted ?? false
  const restoreDescription = restoreTarget
    ? `${restoreTarget.filename}\n${formatDateTime(restoreTarget.createdAt)} · ${formatSize(restoreTarget.sizeBytes)}${restoreEncrypted ? ' · Encrypted' : ''}\n\nThis replaces your current financial data with this backup. A safety copy of your current data is created on this device first.`
    : ''

  return (
    <ScreenFrame title="Backup & restore" onBack={() => goBack()} dock={false}>
      <>
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            {showDriveBackup ? (
              <>
                {settingsError ? (
                  <View layout={{ marginBottom: 12 }}>
                    <ErrorState
                      message={settingsError}
                      onRetry={() => {
                        setSettingsError(null)
                        void refreshSettings().catch((err) =>
                          setSettingsError(err instanceof Error ? err.message : String(err)),
                        )
                      }}
                    />
                  </View>
                ) : null}

                {/* Status first, as plain text — no container competing with the plate below. */}
                <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1}>
                  Last backup
                </AppText>
                <AppText color={palette.inkBright} fontWeight="semibold" fontSize={22} lineHeight={28} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                  {settings.last_backup_at ? formatDateTime(settings.last_backup_at) : 'Never'}
                </AppText>
                <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4 }} numberOfLines={2}>
                  {isConnected ? 'Stored in your own Google Drive.' : 'Connect Google Drive to back up your data.'}
                </AppText>
                {settings.last_backup_status === 'FAILED' ? (
                  <AppText color={palette.ember} fontSize={14} lineHeight={20} layout={{ marginTop: 8 }} numberOfLines={3}>
                    {`Last attempt failed: ${settings.last_backup_error ?? 'unknown error'}`}
                  </AppText>
                ) : null}

                {/* Google Drive: the one plate on this screen. */}
                <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginTop: 28, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
                  Google Drive
                </AppText>
                <Plate>
                  {isConnected ? (
                    <>
                      <View layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
                          Connected
                        </AppText>
                        <TextTap
                          label={connectBusy ? 'Disconnecting...' : 'Disconnect'}
                          color={palette.ink}
                          disabled={connectBusy}
                          onPress={() => void handleDisconnect()}
                        />
                      </View>
                      {settings.google_account_email ? (
                        <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {settings.google_account_email}
                        </AppText>
                      ) : null}
                      <View layout={{ marginTop: 16, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                        <SilverButton label={busy ? 'Backing up...' : 'Backup now'} disabled={busy} onPress={() => void handleBackupNow()} />
                        <SilverButton label="Load backup" variant="secondary" onPress={() => haptic.select()} />
                      </View>
                    </>
                  ) : (
                    <>
                      <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
                        Not connected
                      </AppText>
                      <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4, marginBottom: 16 }} numberOfLines={3}>
                        Connect your own Google account to back up to a private, hidden folder in your Drive. Your backup never goes to a Finance App server.
                      </AppText>
                      <SilverButton label={connectBusy ? 'Connecting...' : 'Connect Google Drive'} disabled={connectBusy} onPress={() => void handleConnect()} />
                    </>
                  )}
                </Plate>

                {notice ? (
                  <AppText
                    color={notice.kind === 'success' ? palette.verdigrisLt : palette.ember}
                    fontSize={14}
                    lineHeight={20}
                    layout={{ marginTop: 12 }}
                    numberOfLines={3}
                  >
                    {notice.text}
                  </AppText>
                ) : null}

                {/* NitroUI's inline restorable list (mobile opens it from
                    "Load backup" in a modal; kept here as the list itself). */}
                <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginTop: 28, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
                  Available backups
                </AppText>
                <AppText color={palette.inkFaint} fontSize={12} lineHeight={16} layout={{ marginBottom: 12 }} numberOfLines={2}>
                  Tap Restore on a backup to replace this device&apos;s data with it.
                </AppText>
                <Plate padded={false} layout={{ paddingHorizontal: 16, paddingVertical: 6 }}>
                  {!isConnected ? (
                    <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ paddingVertical: 8 }} numberOfLines={2}>
                      Connect Google Drive to see your backups.
                    </AppText>
                  ) : backupsError ? (
                    <AppText color={palette.ember} fontSize={14} lineHeight={20} layout={{ paddingVertical: 8 }} numberOfLines={3}>
                      {`Couldn’t list backups: ${backupsError}`}
                    </AppText>
                  ) : backups.length === 0 ? (
                    <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ paddingVertical: 8 }} numberOfLines={2}>
                      No backups on Drive yet.
                    </AppText>
                  ) : (
                    backups.map((b, i) => {
                      const encrypted = parseBackupFilename(b.filename)?.encrypted ?? false
                      return (
                        <View key={b.driveFileId}>
                          {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
                          <View layout={{ paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                            <View layout={{ flex: 1 }}>
                              <AppText color={palette.inkBright} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                                {b.filename}
                              </AppText>
                              <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                                {`${formatDateTime(b.createdAt)} · ${formatSize(b.sizeBytes)}${encrypted ? ' · Encrypted' : ''}`}
                              </AppText>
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

                {/* Settings as headed rows on the ground, not another plate. */}
                <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginTop: 28, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
                  Settings
                </AppText>
                <View>
                  <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                  <PlainSwitchRow
                    title="Automatic backup"
                    description="Once a day, best effort, when connected"
                    value={settings.auto_backup_enabled}
                    disabled={!isConnected || busy || restoreBusy}
                    onValueChange={(v) => void handleToggleAutoBackup(v)}
                  />
                  <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                  <PlainSwitchRow
                    title="Encrypt backups"
                    description="AES-256, key stays on this device"
                    value={settings.encryption_enabled}
                    disabled={busy || restoreBusy}
                    onValueChange={(v) => void handleToggleEncryption(v)}
                  />
                  <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                  <RecoveryRow
                    disabled={busy || restoreBusy}
                    onPress={() => {
                      haptic.select()
                      setRecoverySheet({ visible: true, mode: 'view' })
                    }}
                  />
                  <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                </View>
                <AppText color={palette.inkFaint} fontSize={12} lineHeight={16} layout={{ marginTop: 12 }} numberOfLines={3}>
                  Only the latest backup is kept; each new backup replaces the previous one.
                </AppText>
              </>
            ) : null}

            {showDriveBackup ? (
              <View layout={{ marginTop: 16 }}>
                <AppText color={palette.ink} fontWeight="semibold" fontSize={13} lineHeight={18} numberOfLines={1} iosRenderer="core-text">
                  Your data is on the server
                </AppText>
                <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 2 }} numberOfLines={3}>
                  Your data is on the server now. Backups here only cover what is stored on this phone, not the server&apos;s data.
                </AppText>
              </View>
            ) : null}

            <ServerImportCard />

            {showServerBackup ? (
              <>
                {/* Server backup: a user-initiated copy of the server's data, saved as a file. */}
                <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginTop: 28, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
                  Server backup
                </AppText>
                <View>
                  <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                  <View layout={{ paddingVertical: 14 }}>
                    <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
                      Download server backup
                    </AppText>
                    <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4 }} numberOfLines={3}>
                      Save a full copy of your server data — every table, including receipt and document files — as a JSON
                      file on this phone.
                    </AppText>
                    <View layout={{ marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                      <SilverButton
                        label={serverBackupBusy ? 'Downloading...' : 'Download server backup'}
                        disabled={serverBackupBusy || busy || restoreBusy}
                        onPress={() => void handleDownloadServerBackup()}
                      />
                      {serverBackupPath && !serverBackupBusy ? (
                        <SilverButton
                          label="Share server backup"
                          variant="secondary"
                          disabled={busy || restoreBusy}
                          onPress={() => void handleShareServerBackup(serverBackupPath)}
                        />
                      ) : null}
                    </View>
                    {serverBackupBusy && serverBackupProgress ? (
                      <AppText color={palette.inkSoft} fontSize={13} lineHeight={18} layout={{ marginTop: 12 }} numberOfLines={1} iosRenderer="core-text">
                        {serverBackupProgress}
                      </AppText>
                    ) : null}
                    {serverBackupPath ? (
                      <AppText color={palette.inkFaint} fontSize={13} lineHeight={18} layout={{ marginTop: 12 }} numberOfLines={3}>
                        {`Saved to ${serverBackupPath}`}
                      </AppText>
                    ) : null}
                    {serverBackupError ? (
                      <AppText color={palette.ember} fontSize={14} lineHeight={20} layout={{ marginTop: 12 }} numberOfLines={3}>
                        {serverBackupError}
                      </AppText>
                    ) : null}
                  </View>
                  <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                </View>
              </>
            ) : null}
          </ScrollViewContent>
        </ScrollView>

        {/* Overlays are siblings after the content so they paint above the screen. */}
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

/** Plain ruled settings row with a mobile-geometry switch (51x31 track). */
function PlainSwitchRow({
  title,
  description,
  value,
  disabled,
  onValueChange,
}: {
  title: string
  description: string
  value: boolean
  disabled?: boolean
  onValueChange: (v: boolean) => void
}) {
  const latest = useRef({ value, disabled, onValueChange })
  latest.current = { value, disabled, onValueChange }
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      const { value: v, disabled: d, onValueChange: cb } = latest.current
      if (d) return
      cb(!v)
    }
    return recognizer
  }, [])
  return (
    <View
      layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 }}
      style={{ opacity: disabled ? 0.5 : 1 }}
      gestureRecognizers={[tap]}
    >
      <View layout={{ flex: 1, paddingRight: 12 }}>
        <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
          {title}
        </AppText>
        <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4 }} numberOfLines={2}>
          {description}
        </AppText>
      </View>
      <View
        layout={{ width: 51, height: 31, borderWidth: 1 }}
        style={{ background: value ? palette.verdigris : palette.trackOff, borderColor: 'transparent', cornerRadius: 16 }}
      >
        <View
          layout={{ position: 'absolute', left: 2, top: 1, width: 27, height: 27 }}
          style={{ background: palette.ink, cornerRadius: 14, translateX: value ? 20 : 0 }}
        />
      </View>
    </View>
  )
}

/** Semibold text tap with a 44px hit height (mobile's Disconnect link). */
function TextTap({
  label,
  color,
  disabled,
  onPress,
}: {
  label: string
  color: string
  disabled?: boolean
  onPress: () => void
}) {
  const latest = useRef({ onPress, disabled })
  latest.current = { onPress, disabled }
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      if (!latest.current.disabled) latest.current.onPress()
    }
    return recognizer
  }, [])
  return (
    <View layout={{ minHeight: 44, justifyContent: 'center' }} isUserInteractionEnabled={!disabled} gestureRecognizers={[tap]}>
      <AppText color={color} fontWeight="semibold" fontSize={14} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
        {label}
      </AppText>
    </View>
  )
}

/** "View / import recovery key" ruled row (mobile settings group). */
function RecoveryRow({ disabled, onPress }: { disabled?: boolean; onPress: () => void }) {
  const latest = useRef({ onPress, disabled })
  latest.current = { onPress, disabled }
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      if (!latest.current.disabled) latest.current.onPress()
    }
    return recognizer
  }, [])
  return (
    <View
      layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 }}
      isUserInteractionEnabled={!disabled}
      gestureRecognizers={[tap]}
    >
      <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
        View / import recovery key
      </AppText>
      <SilverIcon name="chevron-forward" size={18} color={palette.inkSoft} />
    </View>
  )
}

// --- Data server section (mobile server-import-card.tsx) ---

const KIND_LABELS: Record<string, string> = {
  createTransaction: 'Transaction',
  payLiability: 'Payment',
  recordRepeat: 'Repeat recording',
  createReceipt: 'Receipt',
  createVaultDocument: 'Document',
  createReminder: 'Reminder',
  updateReminder: 'Reminder update',
  deleteReminder: 'Reminder deletion',
  updateVaultDocument: 'Document update',
  deleteVaultDocument: 'Document deletion',
  createAsset: 'Account',
  createAllocation: 'Account line',
  createLiability: 'Commitment',
  createGoal: 'Goal',
  createRecurring: 'Repeat',
}

/**
 * The Data server section: the account card, plus waiting/failed sync
 * lists when there are queued ops. (The one-time local→server seed push
 * that mobile showed here as a rescue is retired — the server is master;
 * fresh installs activate and pull the mirror instead.)
 */
function ServerImportCard() {


  const [failedOps, setFailedOps] = useState<FailedOp[]>([])
  const [pendingOps, setPendingOps] = useState<PendingOp[]>([])
  const [failedBusy, setFailedBusy] = useState<'retry' | number | null>(null)


  const session = useServerSession()

  useEffect(() => {
    listFailedOps().then(setFailedOps).catch(() => {})
    listPendingOps().then(setPendingOps).catch(() => {})
  }, [session])

  const reloadFailedOps = async () => {
    try {
      setFailedOps(await listFailedOps())
    } catch {
      // The section just keeps showing what it had.
    }
    try {
      setPendingOps(await listPendingOps())
    } catch {
      // Same: keep showing what it had.
    }
  }

  const onRetryFailed = async () => {
    setFailedBusy('retry')
    try {
      await retryFailedOps()
      haptic.success()
    } catch {
      haptic.error()
    } finally {
      setFailedBusy(null)
      await reloadFailedOps()
    }
  }

  const onDiscardOp = async (id: number) => {
    setFailedBusy(id)
    try {
      await discardOp(id)
    } catch {
      haptic.error()
    } finally {
      setFailedBusy(null)
      await reloadFailedOps()
    }
  }

  const hasFollowingSections = pendingOps.length > 0 || failedOps.length > 0

  return (
    <>
      <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginTop: 28, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
        Data server
      </AppText>
      {/* One hairline group on the ground, like mobile — no plates competing. */}
      <View>
        <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
        <ServerAccountCard />
        {hasFollowingSections ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}

        {pendingOps.length > 0 ? (
          <View>
            <View layout={{ paddingVertical: 14 }}>
              <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
                Waiting to sync
              </AppText>
              <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4 }} numberOfLines={3}>
                These changes are saved on this phone and will sync automatically when the server is reachable.
              </AppText>
              {pendingOps.map((op) => (
                <AppText key={op.id} color={palette.ink} fontWeight="semibold" fontSize={14} lineHeight={20} layout={{ marginTop: 12 }} numberOfLines={1} iosRenderer="core-text">
                  {KIND_LABELS[op.kind] ?? op.kind}
                </AppText>
              ))}
            </View>
            <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
          </View>
        ) : null}

        {failedOps.length > 0 ? (
          <View>
            <View layout={{ paddingVertical: 14 }}>
              <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
                Failed to sync
              </AppText>
              <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4 }} numberOfLines={4}>
                These changes are saved on this phone, but the server refused them. Retry sends them again with the
                same ids, so nothing is applied twice; discard drops the queued change for good.
              </AppText>
              {failedOps.map((op) => (
                <View key={op.id} layout={{ marginTop: 12 }}>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <AppText color={palette.ink} fontWeight="semibold" fontSize={14} lineHeight={20} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
                      {KIND_LABELS[op.kind] ?? op.kind}
                    </AppText>
                    <SilverButton
                      label={failedBusy === op.id ? 'Discarding...' : 'Discard'}
                      variant="text"
                      disabled={failedBusy !== null}
                      onPress={() => void onDiscardOp(op.id)}
                    />
                  </View>
                  {op.last_error ? (
                    <AppText color={palette.ember} fontSize={13} lineHeight={18} layout={{ marginTop: 2 }} numberOfLines={2}>
                      {op.last_error}
                    </AppText>
                  ) : null}
                </View>
              ))}
              <View layout={{ marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                <SilverButton
                  label={failedBusy === 'retry' ? 'Retrying...' : 'Retry all'}
                  variant="secondary"
                  disabled={failedBusy !== null}
                  onPress={() => void onRetryFailed()}
                />
              </View>
            </View>
            <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
          </View>
        ) : null}

        <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
      </View>
    </>
  )
}
