import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { FileSystemPort } from "../src/adapters/storage/fileSystemPort";

export function nodeFileSystem(): FileSystemPort {
  return {
    readBytes(file: string): Uint8Array | null {
      if (!existsSync(file)) {
        return null;
      }
      return new Uint8Array(readFileSync(file));
    },
    writeBytes(file: string, bytes: Uint8Array): void {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, bytes);
    },
    exists(file: string): boolean {
      return existsSync(file);
    },
    list(dir: string): readonly string[] {
      if (!existsSync(dir)) {
        return [];
      }
      return readdirSync(dir);
    },
    remove(file: string): void {
      if (existsSync(file)) {
        rmSync(file, { force: true });
      }
    },
    rename(from: string, to: string): void {
      mkdirSync(path.dirname(to), { recursive: true });
      renameSync(from, to);
    },
    mkdir(dir: string): void {
      mkdirSync(dir, { recursive: true });
    },
  };
}
