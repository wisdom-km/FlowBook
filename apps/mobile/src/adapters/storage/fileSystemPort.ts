export interface FileSystemPort {
  readBytes(file: string): Uint8Array | null;
  writeBytes(file: string, bytes: Uint8Array): void;
  exists(file: string): boolean;
  list(dir: string): readonly string[];
  remove(file: string): void;
  rename(from: string, to: string): void;
  mkdir(dir: string): void;
}
