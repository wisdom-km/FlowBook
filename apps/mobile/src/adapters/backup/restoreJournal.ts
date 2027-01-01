import { isSafeRelativePath } from "@flowbook/core";
import type { FileSystemPort } from "../storage/fileSystemPort";
import { joinPath } from "../storage/pathJoin";
import { packZip, unpackZip } from "./zipArchive";

interface RestoreTarget {
  readonly fs: FileSystemPort;
  readonly filesRoot: string;
  readonly dbPath: string;
}

const marker = (target: RestoreTarget) => joinPath(target.filesRoot, "snapshots/restore-pending.zip");

function resolve(target: RestoreTarget, key: string): string {
  if (key === "db" || key === "db-wal" || key === "db-shm") return target.dbPath + key.slice(2);
  if (!isSafeRelativePath(key) || key.includes("%") ||
      !(key === "preferences.json" || key.startsWith("receipts/") || key.startsWith("attachments/") ||
        /^chats\/chat-sessions-[^/]+$/.test(key))) throw Error("InvalidRecoveryPath");
  return joinPath(target.filesRoot,key);
}

function same(a: Uint8Array | null, b: Uint8Array | null): boolean {
  return a===b || !!(a && b && a.length === b.length && a.every((byte,i)=>byte===b[i]));
}

export function checkedReplace(fs: FileSystemPort, path: string, bytes: Uint8Array): void {
  fs.writeBytes(path,bytes);
  if (!same(fs.readBytes(path),bytes)) throw Error("IncompleteRestoreWrite");
}

// A private journal exists only while replacing a book. Never open SQLite on a partial replacement.
export function startRestoreJournal(target: RestoreTarget, paths: readonly string[]): void {
  const {fs} = target;
  const file=marker(target);
  if (fs.exists(file)) throw Error("PendingRecovery");
  const files: Record<string, Uint8Array> = {};
  for (const key of ["db","db-wal","db-shm",...paths]) {
    const previous=fs.readBytes(resolve(target,key));
    if (key==="db" && !previous?.length) throw Error("MissingLedger");
    files[(previous ? "prior/" : "absent/")+key]=previous ?? new Uint8Array();
  }
  const temp=file+".tmp";
  try {
    checkedReplace(fs,temp,packZip(files));
    fs.rename(temp,file);
  } finally {
    if (fs.exists(temp)) fs.remove(temp);
  }
}

export function commitRestore(target: RestoreTarget): void {
  target.fs.remove(marker(target));
  if (target.fs.exists(marker(target))) throw Error("RecoveryMarker");
}

export function recoverInterruptedRestore(target: RestoreTarget): boolean {
  const {fs}=target;
  const data=fs.readBytes(marker(target));
  if (data===null) return false;
  const archive=unpackZip(data, { verifyIntegrity: true });
  if (!archive.ok || !archive.value["prior/db"]?.length) throw Error("UnreadableRecoveryJournal");
  const files=new Map<string,Uint8Array|null>();
  for (const [key,bytes] of Object.entries(archive.value)) {
    if (!key.startsWith("prior/") && !key.startsWith("absent/")) throw Error("InvalidJournal");
    const file=resolve(target,key.slice(key.indexOf("/")+1));
    if (files.has(file)) throw Error("DuplicateRecoveryPath");
    files.set(file,key.startsWith("prior/") ? bytes : null);
  }
  let failed=false;
  for (const [file,bytes] of files) {
    try {
      if (same(fs.readBytes(file),bytes)) continue;
      if (bytes===null) fs.remove(file);
      else checkedReplace(fs,file,bytes);
      if (!same(fs.readBytes(file),bytes)) failed=true;
    } catch { failed=true; }
  }
  if (failed) throw Error("IncompleteRollback");
  commitRestore(target);
  return true;
}

// Startup only, before opening the main database. Never discard the published rollback journal.
export function cleanupRestoreStaging({fs, filesRoot}: Pick<RestoreTarget,"fs"|"filesRoot">): void {
  for (const name of [
    "restore-pack.flowbook", "snapshots/restore-pending.zip.tmp",
    "snapshots/restore-tmp.db", "snapshots/restore-tmp.db-wal",
    "snapshots/restore-tmp.db-shm", "snapshots/restore-tmp.db-journal",
  ]) {
    const file = joinPath(filesRoot, name);
    if (fs.exists(file)) fs.remove(file);
  }
}
