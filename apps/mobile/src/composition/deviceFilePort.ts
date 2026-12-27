import { Directory, File, Paths } from "expo-file-system";
import type { FileSystemPort } from "../adapters/storage/fileSystemPort";

function folder(path: string): Directory {
  return new Directory(path);
}

export function createDeviceFilePort(): FileSystemPort {
  return {
    readBytes(file: string): Uint8Array | null {
      const target = new File(file);
      if (!target.exists) {
        return null;
      }
      return target.bytesSync();
    },
    writeBytes(file: string, bytes: Uint8Array): void {
      const target = new File(file);
      const parent = target.parentDirectory;
      if (!parent.exists) {
        parent.create({ intermediates: true, idempotent: true });
      }
      if (!target.exists) {
        target.create();
      }
      target.writeSync(bytes);
    },
    exists(file: string): boolean {
      return new File(file).exists || folder(file).exists;
    },
    list(dir: string): readonly string[] {
      const target = folder(dir);
      if (!target.exists) {
        return [];
      }
      return target.list().map((entry) => entry.name);
    },
    remove(file: string): void {
      const target = new File(file);
      if (target.exists) {
        target.delete();
      }
    },
    rename(from: string, to: string): void {
      new File(from).moveSync(new File(to));
    },
    mkdir(dir: string): void {
      const target = folder(dir);
      if (!target.exists) {
        target.create({ intermediates: true, idempotent: true });
      }
    },
  };
}

function ensure(parts: readonly string[]): Directory {
  const dir = new Directory(Paths.document, ...parts);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export function deviceLogsDir(): string {
  return ensure(["files", "logs"]).uri;
}

export function deviceFilesRoot(): string {
  return ensure(["files"]).uri;
}

export function deviceDatabasePath(name: string): string {
  return new File(ensure(["SQLite"]), name).uri;
}

export function deviceTestPaths() {
  const root = ensure(["isolated-test-space-v1"]);
  return {
    database: new File(root, "sandbox.db").uri,
    root: root.uri,
    logs: ensure(["isolated-test-space-v1", "logs"]).uri,
    removeDirectory(path: string): void {
      const target = new Directory(path);
      if (target.exists) target.delete();
    },
  };
}
