import { useEffect, useRef, useState } from "react";
import { Alert, BackHandler, Keyboard } from "react-native";
import type { AppController } from "../../composition/appController";
import type { PdfCanceled, PdfScanResult, PhotoScanResult, ScanCanceled } from "../../composition/receiptScanOps";
import { decideAttachBack, visibleAttachStatus } from "./attachBack";

interface PdfPick {
  readonly token: string;
  readonly uri: string;
  readonly name: string;
  readonly totalPages: number;
  readonly suggestedPages: readonly number[];
}

interface UseHomeAttachInput {
  readonly controller: AppController;
  readonly onChange: () => void;
  readonly onOpenCard: (cardId: string) => void;
  readonly onOpenImport: () => void;
}

function isCanceled(result: PhotoScanResult | PdfScanResult): result is ScanCanceled | PdfCanceled {
  return result.ok && "canceled" in result && result.canceled === true;
}

export function useHomeAttach(input: UseHomeAttachInput) {
  const active = useRef(false);
  const noVision = useRef(false);
  useEffect(() => () => { active.current = false; input.controller.cancelReceiptScan(); }, [input.controller]);
  const [trayOpen, setTrayOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [pdf, setPdf] = useState<PdfPick | null>(null);
  const [selected, setSelected] = useState<readonly number[]>([]);

  const finish = (result: PhotoScanResult | PdfScanResult): void => {
    if (!active.current) return;
    active.current = false;
    if (!result.ok) {
      if (result.reasonCode === "context_changed") setPdf(null);
      noVision.current = result.reasonCode === "no_vision";
      setStatus(result.message);
      return;
    }
    if (isCanceled(result)) {
      setStatus(null);
      return;
    }
    if ("needsSelection" in result && result.needsSelection) {
      setPdf({ token: result.token, uri: result.uri, name: result.name, totalPages: result.totalPages, suggestedPages: result.suggestedPages });
      setSelected(result.suggestedPages);
      setStatus(null);
      return;
    }
    setPdf(null);
    input.onChange();
    if (!result.isCurrent() || result.workspaceId !== input.controller.currentWorkspace()?.id) {
      setStatus("识别结果留在原来的账本，没有打开当前账本的确认卡。");
      return;
    }
    setStatus(null);
    if (result.openCardId !== null) {
      input.onOpenCard(result.openCardId);
    }
  };

  const run = (task: () => Promise<PhotoScanResult | PdfScanResult>): void => {
    if (active.current) return;
    active.current = true;
    noVision.current = false;
    setTrayOpen(false);
    setStatus("正在识别票据…");
    void task().then(finish).catch(() => {
      if (!active.current) return;
      active.current = false;
      input.controller.noteAttachFault();
      setStatus("这次识图没有完成。请再试一次。");
    });
  };

  useEffect(() => {
    // 打开面板时重新注册，监听晚于 FlowShell。返回 false 时外壳继续处理。
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      const effect = decideAttachBack({ pdfOpen: pdf !== null, trayOpen });
      if (effect === "close-pdf") {
        input.controller.cancelReceiptScan();
        setPdf(null);
        return true;
      }
      if (effect === "close-tray") {
        setTrayOpen(false);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [pdf, trayOpen]);

  const authorize = (scope: string, task: () => Promise<PhotoScanResult | PdfScanResult>) => {
    Alert.alert("发送给识图模型？", `${scope}将发给此设备设置中的识图模型。取消不会发送附件。`, [
      { text: "取消", style: "cancel" },
      { text: "继续识图", onPress: () => run(task) },
    ]);
  };

  return {
    trayOpen,
    status: visibleAttachStatus(status, input.controller.aiAvailable(), noVision.current),
    toggleTray(): void {
      setTrayOpen((open) => {
        if (!open) {
          Keyboard.dismiss();
        }
        return !open;
      });
    },
    closeTray(): void {
      setTrayOpen(false);
    },
    onAlbum(): void {
      authorize("接下来选择的照片", () => input.controller.pickAndScanPhotos());
    },
    onCamera(): void {
      authorize("确认拍摄的照片", () => input.controller.takeAndScanPhoto());
    },
    onImport(): void {
      setTrayOpen(false);
      Keyboard.dismiss();
      input.onOpenImport();
    },
    onPdf(): void {
      authorize("接下来选择的 PDF 中最多五张页面图", () => input.controller.pickAndInspectPdf());
    },
    pdf: pdf === null ? null : {
      name: pdf.name,
      totalPages: pdf.totalPages,
      suggestedPages: pdf.suggestedPages,
      selected,
      onToggle(page: number): void {
        setSelected((current) => {
          if (current.includes(page)) {
            return current.filter((item) => item !== page);
          }
          if (current.length >= 5) {
            return current;
          }
          return [...current, page].sort((left, right) => left - right);
        });
      },
      onUseSuggested(): void {
        setSelected(pdf.suggestedPages);
      },
      onStart(): void {
        authorize(`选中的第 ${selected.join("、")} 页页面图`, () => input.controller.scanSelectedPdfPages(pdf.uri, pdf.name, selected, pdf.token));
      },
      onClose(): void {
        input.controller.cancelReceiptScan();
        setPdf(null);
      },
    },
  };
}
