import type { AppLogger } from "@flowbook/core";
import type { FileSystemPort } from "./fileSystemPort";
import { parentPath } from "./pathJoin";

function encodeText(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export interface ChatTurn {
  readonly postingEntryId?: string;
  readonly role: string;
  readonly text: string;
  readonly thinking?: string;
  readonly thoughtSeconds?: number;
}

export interface ChatSession {
  readonly id: string;
  readonly turns: readonly ChatTurn[];
  readonly title?: string;
  readonly pinned?: boolean;
  readonly updatedAt?: string;
}

export interface SessionFile {
  readonly sessions: readonly ChatSession[];
}

export interface SidecarLog {
  readonly logger: AppLogger;
  readonly requestId: string;
}

const MODULE = "mobile.storage";
const SESSION_CAP = 30;
const TURN_CAP = 60;
const tails = new Map<string, Promise<void>>();

function enqueue<T>(key: string, work: () => T): Promise<T> {
  const previous = tails.get(key) ?? Promise.resolve();
  const run = previous.then(work, work);
  tails.set(
    key,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

function atomicWrite(fs: FileSystemPort, file: string, bytes: Uint8Array): void {
  const tmp = `${file}.tmp`;
  const replacing = `${file}.replacing`;
  fs.mkdir(parentPath(file));
  fs.writeBytes(tmp, bytes);
  if (fs.exists(file)) {
    if (fs.exists(replacing)) {
      fs.remove(replacing);
    }
    fs.rename(file, replacing);
  }
  try {
    fs.rename(tmp, file);
  } catch (error) {
    if (fs.exists(replacing)) {
      fs.rename(replacing, file);
    }
    throw error;
  }
  if (fs.exists(replacing)) {
    fs.remove(replacing);
  }
}

function quarantine(fs: FileSystemPort, file: string): void {
  const bad = `${file}.bad`;
  if (fs.exists(bad)) {
    fs.remove(bad);
  }
  if (fs.exists(file)) {
    fs.rename(file, bad);
  }
}

function warnUnreadable(log: SidecarLog): void {
  log.logger.warn("sidecar_json_unreadable", log.requestId, MODULE, { cause: "invalid_json" });
}

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function parsePreferences(json: string): Record<string, unknown> | null {
  return record(JSON.parse(json));
}

function trimSessions(file: SessionFile): SessionFile {
  return {
    sessions: file.sessions.slice(-SESSION_CAP).map((session) => ({
      id: session.id,
      title: session.title && session.title.length > 0 ? session.title : "主对话",
      pinned: session.pinned === true,
      updatedAt: session.updatedAt ?? "",
      turns: session.turns.slice(-TURN_CAP),
    })),
  };
}

function parseSessions(json: string): SessionFile | null {
  const row = record(JSON.parse(json));
  if (!row || !Array.isArray(row.sessions)) {
    return null;
  }
  const sessions: ChatSession[] = [];
  for (const item of row.sessions) {
    const session = record(item);
    if (!session || typeof session.id !== "string" || !Array.isArray(session.turns)) {
      return null;
    }
    const turns: ChatTurn[] = [];
    for (const turn of session.turns) {
      const cell = record(turn);
      if (!cell || typeof cell.role !== "string" || typeof cell.text !== "string") {
        return null;
      }
      const thinking = typeof cell.thinking === "string" ? cell.thinking : undefined;
      const thoughtSeconds = typeof cell.thoughtSeconds === "number" ? cell.thoughtSeconds : undefined;
      turns.push({
        role: cell.role,
        ...(cell.role === "assistant" && typeof cell.postingEntryId === "string" && /^[A-Za-z0-9:_-]{1,120}$/.test(cell.postingEntryId) ? { postingEntryId: cell.postingEntryId } : {}),
        text: cell.text,
        ...(thinking !== undefined ? { thinking } : {}),
        ...(thoughtSeconds !== undefined ? { thoughtSeconds } : {}),
      });
    }
    sessions.push({
      id: session.id,
      title: typeof session.title === "string" && session.title.length > 0 ? session.title : "主对话",
      pinned: session.pinned === true,
      updatedAt: typeof session.updatedAt === "string" ? session.updatedAt : "",
      turns,
    });
  }
  return trimSessions({ sessions });
}

function readParsed<T>(fs: FileSystemPort, file: string, parse: (json: string) => T | null, fallback: T, log: SidecarLog): T {
  const bytes = fs.readBytes(file);
  if (!bytes) {
    return fallback;
  }
  try {
    const parsed = parse(decodeText(bytes));
    if (parsed === null) {
      quarantine(fs, file);
      warnUnreadable(log);
      return fallback;
    }
    return parsed;
  } catch {
    quarantine(fs, file);
    warnUnreadable(log);
    return fallback;
  }
}

// Restore is synchronous. Inspect the committed file before showing the new ledger.
export function maskAfterRestore(fs: FileSystemPort, file: string): boolean {
  try {
    const bytes = fs.readBytes(file);
    if (!bytes) return fs.exists(file + ".replacing");
    const prefs = parsePreferences(decodeText(bytes));
    return prefs === null || prefs.privacyHidden === true;
  } catch {
    return true;
  }
}

export function readPreferences(fs: FileSystemPort, file: string, log: SidecarLog): Promise<Record<string, unknown>> {
  return enqueue(file, () => {
    // Atomic replacement may have stopped after moving the previous preferences aside.
    const previous = file + ".replacing";
    if (fs.exists(previous)) {
      if (fs.exists(file)) {
        const bytes = fs.readBytes(file);
        let complete = false;
        try { complete = !!bytes && parsePreferences(decodeText(bytes)) !== null; } catch { /* torn JSON */ }
        if (complete) fs.remove(previous);
        else quarantine(fs, file);
      }
      if (!fs.exists(file)) fs.rename(previous, file);
    }
    return readParsed(fs, file, parsePreferences, {}, log);
  });
}

export function writePreferences(fs: FileSystemPort, file: string, value: Record<string, unknown>): Promise<void> {
  return enqueue(file, () => {
    atomicWrite(fs, file, encodeText(JSON.stringify(value)));
  });
}

export function readSessions(fs: FileSystemPort, file: string, log: SidecarLog): Promise<SessionFile> {
  return enqueue(file, () => readParsed(fs, file, parseSessions, { sessions: [] }, log));
}

export function writeSessions(fs: FileSystemPort, file: string, value: SessionFile): Promise<void> {
  return enqueue(file, () => {
    atomicWrite(fs, file, encodeText(JSON.stringify(trimSessions(value))));
  });
}
