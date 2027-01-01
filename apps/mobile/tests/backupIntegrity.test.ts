import { describe, expect, it, vi } from "vitest";
import { zipSync } from "fflate";
import { encodeText, unpackZip } from "../src/adapters/backup/zipArchive";

import { restoreFlowbook } from "../src/adapters/backup/flowbookRestore";
import { nodeFileSystem } from "./nodeFileSystem";

const name = "attachments/票据.png";
const payload = encodeText("IJ receipt data");
const check = (bytes: Uint8Array) => unpackZip(bytes, { verifyIntegrity: true });

describe("backup integrity before replacement", () => {
  it.each([0, 6] as const)("accepts valid files at compression level %i, including a nonzero view offset", level => {
    const archive = zipSync({ [name]: payload, "empty.txt": new Uint8Array() }, { level, comment: "IJ" });
    const padded = new Uint8Array(archive.length + 8);
    padded.set(archive, 4);
    expect(check(padded.subarray(4, -4)).ok).toBe(true);
  });

  it.each([name, "ledger.db", "preferences.json", "manifest.json"])("rejects an altered byte in %s", path => {
    const zip = zipSync({ [path]: payload }, { level: 0 });
    zip[30 + encodeText(path).length + 1] ^= 1;
    expect(check(zip).ok).toBe(false);
  });

  it("checks CRC on inflated data even when both headers agree", () => {
    const zip = zipSync({ [name]: new Uint8Array(500).fill(42) });
    const view = new DataView(zip.buffer, zip.byteOffset, zip.length);
    const central = view.getUint32(zip.length - 6, true);
    expect(view.getUint16(8, true)).toBe(8);
    zip[14] ^= 1;
    zip[central + 16] ^= 1;
    expect(check(zip).ok).toBe(false);
  });

  it("rejects a bad receipt before reading or replacing the current book", () => {
    const zip = zipSync({ [name]: payload }, { level: 0 });
    zip[30 + encodeText(name).length] ^= 1;
    const error = vi.fn();
    const readBytes = vi.fn(() => zip);
    const writeBytes = vi.fn();
    const result = restoreFlowbook({
      fs: { ...nodeFileSystem(), readBytes, writeBytes },
      packagePath: "trial.flowbook", dbPath: "book.db", filesRoot: "files", snapshotDir: "snaps",
      now: () => new Date(), prepareDatabase: vi.fn(), requestId: "ij-receipt",
      logger: { info: vi.fn(), warn: vi.fn(), error },
    });
    expect(result.ok).toBe(false);
    expect(error).toHaveBeenCalledWith("backup_failed", "ij-receipt", "mobile.backup",
      { kind: "flowbook", cause: "corrupt_zip" });
    expect(readBytes).toHaveBeenCalledTimes(1);
    expect(writeBytes).not.toHaveBeenCalled();
  });

  it("rejects conflicting local and central checksums", () => {
    const zip = zipSync({ [name]: payload });
    zip[14] ^= 1;
    expect(check(zip).ok).toBe(false);
  });
});
