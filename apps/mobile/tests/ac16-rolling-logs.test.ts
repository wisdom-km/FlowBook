import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { decodeText } from "../src/adapters/backup/zipArchive";
import { RollingFileLogger } from "../src/adapters/logging/rollingFileLogger";
import { nodeFileSystem } from "./nodeFileSystem";

const dirs: string[] = [];
const SECRETS = ["zz-apikey", "amt-4242", "bal-9999", "shop-sentinel", "card-7788", "prompt-body-zz", "reason-chain-zz"];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function logsDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-logs-"));
  dirs.push(dir);
  return dir;
}

describe("AC-16 rolling file logs", () => {
  it("deletes logs older than yesterday", async () => {
    const dir = logsDir();
    const fs = nodeFileSystem();
    let stamp = "2026-12-22T00:00:00.000Z";
    const logger = new RollingFileLogger({ fs, logsDir: dir, now: () => new Date(stamp) });
    logger.info("day", "req-day", "mobile.logs", { note: "第一天" });
    await logger.flush();
    stamp = "2026-12-23T00:00:00.000Z";
    logger.info("day", "req-day", "mobile.logs", { note: "第二天" });
    await logger.flush();
    stamp = "2026-12-24T00:00:00.000Z";
    logger.info("day", "req-day", "mobile.logs", { note: "第三天" });
    await logger.flush();
    expect([...fs.list(dir)].sort()).toEqual(["flowbook-2026-12-23.log", "flowbook-2026-12-24.log"]);
  });

  it("trims a day file to complete utf-8 lines at 256 KB", async () => {
    const dir = logsDir();
    const fs = nodeFileSystem();
    const logger = new RollingFileLogger({
      fs,
      logsDir: dir,
      now: () => new Date("2026-12-24T08:00:00.000Z"),
    });
    const note = "完整中文行".repeat(40);
    const file = path.join(dir, "flowbook-2026-12-24.log");
    let size = 0;
    let sawLarge = false;
    for (let index = 0; index < 2000; index += 1) {
      logger.info("tick", "req-trim", "mobile.logs", { note: `${note}-tail-${index}` });
      await logger.flush();
      size = fs.readBytes(file)?.byteLength ?? 0;
      expect(size).toBeLessThanOrEqual(524288);
      if (size > 400000) {
        sawLarge = true;
      }
      if (sawLarge && size <= 262144) {
        break;
      }
    }
    expect(sawLarge).toBe(true);
    const bytes = fs.readBytes(file);
    expect(bytes).not.toBeNull();
    if (!bytes) {
      return;
    }
    expect(bytes.byteLength).toBeLessThanOrEqual(262144);
    expect(bytes.byteLength).toBeGreaterThan(0);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const lines = text.split("\n").filter((line) => line.length > 0);
    expect(lines[0]).toContain("完整中文行");
    expect(lines[0]?.startsWith("2026-12-24T08:00:00.000Z | INFO | tick | req-trim |")).toBe(true);
    expect(lines[lines.length - 1]).toContain("完整中文行");
    expect(lines[lines.length - 1]?.includes("tail-")).toBe(true);
    expect(text.includes("\uFFFD")).toBe(false);
  });

  it("strips secrets from the file and the merged export", async () => {
    const dir = logsDir();
    const fs = nodeFileSystem();
    const logger = new RollingFileLogger({
      fs,
      logsDir: dir,
      now: () => new Date("2026-12-24T08:00:00.000Z"),
    });
    logger.info("probe", "req-log-export-16", "mobile.logs", {
      apiKey: "zz-apikey",
      amount: "amt-4242",
      balance: "bal-9999",
      merchant: "shop-sentinel",
      cardLast4: "card-7788",
      prompt: "prompt-body-zz",
      reasoning: "reason-chain-zz",
      note: "可见备注",
    });
    await logger.flush();
    const stored = decodeText(fs.readBytes(path.join(dir, "flowbook-2026-12-24.log")) ?? new Uint8Array());
    const exported = await logger.exportMergedLogs("req-log-export-16");
    for (const secret of SECRETS) {
      expect(stored.includes(secret)).toBe(false);
      expect(exported.includes(secret)).toBe(false);
    }
    expect(stored).toContain("req-log-export-16");
    expect(stored).toContain("可见备注");
    expect(exported).toContain("req-log-export-16");
    expect(exported).toContain("log_export_done");
  });
});
