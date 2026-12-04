import { IconButton } from "@/components/silver/icon-button";
import { palette } from "@/constants/palette";
import { Image } from "expo-image";
import { Modal, ScrollView, View } from "react-native";
import Pdf from "react-native-pdf";
import WebView from "react-native-webview";

const HTML_MIME_TYPES = new Set(["text/html", "application/xhtml+xml"]);

type Props = {
  visible: boolean;
  uri: string | null;
  mimeType: string | null;
  onClose: () => void;
};

/** Full-screen preview for a local file — images get a zoomable viewer, PDFs render in-app via react-native-pdf. Shared between the pre-save review step (add-document-modal.tsx) and already-saved documents (index.tsx). */
export function DocumentPreviewModal({ visible, uri, mimeType, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 bg-ground">
        <View className="flex-row items-center justify-end bg-ground px-5 pb-3 pt-14">
          <IconButton icon="close" label="Close preview" onPress={onClose} />
        </View>
        <View
          className="mx-3 flex-1 overflow-hidden rounded-t-[28px] border border-b-0 bg-plate"
          style={{ borderColor: palette.hairline }}
        >
          {mimeType === "application/pdf" ? (
            <Pdf
              source={{ uri: uri ?? "" }}
              fitPolicy={0}
              style={{ flex: 1, backgroundColor: "transparent" }}
            />
          ) : mimeType && HTML_MIME_TYPES.has(mimeType) ? (
            <View className="flex-1 bg-white">
              <WebView
                source={{ uri: uri ?? "" }}
                style={{ flex: 1 }}
                originWhitelist={["file://*"]}
                allowFileAccess
                allowingReadAccessToURL={uri ?? undefined}
              />
            </View>
          ) : (
            <ScrollView
              className="flex-1"
              contentContainerStyle={{ flexGrow: 1, justifyContent: "center", alignItems: "center" }}
              maximumZoomScale={4}
              minimumZoomScale={1}
              centerContent
            >
              {uri && <Image source={{ uri }} style={{ width: "100%", height: "100%" }} contentFit="contain" />}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}
