export interface PickedPhoto {
  readonly uri: string;
  readonly mimeType: string;
  readonly base64: string;
}

export interface PickedPdf {
  readonly uri: string;
  readonly name: string;
}

export interface ReceiptPickerPort {
  pickPhotos(): Promise<readonly PickedPhoto[]>;
  takePhoto(): Promise<PickedPhoto | null>;
  pickPdf(): Promise<PickedPdf | null>;
}

export class CameraPermissionDenied extends Error {
  constructor(message = "没有相机权限。") {
    super(message);
    this.name = "CameraPermissionDenied";
  }
}

interface PickedAsset {
  readonly uri?: string;
  readonly mimeType?: string | null;
  readonly base64?: string | null;
}

interface PickerResult {
  readonly canceled: boolean;
  readonly assets?: readonly PickedAsset[];
}

interface ImagePickerModule {
  requestMediaLibraryPermissionsAsync(): Promise<{ granted: boolean }>;
  requestCameraPermissionsAsync(): Promise<{ granted: boolean }>;
  launchImageLibraryAsync(options: {
    mediaTypes: ["images"];
    allowsMultipleSelection: boolean;
    selectionLimit: number;
    quality: number;
    base64: boolean;
  }): Promise<PickerResult>;
  launchCameraAsync(options: {
    mediaTypes: ["images"];
    quality: number;
    base64: boolean;
  }): Promise<PickerResult>;
}

interface DocumentPickerModule {
  getDocumentAsync(options: {
    type: ["application/pdf"];
    copyToCacheDirectory: boolean;
    multiple: false;
  }): Promise<{ canceled: boolean; assets: readonly { uri: string; name: string }[] }>;
}

function photoOf(asset: PickedAsset | undefined): PickedPhoto {
  if (asset === undefined || typeof asset.base64 !== "string" || asset.base64.length === 0 || typeof asset.uri !== "string" || !asset.uri.trim()) {
    throw new Error("invalid_image");
  }
  const mimeType = typeof asset.mimeType === "string" && asset.mimeType.length > 0 ? asset.mimeType : "image/jpeg";
  return { uri: asset.uri, mimeType, base64: asset.base64 };
}

async function imagePicker(): Promise<ImagePickerModule> {
  return (await import("expo-image-picker")) as ImagePickerModule;
}

export function createReceiptPicker(): ReceiptPickerPort {
  return {
    async pickPhotos(): Promise<readonly PickedPhoto[]> {
      const picker = await imagePicker();
      const permission = await picker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        throw Object.assign(new Error("album_denied"), { name: "AlbumDenied" });
      }
      const picked = await picker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: 5,
        quality: 0.75,
        base64: true,
      });
      if (picked.canceled) {
        return [];
      }
      const photos: PickedPhoto[] = [];
      for (const asset of picked.assets ?? []) {
        const photo = photoOf(asset);
        if (photo !== null) {
          photos.push(photo);
        }
      }
      if (!photos.length) throw new Error("empty_selection");
      return photos;
    },
    async takePhoto(): Promise<PickedPhoto | null> {
      const picker = await imagePicker();
      const permission = await picker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        throw new CameraPermissionDenied("没有相机权限。");
      }
      const picked = await picker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.75,
        base64: true,
      });
      if (picked.canceled) {
        return null;
      }
      return photoOf(picked.assets?.[0]);
    },
    async pickPdf(): Promise<PickedPdf | null> {
      const picker = (await import("expo-document-picker")) as DocumentPickerModule;
      const picked = await picker.getDocumentAsync({
        type: ["application/pdf"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || picked.assets.length === 0) {
        return null;
      }
      const asset = picked.assets[0];
      if (asset === undefined) {
        return null;
      }
      return { uri: asset.uri, name: asset.name };
    },
  };
}
