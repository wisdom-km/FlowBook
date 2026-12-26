import { NativeModules, Platform } from "react-native";
import { REASON, domainError, err, ok, type DomainError, type PdfPagePort, type Result } from "@flowbook/core";

interface FlowPdfNative {
  getPageCount(uri: string): Promise<number>;
  renderPageToJpegBase64(uri: string, pageNumber: number): Promise<string>;
}

function nativeModule(): FlowPdfNative | null {
  if (Platform.OS !== "android") {
    return null;
  }
  const module = NativeModules.FlowPdfModule as FlowPdfNative | undefined;
  if (module === undefined || typeof module.getPageCount !== "function" || typeof module.renderPageToJpegBase64 !== "function") {
    return null;
  }
  return module;
}

function unavailable(): DomainError {
  return domainError(REASON.gatewayFailed, "这台设备没有 PDF 渲染模块，没有改原文件。");
}

function decodeBase64(value: string): Uint8Array {
  const binary = globalThis.atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function createAndroidPdfAdapter(): PdfPagePort {
  return {
    async getPageCount(relPath: string): Promise<Result<number, DomainError>> {
      const pdf = nativeModule();
      if (pdf === null) {
        return err(unavailable());
      }
      try {
        const count = await pdf.getPageCount(relPath);
        if (!Number.isSafeInteger(count) || count < 0) {
          return err(domainError(REASON.pageSelectionRejected, "页数不是整数。"));
        }
        return ok(count);
      } catch {
        return err(domainError(REASON.gatewayFailed, "PDF 页数读取失败，没有改原文件。"));
      }
    },
    async renderPageToJpeg(relPath: string, pageNumber: number): Promise<Result<Uint8Array, DomainError>> {
      const pdf = nativeModule();
      if (pdf === null) {
        return err(unavailable());
      }
      try {
        const encoded = await pdf.renderPageToJpegBase64(relPath, pageNumber);
        if (typeof encoded !== "string" || encoded.length === 0) {
          return err(domainError(REASON.gatewayFailed, "这一页没有渲染出来。"));
        }
        return ok(decodeBase64(encoded));
      } catch {
        return err(domainError(REASON.gatewayFailed, "PDF 选页渲染失败，没有改原文件。"));
      }
    },
  };
}
