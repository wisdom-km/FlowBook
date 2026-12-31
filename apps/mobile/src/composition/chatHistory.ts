import { joinPath } from "../adapters/storage/pathJoin";
import { readSessions, writeSessions, type ChatSession, type ChatTurn, type SidecarLog } from "../adapters/storage/sidecarJson";
import type { FileSystemPort } from "../adapters/storage/fileSystemPort";
import type { ScreenFailure } from "../ui/model/core5Models";
import type { AppControllerDeps } from "./appControllerTypes";

export interface ChatSessionSummary {
  readonly id: string;
  readonly title: string;
  readonly pinned: boolean;
  readonly updatedAt: string;
}

export interface ChatSessionList {
  readonly ok: true;
  readonly selectedId: string | null;
  readonly pinned: readonly ChatSessionSummary[];
  readonly recent: readonly ChatSessionSummary[];
}

export interface ChatSelection {
  revision(): number;
  initialize(workspaceId: string, id: string): void;
  get(workspaceId: string): string | null;
  set(workspaceId: string, id: string): void;
  clear(workspaceId: string): void;
}

export function createChatSelection(): ChatSelection {
  let revision = 0;
  const selectedIds = new Map<string, string>();
  return {
    revision: () => revision,
    initialize: (workspaceId, id) => { if (!selectedIds.has(workspaceId)) selectedIds.set(workspaceId, id); },
    get: (workspaceId) => selectedIds.get(workspaceId) ?? null,
    set: (workspaceId, id) => { if (selectedIds.get(workspaceId) !== id) revision++; selectedIds.set(workspaceId, id); },
    clear: (workspaceId) => { revision++; selectedIds.delete(workspaceId); },
  };
}

export function chatSessionPath(filesRoot: string, workspaceId: string): string {
  return joinPath(filesRoot, `chats/chat-sessions-${workspaceId}.json`);
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function summary(session: ChatSession): ChatSessionSummary {
  return {
    id: session.id,
    title: session.title && session.title.length > 0 ? session.title : "主对话",
    pinned: session.pinned === true,
    updatedAt: session.updatedAt ?? "",
  };
}

function newer(left: ChatSession, right: ChatSession): number {
  const l = left.updatedAt ?? "";
  const r = right.updatedAt ?? "";
  if (l === r) {
    return left.id < right.id ? 1 : -1;
  }
  return l < r ? 1 : -1;
}

function matches(session: ChatSession, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  if ((session.title ?? "").toLowerCase().includes(needle)) {
    return true;
  }
  return session.turns.some((turn) => turn.text.toLowerCase().includes(needle));
}

function shortTitle(text: string): string {
  const compact = text.trim().replace(/\s+/g, " ");
  return compact.length === 0 ? "主对话" : compact.slice(0, 16);
}

async function load(fs: FileSystemPort, file: string, log: SidecarLog): Promise<ChatSession[]> {
  const stored = await readSessions(fs, file, log);
  return [...stored.sessions];
}

export async function listChatSessions(
  fs: FileSystemPort,
  filesRoot: string,
  workspaceId: string,
  query: string,
  log: SidecarLog,
  selection: ChatSelection,
): Promise<ChatSessionList> {
  const sessions = (await load(fs, chatSessionPath(filesRoot, workspaceId), log)).filter((session) => matches(session, query)).sort(newer);
  return {
    ok: true,
    selectedId: selection.get(workspaceId),
    pinned: sessions.filter((session) => session.pinned === true).map(summary),
    recent: sessions.filter((session) => session.pinned !== true).map(summary),
  };
}

export async function createChatSession(
  fs: FileSystemPort,
  filesRoot: string,
  workspaceId: string,
  id: string,
  nowIso: string,
  log: SidecarLog,
  selection: ChatSelection,
): Promise<ChatSessionSummary> {
  const file = chatSessionPath(filesRoot, workspaceId);
  const sessions = await load(fs, file, log);
  const created: ChatSession = { id, title: "主对话", pinned: false, updatedAt: nowIso, turns: [] };
  sessions.push(created);
  await writeSessions(fs, file, { sessions });
  selection.set(workspaceId, id);
  return summary(created);
}

export async function selectChatSession(
  fs: FileSystemPort,
  filesRoot: string,
  workspaceId: string,
  id: string,
  log: SidecarLog,
  selection: ChatSelection,
): Promise<ChatSession | ScreenFailure> {
  const sessions = await load(fs, chatSessionPath(filesRoot, workspaceId), log);
  const found = sessions.find((session) => session.id === id);
  if (found === undefined) {
    return fail(log.requestId, "找不到这则对话。");
  }
  selection.set(workspaceId, id);
  return found;
}

export async function togglePinChatSession(
  fs: FileSystemPort,
  filesRoot: string,
  workspaceId: string,
  id: string,
  nowIso: string,
  log: SidecarLog,
): Promise<ChatSessionSummary | ScreenFailure> {
  const file = chatSessionPath(filesRoot, workspaceId);
  const sessions = await load(fs, file, log);
  const index = sessions.findIndex((session) => session.id === id);
  const current = sessions[index];
  if (current === undefined) {
    return fail(log.requestId, "找不到这则对话。");
  }
  const next: ChatSession = { ...current, pinned: current.pinned !== true, updatedAt: nowIso };
  sessions[index] = next;
  await writeSessions(fs, file, { sessions });
  return summary(next);
}

export async function deleteChatSession(
  fs: FileSystemPort,
  filesRoot: string,
  workspaceId: string,
  id: string,
  log: SidecarLog,
  selection: ChatSelection,
): Promise<{ readonly ok: true } | ScreenFailure> {
  const file = chatSessionPath(filesRoot, workspaceId);
  const sessions = await load(fs, file, log);
  if (!sessions.some((session) => session.id === id)) {
    return fail(log.requestId, "找不到这则对话。");
  }
  await writeSessions(fs, file, { sessions: sessions.filter((session) => session.id !== id) });
  if (selection.get(workspaceId) === id) {
    selection.clear(workspaceId);
  }
  return { ok: true };
}

function savedTurn(role: string, text: string, extra?: { readonly thinking?: string; readonly thoughtSeconds?: number; readonly postingEntryId?: string }): ChatTurn {
  const thinking = extra?.thinking?.trim() ?? "";
  const reference = role === "assistant" && extra?.postingEntryId ? { postingEntryId: extra.postingEntryId } : {};
  if (thinking.length === 0) return { role, text, ...reference };
  return { role, text, thinking, thoughtSeconds: extra?.thoughtSeconds ?? 0, ...reference };
}

export async function recordChatTurn(
  deps: AppControllerDeps,
  selection: ChatSelection,
  workspaceId: string,
  role: string,
  text: string,
  extra?: { readonly thinking?: string; readonly thoughtSeconds?: number; readonly sessionId?: string; readonly postingEntryId?: string; readonly valid?: () => boolean },
): Promise<void> {
  const device = deps.device;
  if (device === undefined) {
    return;
  }
  const log: SidecarLog = { logger: deps.logger, requestId: deps.requestId() };
  const file = chatSessionPath(device.filesRoot, workspaceId);
  const sessions = await load(device.fs, file, log);
  if (extra?.valid && !extra.valid()) return;
  const pinned = extra?.sessionId;
  let id = pinned ?? selection.get(workspaceId);
  let index = sessions.findIndex((session) => session.id === id);
  if (pinned !== undefined) {
    if (index < 0) {
      return;
    }
  } else if (index < 0) {
    id = deps.entryId();
    sessions.push({ id, title: "主对话", pinned: false, updatedAt: deps.now(), turns: [] });
    index = sessions.length - 1;
    if (!extra?.valid) selection.set(workspaceId, id);
  }
  const current = sessions[index];
  if (current === undefined || id === undefined) {
    return;
  }
  const title = role === "user" && current.turns.length === 0 && (current.title === "主对话" || !current.title) ? shortTitle(text) : current.title;
  sessions[index] = {
    ...current,
    title,
    updatedAt: deps.now(),
    turns: [...current.turns, savedTurn(role, text, extra)],
  };
  await writeSessions(device.fs, file, { sessions });
  if (id && !pinned && extra?.valid?.()) selection.initialize(workspaceId, id);
}
