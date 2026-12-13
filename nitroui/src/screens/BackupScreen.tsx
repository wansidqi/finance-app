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
import { backupNow, listAvailableBackups } from '../services/backup'
import { connectGoogleDrive, disconnectGoogleDrive, isGoogleDriveConnected } from '../services/google-drive-client'

// Real Backup & Restore screen (pilot): Drive connection status, last-backup
// info, manual "Back up now", read-only list of available Drive backups, and
// the automatic-backup toggle. No navigation here: the parent (App.tsx)
// wires routes.
// TODO(real port): restore flow (needs a destructive confirm modal before
// calling restoreFromBackup — rows below are intentionally read-only),
// encryption toggle + recovery-key view/import (getEncryptionRecoveryKey /
// importEncryptionRecoveryKey), server-backup download/share.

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

  const settings = state.status === 'ready' ? state.settings : null
  const isConnected = connected || settings?.google_account_email != null

  return (
    <ScreenFrame title="Backup & restore" dock={false}>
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
            {/* TODO: restore needs a destructive confirm modal (restoreFromBackup) — rows are read-only until then. */}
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
                backups.map((b, i) => (
                  <View key={b.driveFileId}>
                    {i > 0 ? <View layout={{ height: 1, marginHorizontal: 2 }} style={{ background: palette.hairlineSoft }} /> : null}
                    <View layout={{ paddingVertical: 10 }}>
                      <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                        {b.filename}
                      </Text>
                      <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                        {`${formatDateTime(b.createdAt)} · ${formatSize(b.sizeBytes)}`}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </Plate>

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 24, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
              Settings
            </Text>
            <SwitchRow
              title="Automatic backup"
              description="Once a day, best effort, when connected"
              value={state.settings.auto_backup_enabled}
              disabled={!isConnected || busy}
              onValueChange={(v) => void handleToggleAutoBackup(v)}
            />
            <Text color={palette.inkFaint} fontSize={12} layout={{ marginTop: 12 }} numberOfLines={2}>
              Only the latest backup is kept; each new backup replaces the previous one.
            </Text>
          </ScrollViewContent>
        </ScrollView>
      )}
    </ScreenFrame>
  )
}
