import { useEffect, useMemo, useRef, useState } from "react";
import { Image, ScrollView, ScrollViewContent, View } from "nitro-ui-renderer";
import { ImageLoader } from "nitro-ui-renderer/hybrids";
import { palette } from "../../constants/palette";
import { File } from "../../platform/file-system";
import { PdfViewer } from "../../platform/pdf-viewer";
import { WebView } from "../../platform/webview";
import { AppText } from "../silver/app-text";
import { IconButton } from "../silver/icon-button";
import { useBackInterceptor } from "../silver/sheet-host";

// Port of mobile/components/document-vault/preview-modal.tsx: full-screen
// preview (pt-14 close row over a rounded-t-[28px] hairline plate that runs
// to the bottom edge). Mobile-faithful structure kept, with the nitro
// fix: preview failure (missing URI, unreadable image bytes, unpreviewable
// type) is a distinct centered message, never conflated with loading.
// Port notes: PDFs render in the native PdfViewer, HTML in the native
// WebView (white ground, file:// only by construction — uri is a staged
// local file), images through an ImageLoader fed the file's bytes (the
// receipts-section pattern; no zoom gesture exists in the renderer, so
// the image sits centered in a scroll view as in mobile).
// Mount in a full-screen container after the content it covers.

const HTML_MIME_TYPES = new Set(["text/html", "application/xhtml+xml"]);

type Props = {
  visible: boolean;
  uri: string | null;
  mimeType: string | null;
  onClose: () => void;
};

type ImageState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; bytes: Uint8Array };

export function DocumentPreviewModal({ visible, uri, mimeType, onClose }: Props) {
  useBackInterceptor(visible, onClose);

  const isPdf = mimeType === "application/pdf";
  const isHtml = !!mimeType && HTML_MIME_TYPES.has(mimeType);
  const isImage = !!mimeType && mimeType.startsWith("image/");

  const [imageState, setImageState] = useState<ImageState>({ status: "loading" });
  // Keep the last decoded image bytes: reopening the same preview skips the
  // native read + base64 decode pass. Only one image is retained at a time.
  const cachedImage = useRef<{ uri: string; bytes: Uint8Array } | null>(null);

  // Drop the decoded copy when the preview closes: a later edit/replace can rewrite
  // the staged file at the same URI, so only reuse it while this preview stays open.
  useEffect(() => {
    if (!visible) cachedImage.current = null;
  }, [visible]);

  useEffect(() => {
    if (!visible || !isImage || !uri) return;
    if (cachedImage.current?.uri === uri) {
      setImageState({ status: "ready", bytes: cachedImage.current.bytes });
      return;
    }
    let cancelled = false;
    setImageState({ status: "loading" });
    void (async () => {
      try {
        const bytes = await new File(uri).bytes();
        if (cancelled) return;
        if (bytes.byteLength > 0) {
          cachedImage.current = { uri, bytes };
          setImageState({ status: "ready", bytes });
        } else {
          setImageState({ status: "failed" });
        }
      } catch {
        if (!cancelled) setImageState({ status: "failed" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, isImage, uri]);

  const imageLoader = useMemo(
    () =>
      imageState.status === "ready"
        ? new ImageLoader(async () => {
            const bytes = imageState.bytes;
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          })
        : null,
    [imageState],
  );

  if (!visible) return null;

  return (
    <View
      layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      style={{ background: palette.ground }}
    >
      <View
        layout={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-end",
          paddingHorizontal: 20,
          paddingBottom: 12,
          paddingTop: 56,
        }}
        style={{ background: palette.ground }}
      >
        <IconButton icon="close" label="Close preview" onPress={onClose} />
      </View>
      <View
        layout={{ marginHorizontal: 12, flex: 1, overflow: "hidden", borderWidth: 1 }}
        style={{
          background: palette.plate,
          borderColor: palette.hairline,
          cornerRadius: 28,
          maskedCorners: ["topLeft", "topRight"],
        }}
      >
        {isPdf ? (
          uri ? (
            <PdfViewer uri={uri} layout={{ flex: 1 }} />
          ) : (
            <PreviewFailed />
          )
        ) : isHtml ? (
          uri ? (
            <View layout={{ flex: 1 }} style={{ background: "#ffffff" }}>
              <WebView url={uri} layout={{ flex: 1 }} />
            </View>
          ) : (
            <PreviewFailed />
          )
        ) : isImage ? (
          imageState.status === "loading" ? (
            <PreviewLoading />
          ) : imageState.status === "failed" || !imageLoader ? (
            <PreviewFailed />
          ) : (
            <ScrollView layout={{ flex: 1 }}>
              <ScrollViewContent layout={{ flexGrow: 1, justifyContent: "center", alignItems: "center" }}>
                <Image
                  image={imageLoader}
                  resizeMode="contain"
                  recyclingKey={uri ?? "preview"}
                  layout={{ width: "100%", height: "100%" }}
                />
              </ScrollViewContent>
            </ScrollView>
          )
        ) : (
          <PreviewFailed />
        )}
      </View>
    </View>
  );
}

function PreviewLoading() {
  return (
    <View layout={{ flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24 }}>
      <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
        Loading preview…
      </AppText>
    </View>
  );
}

function PreviewFailed() {
  return (
    <View layout={{ flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24 }}>
      <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} textAlign="center" numberOfLines={3}>
        This file type can&apos;t be previewed in the app — use Download instead.
      </AppText>
    </View>
  );
}
