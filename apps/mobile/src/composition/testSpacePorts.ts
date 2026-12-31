import { localDay, isSafeRelativePath, domainError, err, ok, type AiGatewayPort, type FxRatePort, type SecretStorePort } from "@flowbook/core";
import type { SqlExecutor } from "../adapters/sqlite/sqlDriver";
import type { FileSystemPort } from "../adapters/storage/fileSystemPort";

function fenced<T extends object>(target: T, active: () => boolean): T {
  return new Proxy(target, {
    get(value, key) {
      const member: unknown = Reflect.get(value, key);
      if (typeof member !== "function") return member;
      return (...args: unknown[]) => {
        if (!active()) throw new Error("TestSpaceExpired");
        return Reflect.apply(member, value, args);
      };
    },
  });
}

export function fenceTestDatabase(db: SqlExecutor, active: () => boolean): SqlExecutor {
  return fenced(db, active);
}
export function fenceTestFiles(fs: FileSystemPort, root: string, active: () => boolean): FileSystemPort {
  const base = root.replace(/\/$/, "");
  const local = (path: string): string => {
    if (!active()) throw new Error("TestSpaceExpired");
    if (path === base || path === root) return path;
    if (!path.startsWith(base + "/")) throw new Error("TestSpacePathRejected");
    const relative = path.slice(base.length + 1).replace(/\/$/, "");
    const decoded = decodeURIComponent(relative);
    if (!isSafeRelativePath(relative) || !isSafeRelativePath(decoded) || relative.includes("%")) {
      throw new Error("TestSpacePathRejected");
    }
    return path;
  };
  return {
    readBytes: path => fs.readBytes(local(path)),
    writeBytes: (path, bytes) => fs.writeBytes(local(path), bytes),
    exists: path => fs.exists(local(path)),
    list: path => fs.list(local(path)),
    remove: path => fs.remove(local(path)),
    rename: (from, to) => fs.rename(local(from), local(to)),
    mkdir: path => fs.mkdir(local(path)),
  };
}
export const testSecrets: SecretStorePort = {
  async getSecret() { return null; },
  async setSecret() { throw new Error("TestSpaceOffline"); },
  async deleteSecret() { throw new Error("TestSpaceOffline"); },
};
const financeFixtures = new Map([
  ["合成账户余额核验", { queryKind: "balances", scope: "all" }],
  ["合成账单净额核验", { queryKind: "bills", period: "current_month" }],
  ["合成订阅折算核验", { queryKind: "subscriptions", period: "current_year" }],
]);

const labPostings = new Map([
  ["今天用A1实际付了12.50元合成午餐，帮我记账", { direction: "expense", directionSource: "实际付了", amountMinor: 1250,
    amountSource: "12.50元", description: "合成午餐" }],
  ["今天A1实际收到50.75元合成咨询费，帮我记账", { direction: "income", directionSource: "实际收到", amountMinor: 5075,
    amountSource: "50.75元", description: "合成咨询费" }],
  ["合成午餐今天用A1实际付了12.50元，也帮我记账", { direction: "expense", directionSource: "实际付了", amountMinor: 1250,
    amountSource: "12.50元", description: "合成午餐" }],
] as const);

export const testGateway: AiGatewayPort = {
  async verifyPersonalPosting({ text }) {
    const fixture = labPostings.get(text as Parameters<typeof labPostings.get>[0]);
    return fixture ? { verdict: "allow", direction: fixture.direction, scope: "single", settlement: "occurred", intent: "record", currency: "CNY" }
      : { verdict: "deny" };
  },
  async *proposeAssistantTool(request) {
    const posting = labPostings.get(request.text as Parameters<typeof labPostings.get>[0]);
    if (posting && request.sentAt) {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({ name: "ledger.post", arguments: {
        ...posting, date: localDay(new Date(request.sentAt)), dateSource: "今天",
        source: request.text, currency: "CNY", accountRef: "A1", commitment: "explicit", settlement: "occurred", scope: "single",
      } }) };
      yield { type: "complete" };
      return;
    }
    const finance = financeFixtures.get(request.text);
    if (finance) {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({
        name: "finance.read", arguments: { ...finance, source: request.text },
      }) };
      yield { type: "complete" };
      return;
    }
    if (request.recentReminderReference && request.sentAt) {
      const byUtterance = new Map<string, { name: string; arguments: object }>([
        ["改到下午三点", { name: "reminder.reschedule", arguments: {
          time: "15:00", reference: "R1", source: "下午三点", targetKind: "reference", targetSource: "改到",
        } }],
        ["后天也提醒", { name: "reminder.copy", arguments: { reference: "R1", source: "后天" } }],
        ["取消明天的", { name: "reminder.cancel", arguments: {
          reference: "R1", source: "明天的", targetKind: "reference", targetSource: "明天的",
        } }],
        ["撤销", { name: "reminder.undo", arguments: { reference: "R1", source: "撤销" } }],
      ]);
      const fixture = byUtterance.get(request.text);
      if (fixture) {
        yield { type: "start", transport: "json" };
        yield { type: "chunk", index: 0, text: JSON.stringify(fixture) };
        yield { type: "complete" };
        return;
      }
    }
    const value = /([0-9]+)(?:\.([0-9]{1,2}))?\s*元/.exec(request.text);
    const amount = value && /演练/.test(request.text) ? Number(value[1] + (value[2] ?? "").padEnd(2, "0")) : null;
    const reference = request.accountReferences?.find(ref => request.text.includes(ref)) ?? request.recentAccountReference;
    if (/算了|不查|不要|别查/.test(request.text) || (!amount && !reference)) {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({ kind: /算了|不查|不要|别查/.test(request.text) ? "none" : "answer",
        text: "这是本机测试替身的合成回复。" }) };
      yield { type: "complete" };
      return;
    }
    const transport = request.text.includes("看看") ? "native" : "json";
    const name = amount ? "ledger.simulate" : "account.lookup";
    const args = JSON.stringify(amount ? { amountMinor: amount, source: request.text } : { reference, source: request.text });
    yield { type: "start", transport, name };
    const payload = transport === "native" ? args : `{"name":"${name}","arguments":${args}}`;
    yield { type: "chunk", index: 0, text: payload.slice(0, 9) };
    yield { type: "chunk", index: 1, text: payload.slice(9) };
    yield { type: "complete" };
  },
  async streamChat(request) {
    return ok({ text: "这是本地测试回复。请从测试数据管理生成合成账单。", finishReason: "stop", truncated: false,
      model: "local_test_stub", gear: request.gear, outChars: 27, inChars: 0, reasoningChars: 0, durationMs: 0, httpStatus: 200 });
  },
  async extractVision() { return err(domainError("vision_rejected", "测试空间只使用内置合成数据。")); },
  async testModelConnection() { return err(domainError("gateway_failed", "测试空间禁用外部模型连接。")); },
};


export const testSettlementFx: FxRatePort = {
  async getRate(query) {
    const rateE6 = query.baseCurrency === "USD" ? 7_020_000 :
      query.baseCurrency === "HKD" ? 900_000 : query.baseCurrency === "CNY" ? 1_000_000 : null;
    if (!query.requireDateEvidence || query.quoteCurrency !== "CNY" || rateE6 === null) {
      return err(domainError("gateway_failed", "测试空间仅为双币估算提供合成报价。"));
    }
    return ok({ ...query, rateE6, source: "本机合成汇率", isFallback: false });
  },
};
