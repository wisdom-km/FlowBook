import { exportAccountantPack as packAccountant } from "../adapters/export/accountantPackager";
import type { ScreenFailure } from "../ui/model/core5Models";
import type { PackView } from "../ui/model/utilityModels";
import { sharePrepared } from "./deviceAccessOps";
import type { UtilityHost } from "./utilityHost";

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

export function exportAccountantPack(host: UtilityHost, period?: string): PackView | ScreenFailure {
  const device = host.deps.device;
  const workspace = host.current();
  const requestId = host.deps.requestId();
  const db = host.database();
  if (workspace === null || device === undefined || db === null) {
    return fail(requestId, "还没有账本。");
  }
  if (!host.deps.actor.authorizedWorkspaceIds.includes(workspace.id)) {
    return fail(requestId, "当前身份不能导出这个账本。");
  }
  if (workspace.type !== "company") {
    return fail(requestId, "会计包只接受公司账本，个人账本不会打包。");
  }
  const packed = packAccountant({
    fs: device.fs,
    db,
    filesRoot: device.filesRoot,
    workspaceId: workspace.id,
    ...(period === undefined ? {} : { period }),
    nowIso: host.deps.now(),
    requestId,
    logger: host.deps.logger,
  });
  if (!packed.ok) {
    return fail(requestId, packed.error.message);
  }
  return {
    ok: true,
    requestId,
    message: "已生成会计包。",
    filename: packed.value.filename,
    bytes: packed.value.bytes,
    entries: packed.value.entries,
  };
}

export async function shareAccountantPack(host: UtilityHost, period?: string): Promise<PackView | ScreenFailure> {
  const packed = exportAccountantPack(host, period);
  if (!packed.ok) {
    return packed;
  }
  const shared = await sharePrepared(host, packed.filename, "application/zip", packed.bytes);
  if (!shared.ok) {
    return shared;
  }
  return { ...packed, message: "已打包并交给系统分享。" };
}
