import { ZipPassThrough, strFromU8, strToU8, unzipSync, zipSync, type Unzipped, type Zippable } from "fflate";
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

export function unpackZip(bytes: Uint8Array, options?: { verifyIntegrity: true }): Result<Unzipped, DomainError> {
  if (!hasZipMagic(bytes)) {
    return err(domainError(REASON.archiveRejected, "文件前 4 字节不是 ZIP 魔数，已拒绝。"));
  }
  try {
    const files = unzipSync(bytes);
    if (options?.verifyIntegrity) checkBackup(bytes, files);
    return ok(files);
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return err(domainError(REASON.archiveRejected, `压缩包已损坏，无法打开（${name}）。`));
  }
}

// FlowBook writes single-volume ZIP32. unzipSync inflates the data but does not
// check CRC. Reuse fflate's pass-through CRC without recompressing the payload.
function checkBackup(bytes: Uint8Array, files: Unzipped): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  let end = bytes.length - 22;
  while (end >= 0 && u32(end) !== 0x06054b50) end--;
  if (end < 0 || end + 22 + u16(end + 20) !== bytes.length || u32(end + 4) !== 0) throw Error("ZipEnd");
  const count = u16(end + 10);
  let pos = u32(end + 16);
  if (count !== u16(end + 8) || count !== Object.keys(files).length || pos + u32(end + 12) !== end) {
    throw Error("ZipDirectory");
  }
  const seen = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (u32(pos) !== 0x02014b50) throw Error("ZipEntry");
    const length = u16(pos + 28);
    const name = decodeText(bytes.subarray(pos + 46, pos + 46 + length));
    const data = files[name];
    const local = u32(pos + 42);
    const flags = u16(pos + 8);
    const crc = u32(pos + 16);
    if (!data || seen.has(name) || data.length !== u32(pos + 24) ||
        u32(local) !== 0x04034b50 || u16(local + 6) !== flags || (flags & 1) ||
        u16(local + 8) !== u16(pos + 10) || u16(local + 26) !== length ||
        decodeText(bytes.subarray(local + 30, local + 30 + length)) !== name) throw Error("ZipMetadata");
    seen.add(name);
    // With bit 3 set the writer stores sizes and CRC in a trailing descriptor.
    if (!(flags & 8) && (u32(local + 14) !== crc || u32(local + 18) !== u32(pos + 20) ||
        u32(local + 22) !== data.length)) throw Error("ZipLocal");
    const actual = new ZipPassThrough(name);
    actual.ondata = () => {};
    actual.push(data, true);
    if ((actual.crc >>> 0) !== crc) throw Error("ZipCRC");
    pos += 46 + length + u16(pos + 30) + u16(pos + 32);
  }
  if (pos !== end) throw Error("ZipLength");
}
