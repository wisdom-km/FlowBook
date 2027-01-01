export type WireObject = ReadonlyMap<string, string | WireObject>;

// The tool protocol needs only objects, strings and positive integer tokens.
// Decode keys before checking duplicates, and keep number tokens until validation.
export function readWireObject(source: string, nested = false): WireObject | null {
  const token = /[ \t\r\n]*("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|[1-9][0-9]*|[{}:,])/y;
  function next(): string | undefined {
    return token.exec(source)?.[1];
  }
  function object(first: string | undefined, allowNested: boolean): WireObject | null {
    if (first !== "{") return null;
    const fields = new Map<string, string | WireObject>();
    let key = next();
    if (key === "}") return fields;
    while (key?.startsWith('"')) {
      const decoded: string = JSON.parse(key);
      if (fields.has(decoded) || next() !== ":") return null;
      const value = next();
      const field = value === "{" && allowNested ? object(value, false) :
        value && (value.startsWith('"') || /^[1-9]/.test(value)) ? value : null;
      if (field === null) return null;
      fields.set(decoded, field);
      const separator = next();
      if (separator === "}") return fields;
      if (separator !== ",") return null;
      key = next();
    }
    return null;
  }
  const fields = object(next(), nested);
  return fields && /^[ \t\r\n]*$/.test(source.slice(token.lastIndex)) ? fields : null;
}

export function stringToken(value: string | WireObject | undefined): unknown {
  return typeof value === "string" && value.startsWith('"') ? JSON.parse(value) : undefined;
}
