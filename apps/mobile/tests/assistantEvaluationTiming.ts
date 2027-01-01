export function safeReturnedAssistantModel(value: unknown, key: string): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= 160 && !/[^A-Za-z0-9_./:-]/.test(value) &&
    !value.includes(key) ? value : undefined;
}
