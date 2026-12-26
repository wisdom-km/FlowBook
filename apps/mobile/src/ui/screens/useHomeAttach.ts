import { useState } from "react";
import { Keyboard } from "react-native";
import type { AppController } from "../../composition/appController";
import type { PdfCanceled, PdfScanResult, PhotoScanResult, ScanCanceled } from "../../composition/receiptScanOps";

interface PdfPick {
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
  const [trayOpen, setTrayOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [pdf, setPdf] = useState<PdfPick | null>(null);
  const [selected, setSelected] = useState<readonly number[]>([]);

  const finish = (result: PhotoScanResult | PdfScanResult): void => {
    if (!result.ok) {
      setStatus(result.message);
      return;
    }
    if (isCanceled(result)) {
      setStatus(null);
      return;
    }
    if ("needsSelection" in result && result.needsSelection) {
      setPdf({ uri: result.uri, name: result.name, totalPages: result.totalPages, suggestedPages: result.suggestedPages });
      setSelected(result.suggestedPages);
      setStatus(null);
      return;
    }
    setPdf(null);
    setStatus(result.message);
    input.onChange();
    if (result.openCardId !== null) {
      input.onOpenCard(result.openCardId);
    }
  };

  const run = (task: () => Promise<PhotoScanResult | PdfScanResult>): void => {
    setTrayOpen(false);
    setStatus("正在识别票据…");
    void task().then(finish).catch(() => {
      setStatus("这次识图没有完成。请再试一次。");
    });
  };

  return {
    trayOpen,
    status,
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
      run(() => input.controller.pickAndScanPhotos());
    },
    onCamera(): void {
      run(() => input.controller.takeAndScanPhoto());
    },
    onImport(): void {
      setTrayOpen(false);
      Keyboard.dismiss();
      input.onOpenImport();
    },
    onPdf(): void {
      run(() => input.controller.pickAndInspectPdf());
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
        run(() => input.controller.scanSelectedPdfPages(pdf.uri, pdf.name, selected));
      },
      onClose(): void {
        setPdf(null);
      },
    },
  };
}
