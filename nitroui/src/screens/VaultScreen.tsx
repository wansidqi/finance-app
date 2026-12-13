import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Image, List, ListDataSource, TapGestureRecognizer, Text, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { ImageLoader } from 'nitro-ui-renderer/hybrids'
import { EditDocumentSheet } from '../components/document-vault/edit-document-sheet'
import { ConfirmDeleteModal } from '../components/modal/confirm-delete-modal'
import { IconButton } from '../components/silver/icon-button'
import { Plate } from '../components/silver/plate'
import { SilverButton } from '../components/silver/silver-button'
import { haptic } from '../constants/motion'
import { palette } from '../constants/palette'
import type { VaultDocumentInterface } from '../interface/document-vault'
import { addVaultDocument, deleteVaultDocument, getAllDocuments, getVaultDocumentData } from '../local/vault-service'
import { getDocumentAsync } from '../platform/document-picker'
import { Directory, File, Paths } from '../platform/file-system'
import { PdfViewer } from '../platform/pdf-viewer'
import { WebView } from '../platform/webview'
import { fontDisplay } from '../theme/fonts'

// Read-only Document Vault (pilot): metadata list grouped by folder, with
// an in-screen detail panel on tap. Rendering follows TransactionsScreen:
// `List` (native recycled cells via ListDataSource) because documents are
// an unbounded collection; ScrollView would keep every row in the tree.
// No navigation here: the parent (App.tsx) wires routes.
// File preview: PDFs render in the native PdfViewer and web pages in the
// native WebView (bytes are written to a cache file first, below); images
// render through a renderer ImageLoader fed the document bytes (the
// receipts-section pattern).
// Add: "Add document" picks a file (app-documentpicker), reads its bytes
// and stores it via addVaultDocument — the document is named after the
// file stem (no name/folder/note form yet). Edit/delete live in the detail
// panel (EditDocumentSheet / ConfirmDeleteModal). Bundled fonts live in
// src/theme/fonts; only the screen title uses one so far.

type HeaderRowData = { title: string; countLabel: string }

type DocumentRowData = {
  id: number
  title: string
  subtitle: string
  sizeLabel: string
}

type Rows = { header: HeaderRowData; document: DocumentRowData }

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      header: (before, after) =>
        before.data.title === after.data.title && before.data.countLabel === after.data.countLabel,
      document: (before, after) =>
        before.data.id === after.data.id &&
        before.data.title === after.data.title &&
        before.data.subtitle === after.data.subtitle &&
        before.data.sizeLabel === after.data.sizeLabel,
    },
  })
}

// The vault interface has no category field (the legacy `category` DB
// column is hardcoded to 'document' in vault-service) — the category label
// shown here is the file-type label derived from mime_type, mirroring
// mobile/components/document-vault.
function categoryLabel(mimeType: string): string {
  if (mimeType === 'application/pdf') return 'PDF'
  if (mimeType.startsWith('image/')) return 'Image'
  if (mimeType === 'text/html' || mimeType === 'application/xhtml+xml') return 'Web page'
  return 'File'
}

// Mirrors mobile's formatSize.
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `YYYY-MM-DD` (the stored shape) formatted from its parts, so no timezone shift; anything else falls back to Date parsing. */
function formatDatePart(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (match) {
    const month = MONTHS[Number(match[2]) - 1]
    return month ? `${Number(match[3])} ${month} ${match[1]}` : iso
  }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

function todayIsoLocal(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function expiryLabel(doc: VaultDocumentInterface): string | null {
  if (!doc.expiry_date) return null
  const part = doc.expiry_date.slice(0, 10)
  const verb = /^\d{4}-\d{2}-\d{2}$/.test(part) && part < todayIsoLocal() ? 'Expired' : 'Expires'
  return `${verb} ${formatDatePart(doc.expiry_date)}`
}

function toRow(doc: VaultDocumentInterface): DocumentRowData {
  const subtitleParts = [categoryLabel(doc.mime_type)]
  const expiry = expiryLabel(doc)
  if (expiry) subtitleParts.push(expiry)
  return {
    id: doc.id,
    title: doc.name,
    subtitle: subtitleParts.join(' · '),
    sizeLabel: formatSize(doc.size_bytes),
  }
}

// Same shape as mobile's grouping: folder is a freeform tag on each row,
// grouped client-side; untagged documents collect under "Unfiled".
function groupByFolder(docs: VaultDocumentInterface[]): {
  groups: { folder: string; docs: VaultDocumentInterface[] }[]
  ungrouped: VaultDocumentInterface[]
} {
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

function collectionLabel(count: number): string {
  return `${count} ${count === 1 ? 'document' : 'documents'}`
}

/**
 * Tappable document cell. List has no selection callback, so — like
 * IconButton/SilverButton — tap is a TapGestureRecognizer on the cell View,
 * reading the latest id/callback through a ref for recycled cells.
 */
function DocumentRow({
  data,
  selected,
  onSelect,
}: {
  data: DocumentRowData
  selected: boolean
  onSelect: (id: number) => void
}) {
  const latest = useRef({ id: data.id, onSelect })
  latest.current = { id: data.id, onSelect }

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      haptic.select()
      latest.current.onSelect(latest.current.id)
    }
    return recognizer
  }, [])

  return (
    <View
      layout={{ flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8 }}
      style={{
        background: palette.plate,
        borderColor: selected ? palette.gold : palette.hairlineSoft,
        cornerRadius: 12,
      }}
      gestureRecognizers={[tap]}
    >
      <View layout={{ flex: 1 }}>
        <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {data.title}
        </Text>
        <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {data.subtitle}
        </Text>
      </View>
      <Text color={palette.inkFaint} fontSize={12} layout={{ marginLeft: 12 }} numberOfLines={1} iosRenderer="core-text">
        {data.sizeLabel}
      </Text>
      <Text color={palette.gold} fontSize={15} fontWeight="semibold" layout={{ marginLeft: 8 }} numberOfLines={1} iosRenderer="core-text">
        {selected ? '‹' : '›'}
      </Text>
    </View>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View layout={{ flexDirection: 'row', paddingVertical: 4 }}>
      <Text color={palette.inkFaint} fontSize={12} layout={{ width: 72 }} numberOfLines={1} iosRenderer="core-text">
        {label}
      </Text>
      <Text color={palette.ink} fontSize={13} layout={{ flex: 1 }} numberOfLines={4}>
        {value}
      </Text>
    </View>
  )
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number }

export function VaultScreen() {
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [documents, setDocuments] = useState<VaultDocumentInterface[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  // Cache-file URI of the selected PDF's bytes, for the native PdfViewer.
  const [pdfUri, setPdfUri] = useState<string | null>(null)
  // Cache-file URI of the selected HTML document's bytes, for the WebView.
  const [htmlUri, setHtmlUri] = useState<string | null>(null)
  // Bytes of the selected image, for the renderer Image preview below.
  const [imageBytes, setImageBytes] = useState<Uint8Array | null>(null)
  const [addBusy, setAddBusy] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [editVisible, setEditVisible] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // Stable toggle: tapping the selected row again closes the detail panel.
  const handleSelect = useCallback((id: number) => {
    setSelectedId((prev) => (prev === id ? null : id))
  }, [])

  // Recreated when selection changes so recycled cells rebind their
  // selected border/chevron (ListCell memoizes on renderer identity).
  const renderers = useMemo<ListRenderers<Rows>>(
    () => ({
      header: ({ item }) => {
        const d = item.data
        return (
          <View layout={{ flexDirection: 'row', alignItems: 'baseline', paddingHorizontal: 2, paddingTop: 10, paddingBottom: 6 }}>
            <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {d.title}
            </Text>
            <Text color={palette.inkFaint} fontSize={12} layout={{ marginLeft: 8 }} numberOfLines={1} iosRenderer="core-text">
              {d.countLabel}
            </Text>
          </View>
        )
      },
      document: ({ item }) => (
        <DocumentRow data={item.data} selected={item.data.id === selectedId} onSelect={handleSelect} />
      ),
    }),
    [selectedId, handleSelect],
  )

  const loadDocuments = useCallback(
    async (isCancelled: () => boolean = () => false) => {
      try {
        // getAllDocuments() returns metadata only (newest first), never the
        // file bytes — those load separately via getVaultDocumentData.
        const docs = await getAllDocuments()
        if (isCancelled()) return
        const { groups, ungrouped } = groupByFolder(docs)
        const entries: ListItem<Rows>[] = []
        for (const group of groups) {
          entries.push({
            type: 'header',
            key: `folder-${group.folder}`,
            data: { title: group.folder, countLabel: collectionLabel(group.docs.length) },
            height: 36,
          })
          for (const doc of group.docs) {
            entries.push({ type: 'document', key: String(doc.id), data: toRow(doc), height: 62 })
          }
        }
        if (ungrouped.length > 0) {
          if (groups.length > 0) {
            entries.push({
              type: 'header',
              key: 'folder-unfiled',
              data: { title: 'Unfiled', countLabel: collectionLabel(ungrouped.length) },
              height: 36,
            })
          }
          for (const doc of ungrouped) {
            entries.push({ type: 'document', key: String(doc.id), data: toRow(doc), height: 62 })
          }
        }
        if (isCancelled()) return
        dataSource.replaceData(entries)
        setDocuments(docs)
        setState({ status: 'ready', count: docs.length })
      } catch (err) {
        if (!isCancelled()) {
          setState({
            status: 'error',
            message: err instanceof Error ? err.message : String(err),
          })
        }
      }
    },
    [dataSource],
  )

  useEffect(() => {
    let cancelled = false
    void loadDocuments(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [loadDocuments])

  // Pick a file, read its (cache-copied) bytes, store it in the vault and
  // reload the list. Cancelling the picker is a no-op; failures show
  // inline under the button. The document takes the file's stem as its
  // name — there is no name/folder form on this screen yet.
  const handleAddDocument = useCallback(async () => {
    if (addBusy) return
    setAddBusy(true)
    setAddError(null)
    try {
      const result = await getDocumentAsync({ type: '*/*' })
      if (result.canceled || !result.assets[0]) return
      const asset = result.assets[0]
      const bytes = await new File(asset.uri).bytes()
      const stem = asset.name.replace(/\.[^.]*$/, '').trim()
      await addVaultDocument({
        name: stem || 'Document',
        file_name: asset.name,
        mime_type: asset.mimeType ?? 'application/octet-stream',
        bytes,
      })
      await loadDocuments()
    } catch (err) {
      setAddError(err instanceof Error ? err.message : String(err))
    } finally {
      setAddBusy(false)
    }
  }, [addBusy, loadDocuments])

  const selected = selectedId != null ? documents.find((d) => d.id === selectedId) ?? null : null
  const expiry = selected ? expiryLabel(selected) : null
  const isPdf = selected?.mime_type === 'application/pdf'
  const isHtml =
    selected?.mime_type === 'text/html' ||
    selected?.mime_type === 'application/xhtml+xml' ||
    selected?.mime_type === 'application/xhtml'
  const isImage = !!selected && selected.mime_type.startsWith('image/')

  // Image preview, following src/components/transactions/receipts-section.tsx:
  // the document bytes come from getVaultDocumentData and are handed to a
  // renderer ImageLoader as an ArrayBuffer. Unlike receipts (which builds
  // the loader lazily), the bytes are loaded into state first so the panel
  // can show a "Loading preview…" placeholder meanwhile.
  const imageLoader = useMemo(
    () =>
      imageBytes
        ? new ImageLoader(async () => {
            const bytes = imageBytes
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
          })
        : null,
    [imageBytes],
  )

  // PdfViewer needs a file path but vault bytes live in SQLite: write the
  // selected PDF to a cache file, then show the viewer. Best-effort — on
  // any failure pdfUri stays null and the detail panel shows the note.
  const selectedPdfId = isPdf ? selected.id : null
  useEffect(() => {
    setPdfUri(null)
    if (selectedPdfId == null) return
    let cancelled = false
    ;(async () => {
      try {
        const data = await getVaultDocumentData(selectedPdfId)
        if (cancelled || !data) return
        const dir = new Directory(Paths.cache, 'vault-preview')
        await dir.create({ intermediates: true })
        const file = new File(dir, `document-${selectedPdfId}.pdf`)
        await file.write(data.data)
        if (!cancelled) setPdfUri(file.uri)
      } catch {
        if (!cancelled) setPdfUri(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedPdfId])

  // WebView needs a file path too: stage the selected HTML document to a
  // cache .html file (same vault-preview dir as the PDF staging), then show
  // it via its file:// URI. Best-effort, like the PDF staging above.
  const selectedHtmlId = isHtml ? selected.id : null
  useEffect(() => {
    setHtmlUri(null)
    if (selectedHtmlId == null) return
    let cancelled = false
    ;(async () => {
      try {
        const data = await getVaultDocumentData(selectedHtmlId)
        if (cancelled || !data) return
        const dir = new Directory(Paths.cache, 'vault-preview')
        await dir.create({ intermediates: true })
        const file = new File(dir, `document-${selectedHtmlId}.html`)
        await file.write(data.data)
        if (!cancelled) setHtmlUri(file.uri)
      } catch {
        if (!cancelled) setHtmlUri(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedHtmlId])

  const selectedImageId = isImage ? selected.id : null
  useEffect(() => {
    setImageBytes(null)
    if (selectedImageId == null) return
    let cancelled = false
    ;(async () => {
      try {
        const data = await getVaultDocumentData(selectedImageId)
        if (cancelled || !data) return
        setImageBytes(data.data)
      } catch {
        if (!cancelled) setImageBytes(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedImageId])

  const handleDeleteDocument = useCallback(async () => {
    if (selectedId == null || deleting) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteVaultDocument(selectedId)
      haptic.success()
      setConfirmingDelete(false)
      setSelectedId(null)
      await loadDocuments()
    } catch (err) {
      haptic.error()
      setConfirmingDelete(false)
      setDeleteError(err instanceof Error ? err.message : String(err))
    } finally {
      setDeleting(false)
    }
  }, [selectedId, deleting, loadDocuments])

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <Text color={palette.inkBright} font={fontDisplay} fontSize={26} numberOfLines={1} iosRenderer="core-text">
          Document vault
        </Text>
        {state.status === 'ready' ? (
          <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
            {collectionLabel(state.count)}
          </Text>
        ) : null}
        <View layout={{ marginTop: 12 }}>
          <SilverButton
            label="Add document"
            variant="primary"
            full
            accessibilityLabel="Add document"
            disabled={state.status === 'loading'}
            loading={addBusy}
            onPress={() => void handleAddDocument()}
          />
        </View>
        {addError ? (
          <View layout={{ marginTop: 8 }}>
            <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
              Couldn’t add document
            </Text>
            <Text color={palette.inkSoft} layout={{ marginTop: 2 }} numberOfLines={4}>
              {addError}
            </Text>
          </View>
        ) : null}
      </View>

      {selected ? (
        <View layout={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <Plate layout={{ marginBottom: 4 }}>
            <View layout={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              <View layout={{ flex: 1 }}>
                <Text color={palette.inkBright} fontSize={16} fontWeight="semibold" numberOfLines={2} ellipsizeMode="tail">
                  {selected.name}
                </Text>
              </View>
              <IconButton icon="close" label="Close details" onPress={() => setSelectedId(null)} />
            </View>
            {isPdf && pdfUri ? <PdfViewer uri={pdfUri} layout={{ height: 320, marginBottom: 8 }} /> : null}
            {isHtml && htmlUri ? <WebView url={htmlUri} layout={{ height: 320, marginBottom: 8 }} /> : null}
            {isImage && imageLoader ? (
              <Image
                image={imageLoader}
                resizeMode="contain"
                recyclingKey={String(selected.id)}
                layout={{ width: '100%', height: 220, marginBottom: 8 }}
              />
            ) : null}
            <DetailRow label="Category" value={categoryLabel(selected.mime_type)} />
            <DetailRow label="Folder" value={selected.folder?.trim() ? selected.folder.trim() : 'Unfiled'} />
            <DetailRow label="File" value={selected.file_name} />
            <DetailRow label="Size" value={formatSize(selected.size_bytes)} />
            <DetailRow label="Expiry" value={expiry ?? '—'} />
            <DetailRow label="Note" value={selected.note?.trim() ? selected.note.trim() : '—'} />
            {!(isImage && imageLoader) && !(isHtml && htmlUri) ? (
              <Text color={palette.inkFaint} fontSize={11} layout={{ marginTop: 6 }} numberOfLines={2}>
                {isPdf
                  ? pdfUri
                    ? 'Tap and scroll to read the pages.'
                    : 'Loading preview…'
                  : isHtml
                    ? 'Loading preview…'
                    : isImage
                      ? 'Loading preview…'
                      : 'Preview unavailable — file viewer coming soon.'}
              </Text>
            ) : null}
            {deleteError ? (
              <Text color={palette.ember} fontSize={12} layout={{ marginTop: 6 }} numberOfLines={3}>
                Couldn’t delete document: {deleteError}
              </Text>
            ) : null}
            <View layout={{ gap: 8, marginTop: 12 }}>
              <SilverButton
                label="Edit document"
                variant="secondary"
                full
                accessibilityLabel="Edit document"
                disabled={deleting}
                onPress={() => {
                  setDeleteError(null)
                  setEditVisible(true)
                }}
              />
              <SilverButton
                label="Delete document"
                variant="danger"
                full
                accessibilityLabel="Delete document"
                disabled={deleting}
                loading={deleting}
                onPress={() => {
                  setDeleteError(null)
                  setConfirmingDelete(true)
                }}
              />
            </View>
          </Plate>
        </View>
      ) : null}

      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading documents…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load documents</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.count === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No documents yet</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>Your IC, passport or insurance policies will appear here once added.</Text>
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={62}
          contentPadding={{ top: 8, right: 20, bottom: 24, left: 20 }}
          layout={{ flex: 1 }}
        />
      )}

      <EditDocumentSheet
        visible={editVisible}
        document={selected}
        onClose={() => setEditVisible(false)}
        onSaved={() => void loadDocuments()}
      />
      <ConfirmDeleteModal
        visible={confirmingDelete}
        title="Delete this document?"
        description={`“${selected?.name ?? ''}” will be removed. This can't be undone.`}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={() => void handleDeleteDocument()}
        isLoading={deleting}
      />
    </View>
  )
}
