import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped, type Zippable } from "fflate";
import { REASON, domainError, err, hasZipMagic, ok, type DomainError, type Result } from "@flowbook/core";

export function encodeText(value: string): Uint8Array {
  return strToU8(value);
}

export function decodeText(bytes: Uint8Array): string {
  return strFromU8(bytes);
}

export function packZip(files: Zippable): Uint8Array {
  return zipSync(files);
}

export function unpackZip(bytes: Uint8Array): Result<Unzipped, DomainError> {
  if (!hasZipMagic(bytes)) {
    return err(domainError(REASON.archiveRejected, "文件前 4 字节不是 ZIP 魔数，已拒绝。"));
  }
  try {
    return ok(unzipSync(bytes));
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return err(domainError(REASON.archiveRejected, `压缩包已损坏，无法打开（${name}）。`));
  }
}
