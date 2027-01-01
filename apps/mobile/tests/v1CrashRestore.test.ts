import { expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startRestoreJournal, recoverInterruptedRestore } from "../src/adapters/backup/restoreJournal";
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
