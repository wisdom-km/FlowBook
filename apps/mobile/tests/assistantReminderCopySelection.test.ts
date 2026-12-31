import { domainError, err } from "@flowbook/core";
import { expect, it } from "vitest";
import { boot, openEnv, switchTo } from "./phase14ScanFixture";

const originalTitle = "核对款项";

it.each([["native", false], ["json", false], ["native", true], ["json", true]] as const)(
  "requires selection when a %s copy provides no object quote (changed before confirmation: %s)", async (transport, changed) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool(request) {
      const name = "reminder.copy";
      const args = request.text.endsWith("原来不变") ? { reference: "R1", source: "后天", unexpected: true } :
        { reference: "R1", source: "后天" };
      if (transport === "native") yield { type: "start", transport, name };
      else yield { type: "start", transport };
      yield { type: "chunk", index: 0, text: JSON.stringify(transport === "native" ? args : { name, arguments: args }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await expect(controller.sendMessage("后天也提醒")).resolves.toMatchObject({ cards: [] });
  await controller.sendMessage(`提醒我明天9点${originalTitle}`);
  const before = controller.localReminders("2026-12");
  await expect(controller.sendMessage("后天也提醒，原来不变")).resolves.toMatchObject({ cards: [] });
  const reply = await controller.sendMessage("后天也提醒");
  if (!("cards" in reply)) throw new Error("missing selection");
  const [card] = reply.cards;
  expect(card).toMatchObject({ simulation: "pending", reminderCandidate: "2026-12-27 09:00 · 核对款项" });
  expect(card?.toolResult).toBeUndefined();
  await expect(controller.resolveAssistantReminder(card!.id, "confirm")).resolves.toBe("pending");
  await expect(controller.resolveAssistantReminder(card!.id, "select")).resolves.toBe("pending");
  expect(controller.localReminders("2026-12")).toEqual(before);
  if (changed) {
    await expect(controller.saveReminder({ ...before[0]!, time: "11:00" })).resolves.toMatchObject({ ok: true });
    await expect(controller.resolveAssistantReminder(card!.id, "confirm")).resolves.toBe("expired");
    expect(controller.localReminders("2026-12")).toEqual([{ ...before[0], time: "11:00", revision: 2 }]);
    return;
  }
  await expect(controller.resolveAssistantReminder(card!.id, "confirm")).resolves.toBe("confirmed");
  await expect(controller.resolveAssistantReminder(card!.id, "confirm")).resolves.toBe("confirmed");
  expect(controller.localReminders("2026-12")).toMatchObject([...before, { title: originalTitle, date: "2026-12-28", time: "09:00" }]);
  });

const cases = [
  { label: "JSON with a date included in the title", transport: "json", outcome: "confirm" },
  { label: "native with a date included in the title", transport: "native", outcome: "confirm" },
  { label: "confirmation cancelled", transport: "json", outcome: "cancel" },
  { label: "workspace changed before selection", transport: "json", outcome: "switch" },
  { label: "another title contains the original title", transport: "json", outcome: "reject", title: "核对款项复核" },
  { label: "explicit original date contradicts the quote", transport: "json", outcome: "reject", targetDate: "2026-12-29" },
  { label: "destination contradicts the quote", transport: "json", outcome: "reject", date: "2026-12-29" },
  { label: "multiple same-day reminders have the selected name", transport: "json", outcome: "ambiguous", ambiguous: true },
  { label: "reference with a separate exact title needs only one confirmation", transport: "json", outcome: "direct" },
  { label: "compact copy computes both dates from the user's quotes", transport: "json", outcome: "compact" },
  { label: "native copy uses the same four-field compact evidence", transport: "native", outcome: "compact" },
  { label: "compact copy recomputes a date quoted with its grammatical context", transport: "json", outcome: "compact", dateQuote: "明天的" },
  { label: "compact copy preserves the original clock when the quote only says to keep it", transport: "json", outcome: "compact", timeQuote: "时间一样" },
  { label: "compact copy rejects ambiguous new date evidence", transport: "json", outcome: "reject", compact: true, source: "今天或后天" },
] as const;

it.each(cases)("$label", async (test: {
  transport: "native" | "json"; outcome: string; title?: string; targetDate?: string; date?: string; ambiguous?: boolean; compact?: boolean; source?: string; dateQuote?: string; timeQuote?: string;
}) => {
  const { transport, outcome, title = originalTitle, targetDate, date = "2026-12-28", ambiguous, source = "后天", dateQuote = "明天" } = test;
  const compact = test.compact || outcome === "compact";
  const named = `明天的${title}`;
  const schedules: (string | undefined)[] = [];
  let requests = 0;
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      requests++;
      const name = "reminder.copy";
      const args = compact ? { reference: "R1", source, targetTitle: title, targetDateSource: dateQuote, targetTimeSource: test.timeQuote } :
        { reference: "R1", date, source, targetKind: outcome === "direct" ? "reference" : "explicit",
        targetSource: outcome === "direct" ? title : named, targetTitle: outcome === "direct" ? title : named,
        targetDate, targetDateSource: targetDate ? "明天" : undefined };
      if (transport === "native") yield { type: "start", transport, name };
      else yield { type: "start", transport };
      yield { type: "chunk", index: 0, text: JSON.stringify(transport === "native" ? args : { name, arguments: args }) };
      yield { type: "complete" };
    },
  }, { reminderAlarms: { async reconcile(id) { schedules.push(id); return "exact"; }, async exactSettings() {}, async allowNotifications() {} } });
  const { personalId, companyId } = boot(controller);
  if (ambiguous) await controller.saveReminder({ workspaceId: personalId, title: originalTitle, date: "2026-12-27", time: "10:00" });
  await controller.sendMessage(`提醒我明天9点${originalTitle}`);
  const before = controller.localReminders("2026-12");
  const schedulesBefore = [...schedules];
  const reply = await controller.sendMessage(outcome === "direct" ? `${title}，后天再排一份，时间一样` : `把${named}再排一份到${source}，时间一样`);
  if (!("cards" in reply)) throw new Error("missing assistant reply");
  expect(controller.localReminders("2026-12")).toEqual(before);
  if (outcome === "reject") {
    expect(reply.cards).toEqual([]);
  } else if (outcome === "direct" || outcome === "compact") {
    const [card] = reply.cards;
    expect(card).toMatchObject({ simulation: "pending", toolResult: expect.stringContaining("2026-12-28 09:00") });
    expect(card?.reminderCandidate).toBeUndefined();
    await expect(controller.resolveAssistantReminder(card!.id, "confirm")).resolves.toBe("confirmed");
    expect(controller.localReminders("2026-12")).toHaveLength(2);
    return;
  } else {
    expect(reply.cards).toEqual([]);
    expect(reply.text).toBe("请回复要复制的原提醒完整名称，以核对事项。");
    if (outcome === "switch") {
      switchTo(controller, companyId);
      switchTo(controller, personalId);
    }
    const selected = await controller.sendMessage(originalTitle);
    if (!("cards" in selected)) throw new Error("missing assistant reply");
    if (outcome === "switch" || outcome === "ambiguous") {
      expect(selected.cards).toEqual([]);
    } else {
      expect(requests).toBe(1);
      const preview = selected.cards[0]!;
      expect(preview).toMatchObject({ simulation: "pending", toolResult: expect.stringContaining("2026-12-27 → 2026-12-28 09:00") });
      expect(preview.reminderCandidate).toBeUndefined();
      expect(controller.localReminders("2026-12")).toEqual(before);
      if (outcome === "cancel") {
        await expect(controller.resolveAssistantReminder(preview.id, "cancel")).resolves.toBe("cancelled");
        await expect(controller.resolveAssistantReminder(preview.id, "confirm")).resolves.toBe("cancelled");
        expect(controller.localReminders("2026-12")).toEqual(before);
        return;
      }
      await expect(controller.resolveAssistantReminder(preview.id, "confirm")).resolves.toBe("confirmed");
      await expect(controller.resolveAssistantReminder(preview.id, "confirm")).resolves.toBe("confirmed");
      const [original, copy] = controller.localReminders("2026-12");
      expect(original).toEqual(before[0]);
      expect(copy).toMatchObject({ title: originalTitle, date: "2026-12-28", time: "09:00" });
      expect(schedules).toEqual([...schedulesBefore, copy!.id]);
      expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
      return;
    }
  }
  expect(controller.localReminders("2026-12")).toEqual(before);
  expect(schedules).toEqual(schedulesBefore);
});
