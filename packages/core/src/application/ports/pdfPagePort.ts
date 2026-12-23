import type { DomainError, Result } from "../../domain/result";

export interface PdfPagePort {
  getPageCount(relPath: string): Promise<Result<number, DomainError>>;
  renderPageToJpeg(relPath: string, pageNumber: number): Promise<Result<Uint8Array, DomainError>>;
}
