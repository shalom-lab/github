export type ParsedSecrets = Record<string, string>;

export function parseSecretsText(raw: string, { skipEmpty = false } = {}): ParsedSecrets {
  const out: ParsedSecrets = Object.create(null);
  const seen = new Map<string, number>();
  function add(name: string, value: unknown, line: number) {
    const key = name.trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || /^github_/i.test(key)) {
      throw new Error(`第 ${line} 行名称无效，仅支持字母、数字和下划线，不能以数字或 GITHUB_ 开头`);
    }
    const upper = key.toUpperCase();
    if (seen.has(upper)) throw new Error(`第 ${line} 行与第 ${seen.get(upper)} 行的密钥名重复`);
    seen.set(upper, line);
    if (!["string", "boolean", "number"].includes(typeof value)) {
      throw new Error(`第 ${line} 行的值必须是字符串、数字或布尔值`);
    }
    if (!skipEmpty || String(value).trim()) out[key] = String(value);
  }

  if (raw.trimStart().startsWith("{")) {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(raw);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const line = /line (\d+)/.exec(message)?.[1];
      const position = /position (\d+)/.exec(message)?.[1];
      const number = line ?? raw.slice(0, Number(position ?? raw.length)).split("\n").length;
      throw new Error(`第 ${number} 行附近的 JSON 格式有误`);
    }
    // JSON.parse collapses duplicate properties. Walk the original string tokens
    // to retain their line numbers. Nested values are rejected by add().
    let line = 1;
    let offset = 0;
    for (const token of raw.matchAll(/"(?:[^"\\]|\\.)*"/g)) {
      const end = token.index + token[0].length;
      if (!/^\s*:/.test(raw.slice(end))) continue;
      line += raw.slice(offset, token.index).split("\n").length - 1;
      offset = token.index;
      const key = JSON.parse(token[0]);
      add(key, data[key], line);
    }
  } else {
    for (const [i, line] of raw.split(/\r?\n/).entries()) {
      const s = line.trim();
      if (!s || s.startsWith("#")) continue;
      const eq = s.indexOf("=");
      if (eq <= 0) throw new Error(`第 ${i + 1} 行应为 KEY=VALUE`);
      let value = s.slice(eq + 1).trim();
      if (value.length >= 2 && /^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
      add(s.slice(0, eq), value, i + 1);
    }
  }
  return out;
}

export function inspectSecrets(raw: string) {
  try {
    const values = parseSecretsText(raw);
    const keys = Object.keys(values).filter(k => values[k].trim());
    const empty = Object.keys(values).filter(k => !values[k].trim());
    return { values, keys, empty, error: "" };
  } catch (e) {
    return { values: {}, keys: [], empty: [], error: (e as Error).message };
  }
}
