const VISION_NOT_READY = "还没有配置识图模型，请先到「设置 → 识图模型」填写后再试。";

export function visibleAttachStatus(status: string | null, modelReady: boolean, noVision = status === VISION_NOT_READY): string | null {
  if (modelReady && noVision) {
    return null;
  }
  return status;
}

export type AttachBackEffect = "close-pdf" | "close-tray" | "passthrough";

export function decideAttachBack(state: { readonly pdfOpen: boolean; readonly trayOpen: boolean }): AttachBackEffect {
  if (state.pdfOpen) {
    return "close-pdf";
  }
  if (state.trayOpen) {
    return "close-tray";
  }
  return "passthrough";
}
