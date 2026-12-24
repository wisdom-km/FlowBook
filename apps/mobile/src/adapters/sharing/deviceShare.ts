import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

export interface ShareAndPickPort {
  shareBytes(filename: string, mimeType: string, bytes: Uint8Array): Promise<void>;
  pickFileBytes(mimeTypes: readonly string[]): Promise<Uint8Array | null>;
}

function safeName(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? "flowbook.bin";
  const cleaned = base.replace(/[^\w.\-\u4e00-\u9fff]/g, "_");
  return cleaned.length === 0 ? "flowbook.bin" : cleaned;
}

export function createExpoShareAndPick(): ShareAndPickPort {
  return {
    async shareBytes(filename: string, mimeType: string, bytes: Uint8Array): Promise<void> {
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        throw new Error("ShareUnavailable");
      }
      const file = new File(Paths.cache, safeName(filename));
      const parent = file.parentDirectory;
      if (!parent.exists) {
        parent.create({ intermediates: true, idempotent: true });
      }
      if (!file.exists) {
        file.create();
      }
      file.writeSync(bytes);
      await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: safeName(filename) });
    },
    async pickFileBytes(mimeTypes: readonly string[]): Promise<Uint8Array | null> {
      const picked = await DocumentPicker.getDocumentAsync({
        type: mimeTypes.length === 0 ? ["*/*"] : [...mimeTypes],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || picked.assets.length === 0) {
        return null;
      }
      const uri = picked.assets[0]?.uri;
      if (uri === undefined) {
        return null;
      }
      return new File(uri).bytesSync();
    },
  };
}
