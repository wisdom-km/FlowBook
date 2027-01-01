import { expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { cleanupRestoreStaging, startRestoreJournal, recoverInterruptedRestore } from "../src/adapters/backup/restoreJournal";
import { nodeFileSystem } from "./nodeFileSystem";

it("recovers interrupted replacement before SQLite opens and retains the journal until all restores verify",()=>{
  const root=mkdtempSync(path.join(tmpdir(),"flowbook-recover-"));
  const dbPath=path.join(root,"live.db");
  const filesRoot=path.join(root,"internal");
  const fs=nodeFileSystem();
  const old=path.join(filesRoot,"receipts","old.pdf");
  const extra=path.join(filesRoot,"receipts","new.pdf");
  const prefs=path.join(filesRoot,"preferences.json");
  const bytes=(n:number)=>new Uint8Array([n]);
  try {
    fs.writeBytes(dbPath,bytes(1)); fs.writeBytes(old,bytes(2)); fs.writeBytes(prefs,bytes(3));
    const input={fs,filesRoot,dbPath};
    startRestoreJournal(input,["receipts/old.pdf","receipts/new.pdf","preferences.json"]);
    fs.writeBytes(dbPath,bytes(4));fs.writeBytes(old,bytes(5));fs.writeBytes(extra,bytes(6));fs.remove(prefs);
    const fault={...fs,writeBytes:(file:string,data:Uint8Array)=>{ if(file===old)throw Error("disk");fs.writeBytes(file,data); }};
    expect(()=>recoverInterruptedRestore({...input,fs:fault})).toThrow();
    expect(recoverInterruptedRestore(input)).toBe(true);
    expect(fs.readBytes(dbPath)).toEqual(bytes(1));
    expect(fs.readBytes(old)).toEqual(bytes(2));
    expect(fs.readBytes(prefs)).toEqual(bytes(3));
    expect(fs.exists(extra)).toBe(false);
    expect(recoverInterruptedRestore(input)).toBe(false);
  } finally { rmSync(root,{recursive:true,force:true}); }
});

it("reclaims abandoned restore staging before startup rollback without touching a committed journal or snapshots",()=>{
  const filesRoot=mkdtempSync(path.join(tmpdir(),"flowbook-stage-"));
  const fs=nodeFileSystem();
  const target={filesRoot,fs,dbPath:path.join(filesRoot,"live.db")};
  const staged=["restore-pack.flowbook","snapshots/restore-pending.zip.tmp","snapshots/restore-tmp.db",
    "snapshots/restore-tmp.db-shm","snapshots/restore-tmp.db-wal","snapshots/restore-tmp.db-journal"];
  const saved=path.join(filesRoot,"snapshots/before-restore-001.db");
  try {
    fs.writeBytes(saved,Uint8Array.of(5));
    fs.writeBytes(target.dbPath,Uint8Array.of(1));
    startRestoreJournal(target,[]);
    fs.writeBytes(target.dbPath,Uint8Array.of(9));
    for(const file of staged) fs.writeBytes(path.join(filesRoot,file),Uint8Array.of(7));
    cleanupRestoreStaging(target);
    for(const file of staged) expect(fs.exists(path.join(filesRoot,file))).toBe(false);
    expect(recoverInterruptedRestore(target)).toBe(true);
    expect(fs.readBytes(target.dbPath)).toEqual(Uint8Array.of(1));
    expect(fs.readBytes(saved)).toEqual(Uint8Array.of(5));
  } finally { rmSync(filesRoot,{recursive:true,force:true}); }
});
