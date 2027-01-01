export interface FlowPdfNative {
  getPageCount(uri: string): Promise<number>;
  renderPageToJpegBase64(uri: string, pageNumber: number): Promise<string>;
}

export function lookupPdfModule(module: unknown): FlowPdfNative | null {
  if (typeof module !== "object" || module === null) {
    return null;
  }
  const candidate = module as { getPageCount?: unknown; renderPageToJpegBase64?: unknown };
  if (typeof candidate.getPageCount !== "function" || typeof candidate.renderPageToJpegBase64 !== "function") {
    return null;
  }
  return candidate as FlowPdfNative;
}

export function readPdfModule(load: () => unknown): FlowPdfNative | null {
  try {
    return lookupPdfModule(load());
  } catch {
    return null;
  }
}
