import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, TextInput, View } from 'nitro-ui-renderer'
import { Share } from 'nitro-ui-share'
import { AppText } from '../components/silver/app-text'
import { ConfirmDeleteModal } from '../components/modal/confirm-delete-modal'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { AddDocumentSheet } from '../components/document-vault/add-document-sheet'
import { DocumentListItem } from '../components/document-vault/document-list-item'
import { DocumentPreviewModal } from '../components/document-vault/document-preview-modal'
import { EditDocumentSheet } from '../components/document-vault/edit-document-sheet'
import { VaultHeroSkeleton, VaultSkeletonLoader } from '../components/document-vault/skeleton-loader'
import { HeroCard } from '../components/silver/hero-card'
import { PageAddButton } from '../components/silver/page-add'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { ErrorState } from '../components/silver/screen-state'
import { CONTENT_INSET, palette } from '../constants/palette'
import { haptic } from '../constants/motion'
import type { VaultDocumentInterface } from '../interface/document-vault'
import { deleteVaultDocument, getAllDocuments, getVaultDocumentData } from '../local/vault-service'
import { Directory, File, Paths } from '../platform/file-system'
import { goBack } from '../hooks/use-destination-nav'

// Pixel-exact port of mobile/components/document-vault/index.tsx onto nitro
// primitives; the add/edit sheets, preview modal, list item and skeletons
// are the shared components in components/document-vault/ (mobile-faithful
// ports). ScreenFrame carries mobile's explicit onBack/dock={false} (the
// pushed route is BARE in mobile — no PushedScreen wrapper, see App.tsx —
// so the back control comes from this prop, suppressed in tab mode by
// ScreenFrame). Functional fixes that do not alter visuals: load errors
// surface as the shared ErrorState retry plate (mobile swallows them into
// the empty state), mobile's Alert.alert cases (no in-app preview, can't
// save file) surface through ErrorModal, and a preview whose bytes fail to
// prepare opens the preview modal's distinct failed state (null uri)
// instead of conflating it with loading.

const PREVIEWABLE_MIME_TYPES = new Set(['application/pdf', 'text/html', 'application/xhtml+xml'])
const isPreviewable = (mimeType: string) => mimeType.startsWith('image/') || PREVIEWABLE_MIME_TYPES.has(mimeType)

function daysUntil(dateIso: string): number {
  const ms = new Date(dateIso).getTime() - Date.now()
  return Math.ceil(ms / (1000 * 60 * 60 * 24))
}

type FolderGroup = { folder: string; docs: VaultDocumentInterface[] }

// Same shape as mobile's grouping: folder is a freeform tag on each row,
// grouped client-side rather than a separate folders table.
function groupByFolder(docs: VaultDocumentInterface[]): { groups: FolderGroup[]; ungrouped: VaultDocumentInterface[] } {
  const map = new Map<string, VaultDocumentInterface[]>()
  const ungrouped: VaultDocumentInterface[] = []
  for (const doc of docs) {
    const folder = doc.folder?.trim()
    if (!folder) {
      ungrouped.push(doc)
      continue
    }
    const list = map.get(folder)
    if (list) list.push(doc)
    else map.set(folder, [doc])
  }
  const groups = Array.from(map.entries())
    .map(([folder, groupDocs]) => ({ folder, docs: groupDocs }))
    .sort((a, b) => a.folder.localeCompare(b.folder))
  return { groups, ungrouped }
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback
}

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready' }

type Viewing = { uri: string | null; mimeType: string | null } | null

export function VaultScreen() {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [documents, setDocuments] = useState<VaultDocumentInterface[]>([])
  const [query, setQuery] = useState('')
  const [searchNonce, setSearchNonce] = useState(0)
  const [modalVisible, setModalVisible] = useState(false)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [editingDoc, setEditingDoc] = useState<VaultDocumentInterface | null>(null)
  const [viewing, setViewing] = useState<Viewing>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const { error, isVisible, hideError, showError } = useErrorModal()

  const loadDocuments = useCallback(async (isCancelled: () => boolean = () => false) => {
    try {
      const docs = await getAllDocuments()
      if (isCancelled()) return
      setDocuments(docs)
      setState({ status: 'ready' })
    } catch (err) {
      if (!isCancelled()) setState({ status: 'error', message: errorMessage(err, 'Couldn’t load documents') })
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void loadDocuments(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [loadDocuments])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    void loadDocuments()
  }, [loadDocuments])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return documents
    return documents.filter((d) => d.name.toLowerCase().includes(q) || (d.note ?? '').toLowerCase().includes(q))
  }, [documents, query])

  // Grouping only makes sense while browsing — an active search shows flat matches.
  const { groups, ungrouped } = useMemo(
    () => (query.trim() ? { groups: [] as FolderGroup[], ungrouped: filtered } : groupByFolder(filtered)),
    [filtered, query],
  )

  // Scratch space for a document's bytes while previewing/downloading.
  const writeToScratchFile = useCallback(async (doc: VaultDocumentInterface) => {
    const full = await getVaultDocumentData(doc.id)
    if (!full) return null
    const dir = new Directory(Paths.cache, 'vault-document-view')
    await dir.create({ intermediates: true })
    const file = new File(dir, full.file_name)
    if (await file.exists()) await file.delete()
    await file.write(full.data)
    return { uri: file.uri, mimeType: full.mime_type }
  }, [])

  const handlePreview = useCallback(
    async (doc: VaultDocumentInterface) => {
      setBusyId(doc.id)
      try {
        const written = await writeToScratchFile(doc)
        if (!written) {
          // Distinct preview-failed state (the modal's failed message),
          // never conflated with loading or the no-preview case.
          setViewing({ uri: null, mimeType: null })
          return
        }
        if (isPreviewable(written.mimeType)) {
          setViewing({ uri: written.uri, mimeType: written.mimeType })
        } else {
          showError({ message: 'No in-app preview: this file type can’t be previewed in the app — use Download instead.' })
        }
      } catch (err) {
        haptic.error()
        setViewing({ uri: null, mimeType: null })
      } finally {
        setBusyId(null)
      }
    },
    [showError, writeToScratchFile],
  )

  const handleDownload = useCallback(
    async (doc: VaultDocumentInterface) => {
      setBusyId(doc.id)
      try {
        const written = await writeToScratchFile(doc)
        if (!written) {
          showError({ message: 'Couldn’t prepare this file for downloading.' })
          return
        }
        try {
          await Share.share({ url: written.uri, title: doc.file_name })
        } catch {
          showError({ message: 'Can’t save file: no app is available on this device to save this file.' })
        }
      } catch (err) {
        haptic.error()
        showError({ message: errorMessage(err, 'Couldn’t prepare this file for downloading.') })
      } finally {
        setBusyId(null)
      }
    },
    [showError, writeToScratchFile],
  )

  const handleDelete = useCallback(async () => {
    if (deletingId == null || deleting) return
    setDeleting(true)
    try {
      await deleteVaultDocument(deletingId)
      haptic.success()
      setDeletingId(null)
      await loadDocuments()
    } catch (err) {
      haptic.error()
      setDeletingId(null)
      showError({ message: errorMessage(err, 'Couldn’t delete document') })
    } finally {
      setDeleting(false)
    }
  }, [deleting, deletingId, loadDocuments, showError])

  const toggleFolder = (folder: string) => {
    haptic.select()
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(folder)) next.delete(folder)
      else next.add(folder)
      return next
    })
  }

  const allFoldersCollapsed = groups.length > 0 && groups.every((g) => collapsedFolders.has(g.folder))
  const toggleAllFolders = () => {
    haptic.select()
    setCollapsedFolders(allFoldersCollapsed ? new Set() : new Set(groups.map((g) => g.folder)))
  }

  const total = documents.length
  const soonest = useMemo(() => {
    let best: { doc: VaultDocumentInterface; days: number } | null = null
    for (const d of documents) {
      if (!d.expiry_date) continue
      const days = daysUntil(d.expiry_date)
      if (days < 0) continue
      if (!best || days < best.days) best = { doc: d, days }
    }
    return best
  }, [documents])
  const verdictLine = soonest
    ? `${soonest.doc.name} expires ${soonest.days === 0 ? 'today' : `in ${soonest.days} ${soonest.days === 1 ? 'day' : 'days'}`}.`
    : total === 0
      ? 'Nothing stored yet.'
      : 'None expiring.'

  const loading = state.status === 'loading'

  return (
    <View layout={{ flex: 1 }}>
      <ScreenFrame
        title="Document vault"
        onBack={() => goBack()}
        dock={false}
        right={<PageAddButton label="Add document" onPress={() => setModalVisible(true)} keepInTab />}
      >
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            {loading ? (
              <VaultHeroSkeleton />
            ) : (
              <HeroCard>
                <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink}>
                  Documents
                </AppText>
                <View layout={{ marginTop: 4 }}>
                  <VerdictFigure unit={null} amount={String(total)} />
                </View>
                <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 12 }} numberOfLines={2}>
                  {verdictLine}
                </AppText>
              </HeroCard>
            )}

            {/* Search field (real even while the list skeleton shows, as mobile). */}
            <View
              layout={{ marginTop: 24, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderWidth: 1 }}
              style={{ borderColor: palette.hairline, background: palette.plate, cornerRadius: 16 }}
            >
              <SilverIcon name="search" size={16} color={palette.inkSoft} />
              <TextInput
                key={`search-${searchNonce}`}
                placeholder="Search by name or note"
                layout={{ flex: 1 }}
                onTextChanged={(change) => setQuery(change.text)}
              />
              {query.length > 0 ? (
                <SearchClearButton
                  onPress={() => {
                    setQuery('')
                    setSearchNonce((n) => n + 1)
                  }}
                />
              ) : null}
            </View>

            {loading ? (
              <VaultSkeletonLoader />
            ) : state.status === 'error' ? (
              <View layout={{ marginTop: 24 }}>
                <ErrorState message={state.message} onRetry={retry} />
              </View>
            ) : filtered.length > 0 ? (
              <View layout={{ marginTop: 24 }}>
                <View layout={{ marginBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} numberOfLines={1} iosRenderer="core-text">
                    {query.trim() ? 'Matches' : 'Your documents'}
                  </AppText>
                  {groups.length > 0 ? (
                    <TextAction
                      label={allFoldersCollapsed ? 'Expand all' : 'Collapse all'}
                      color={palette.verdigrisLt}
                      onPress={toggleAllFolders}
                    />
                  ) : null}
                </View>

                {groups.map((group) => {
                  const isCollapsed = collapsedFolders.has(group.folder)
                  return (
                    <View key={group.folder} layout={{ marginBottom: 12 }}>
                      <Plate padded={false}>
                        <FolderHeader
                          folder={group.folder}
                          count={group.docs.length}
                          collapsed={isCollapsed}
                          onPress={() => toggleFolder(group.folder)}
                        />
                        {isCollapsed ? null : group.docs.map((doc) => (
                          <DocumentListItem
                            key={doc.id}
                            doc={doc}
                            isBusy={busyId === doc.id}
                            onPreview={() => void handlePreview(doc)}
                            onDownload={() => void handleDownload(doc)}
                            onEdit={() => setEditingDoc(doc)}
                            onDelete={() => setDeletingId(doc.id)}
                          />
                        ))}
                      </Plate>
                    </View>
                  )
                })}

                {ungrouped.length > 0 ? (
                  <Plate padded={false}>
                    {groups.length > 0 ? (
                      <View layout={{ minHeight: 52, justifyContent: 'center', paddingHorizontal: 18 }}>
                        <AppText color={palette.inkBright} fontWeight="semibold" fontSize={16} lineHeight={24} numberOfLines={1} iosRenderer="core-text">
                          Unfiled
                        </AppText>
                      </View>
                    ) : null}
                    {ungrouped.map((doc) => (
                      <DocumentListItem
                        key={doc.id}
                        doc={doc}
                        isBusy={busyId === doc.id}
                        onPreview={() => void handlePreview(doc)}
                        onDownload={() => void handleDownload(doc)}
                        onEdit={() => setEditingDoc(doc)}
                        onDelete={() => setDeletingId(doc.id)}
                      />
                    ))}
                  </Plate>
                ) : null}
              </View>
            ) : (
              <View layout={{ marginTop: 24 }}>
                <Plate>
                  <AppText color={palette.inkSoft} fontSize={14} lineHeight={20}>
                    {query ? 'No matches.' : 'No documents yet. Your IC, passport or insurance policies will appear here, stored on this device.'}
                  </AppText>
                  {!query ? (
                    <View layout={{ marginTop: 16 }}>
                      <SilverButton label="Add a document" variant="secondary" onPress={() => setModalVisible(true)} />
                    </View>
                  ) : null}
                </Plate>
              </View>
            )}
          </ScrollViewContent>
        </ScrollView>
      </ScreenFrame>

      <AddDocumentSheet visible={modalVisible} onClose={() => setModalVisible(false)} onSaved={() => void loadDocuments()} />
      <EditDocumentSheet
        visible={editingDoc != null}
        document={editingDoc}
        onClose={() => setEditingDoc(null)}
        onSaved={() => void loadDocuments()}
      />
      <ConfirmDeleteModal
        visible={deletingId != null}
        title="Delete this document?"
        description="This can't be undone."
        onCancel={() => setDeletingId(null)}
        onConfirm={() => void handleDelete()}
        isLoading={deleting}
      />
      <DocumentPreviewModal
        visible={viewing != null}
        uri={viewing?.uri ?? null}
        mimeType={viewing?.mimeType ?? null}
        onClose={() => setViewing(null)}
      />
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </View>
  )
}

/** 44px transparent hit box around the 18px clear icon (mobile hitSlop 12; visual size unchanged). */
function SearchClearButton({ onPress }: { onPress: () => void }) {
  const latest = useRef(onPress)
  latest.current = onPress
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current()
    return recognizer
  }, [])
  return (
    <View layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -12 }} gestureRecognizers={[tap]}>
      <SilverIcon name="close-circle" size={18} color={palette.inkSoft} />
    </View>
  )
}

/** Semibold text action with a 44px hit height (mobile's row action links). */
function TextAction({ label, color, disabled, onPress }: { label: string; color: string; disabled?: boolean; onPress: () => void }) {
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

function FolderHeader({
  folder,
  count,
  collapsed,
  onPress,
}: {
  folder: string
  count: number
  collapsed: boolean
  onPress: () => void
}) {
  const latest = useRef(onPress)
  latest.current = onPress
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current()
    return recognizer
  }, [])
  return (
    <View
      layout={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18 }}
      gestureRecognizers={[tap]}
    >
      <AppText color={palette.inkBright} fontWeight="semibold" fontSize={16} lineHeight={24} numberOfLines={1} iosRenderer="core-text">
        {folder}
      </AppText>
      <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
        {`${count} ${count === 1 ? 'document' : 'documents'}`}
      </AppText>
      <SilverIcon name={collapsed ? 'chevron-forward' : 'chevron-down'} size={16} color={palette.gold} />
    </View>
  )
}
