import { isSafeRelativePath } from "@flowbook/core";
import { exportFlowbook } from "../adapters/backup/flowbookExport";
import { unpackZip } from "../adapters/backup/zipArchive";
import { integer, rowObject } from "../adapters/sqlite/sqlRows";
import type { SqlExecutor } from "../adapters/sqlite/sqlDriver";
import { joinPath } from "../adapters/storage/pathJoin";
import type { DevicePorts } from "./appControllerTypes";
import type { UtilityHost } from "./utilityHost";
import { exportBackup, restoreBackup } from "./settingsOps";

function counts(db: SqlExecutor) {
  const row = rowObject(db.getFirstSync(`SELECT
    (SELECT count(*) FROM workspaces) books, (SELECT count(*) FROM accounts) accounts,
    (SELECT count(*) FROM journal_entries) entries, (SELECT count(*) FROM local_reminders) reminders,
    (SELECT count(*) FROM recurring_rules) plans, (SELECT count(*) FROM attachments) files,
    total_changes() changes`));
  return { books: integer(row,"books"), accounts: integer(row,"accounts"), entries: integer(row,"entries"),
    reminders: integer(row,"reminders"), plans: integer(row,"plans"), files: integer(row,"files"),
    changes: integer(row,"changes"), version: rowObject(db.getFirstSync("PRAGMA data_version")).data_version };
}
function checkedWrite(device: DevicePorts, path: string, bytes: Uint8Array) {
  device.fs.writeBytes(path,bytes);
  const read = device.fs.readBytes(path);
  if (!read || !bytes.length || bytes.length !== read.length || !bytes.every((b,i)=>read[i]===b)) throw Error("Verification");
}
function verifyLedger(device: DevicePorts, dir: string, bytes: Uint8Array, original: SqlExecutor) {
  const path=joinPath(dir,"verify.db");
  checkedWrite(device,path,bytes);
  try {
    const snapshot=device.openAt(path);
    try {
      const integrity=rowObject(snapshot.db.getFirstSync("PRAGMA quick_check")).quick_check;
      const a=counts(original), b=counts(snapshot.db);
      if(integrity!=="ok" || snapshot.db.getAllSync("PRAGMA foreign_key_check").length ||
        a.books!==b.books || a.accounts!==b.accounts || a.entries!==b.entries ||
        a.files!==b.files || a.reminders!==b.reminders || a.plans!==b.plans) throw Error("SnapshotMismatch");
    } finally { snapshot.close(); }
  } finally { device.fs.remove(path); }
}
function blankPackage(host: UtilityHost, device: DevicePorts, dir: string, requestId: string) {
  const dbPath=joinPath(dir,"empty.db");
  const opened=device.openAt(dbPath);
  try {
    if(counts(opened.db).books) throw Error("NotEmpty");
    const result=exportFlowbook({fs:device.fs,dbPath,db:opened.db,filesRoot:dir,requestId,
      logger:host.deps.logger,nowIso:host.deps.now(),imageCompressor:{compress:bytes=>bytes}});
    if(!result.ok) throw Error("BlankPackage");
    return result.value.bytes;
  } finally { opened.close(); device.fs.remove(dbPath); }
}
function chatFiles(device: DevicePorts, root: string) {
  return device.fs.list(joinPath(root,"chats")).filter(name=>name.startsWith("chat-sessions-") &&
    isSafeRelativePath(name) && !/[\/%]/.test(name)).map(name=>"chats/"+name);
}
function latest(device: DevicePorts) {
  const base=joinPath(device.filesRoot,"snapshots");
  const name=device.fs.list(base).filter(n=>/^reset-[0-9]+-[a-zA-Z0-9_-]+$/.test(n) &&
    device.fs.exists(joinPath(base,n+"/ledger.flowbook"))).sort().pop();
  return name ? joinPath(base,name) : null;
}
export function bindMainReset(host: UtilityHost) {
  let pending: {token:string; db:SqlExecutor; signature:string; at:number} | undefined;
  const allowed=()=>host.deps.actor.role==="owner" && host.deps.device && !host.deps.device.testOnly;
  const fail=(requestId:string,message:string)=>{
    host.deps.logger.warn("main_reset_failed",requestId,"mobile.settings",{reason_code:"reset_blocked"});
    return {ok:false as const,requestId,message};
  };
  return {
    previewMainReset() {
      pending=undefined;
      const token=host.deps.requestId(), db=host.database();
      if(!allowed() || !db) return fail(token,"只允许在正式空间操作。");
      try {
        const data=counts(db);
        if(!data.books) return fail(token,"没有可清理的账本。");
        pending={token,db,signature:JSON.stringify(data),at:Date.now()};
        return {ok:true as const,token,...data};
      } catch { return fail(token,"暂时无法读取账本。"); }
    },
    cancelMainReset(){ pending=undefined; },
    confirmMainReset(token:string,answer:string) {
      const preview=pending;
      pending=undefined;
      const id=host.deps.requestId(), db=host.database(), device=host.deps.device;
      if(!device || !allowed() || !db || !preview || preview.db!==db || preview.token!==token ||
        answer!=="RESET" || Date.now()-preview.at>120000) return fail(id,"确认已失效，请重新预览。");
      try {
        if(JSON.stringify(counts(db))!==preview.signature) return fail(id,"数据有变化，请重新预览。");
        const backup=exportBackup(host);
        if(!backup.ok) return backup;
        const unpacked=unpackZip(backup.bytes, { verifyIntegrity: true });
        if(!unpacked.ok || !unpacked.value["ledger.db"] || !/^[a-zA-Z0-9_-]+$/.test(id)) throw Error("Invalid");
        const root=device.filesRoot, fs=device.fs;
        const dir=joinPath(root,"snapshots/reset-"+Date.now()+"-"+id);
        if(fs.exists(dir)) throw Error("Collision");
        fs.mkdir(dir);
        verifyLedger(device,dir,unpacked.value["ledger.db"],db);
        const blank=blankPackage(host,device,dir,id);
        const chats=chatFiles(device,root);
        fs.mkdir(joinPath(dir,"chats"));
        for(const name of chats) {
          const bytes=fs.readBytes(joinPath(root,name));
          if(!bytes) throw Error("MissingChat");
          checkedWrite(device,joinPath(dir,name),bytes);
        }
        checkedWrite(device,joinPath(dir,"ledger.flowbook"),backup.bytes);
        const result=restoreBackup(host,blank,{blank:true});
        if(!result.ok) return result;
        const attachments=Object.keys(unpacked.value).filter(n=>/^(attachments|receipts)\//.test(n) &&
          isSafeRelativePath(n) && !n.includes("%"));
        for(const rel of [...chats,...attachments]) {
          try { fs.remove(joinPath(root,rel)); }
          catch { host.deps.logger.warn("main_reset_failed",id,"mobile.settings",{reason_code:"file_cleanup"}); }
        }
        host.deps.logger.info("main_reset_done",id,"mobile.settings",{count:chats.length});
        return {ok:true as const,requestId:id,message:"已清空正式空间。"};
      } catch { return fail(id,"未能完成备份或重置，请核对账本和存储空间。"); }
    },
    hasMainRecovery(){
      try { return !!(allowed() && host.deps.device && latest(host.deps.device)); }
      catch { return false; }
    },
    recoverMainReset(){
      const id=host.deps.requestId(), device=host.deps.device, db=host.database();
      try {
        if(!allowed() || !device || !db || counts(db).books) return fail(id,"仅空白正式空间可恢复。");
        const dir=latest(device);
        if(!dir) return fail(id,"未找到清理前备份。");
        const bytes=device.fs.readBytes(joinPath(dir,"ledger.flowbook"));
        if(!bytes) return fail(id,"无法读取备份。");
        const chats=new Map<string,Uint8Array>();
        device.fs.mkdir(joinPath(device.filesRoot,"chats"));
        for(const rel of chatFiles(device,dir)){
          const chat=device.fs.readBytes(joinPath(dir,rel));
          if(!chat) throw Error("MissingChat");
          chats.set(rel,chat);
        }
        return restoreBackup(host,bytes,{chats});
      } catch { return fail(id,"恢复未完整结束，请核对账本和对话。"); }
    }
  };
}
