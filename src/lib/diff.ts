export type DiffOpType = "equal" | "add" | "del";

export interface InlineToken {
  type: DiffOpType;
  value: string;
}

export interface LineDiffItem {
  type: DiffOpType;
  oldLineNo: number | null;
  newLineNo: number | null;
  text: string;
}

export interface SideBySideRow {
  left: {
    lineNo: number | null;
    type: "equal" | "del" | "empty";
    tokens: InlineToken[];
  };
  right: {
    lineNo: number | null;
    type: "equal" | "add" | "empty";
    tokens: InlineToken[];
  };
}

function lcsDiff<T>(a: T[], b: T[]): Array<{ type: DiffOpType; value: T }> {
  const n = a.length;
  const m = b.length;

  // Guard against huge inputs causing O(n*m) memory spikes
  if (n * m > 250000) {
    const fallback: Array<{ type: DiffOpType; value: T }> = [];
    const maxLen = Math.max(n, m);
    for (let i = 0; i < maxLen; i++) {
      if (i < n && i < m && a[i] === b[i]) {
        fallback.push({ type: "equal", value: a[i] });
      } else {
        if (i < n) fallback.push({ type: "del", value: a[i] });
        if (i < m) fallback.push({ type: "add", value: b[i] });
      }
    }
    return fallback;
  }

  const dp: Int32Array[] = Array.from(
    { length: n + 1 },
    () => new Int32Array(m + 1)
  );

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const result: Array<{ type: DiffOpType; value: T }> = [];
  let i = 0;
  let j = 0;

  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ type: "equal", value: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: "del", value: a[i] });
      i++;
    } else {
      result.push({ type: "add", value: b[j] });
      j++;
    }
  }

  while (i < n) {
    result.push({ type: "del", value: a[i] });
    i++;
  }
  while (j < m) {
    result.push({ type: "add", value: b[j] });
    j++;
  }

  return result;
}

function tokenizeInline(line: string): string[] {
  // Split into CJK single characters, English words, whitespace runs, or punctuation
  const matches = line.match(
    /[\u4e00-\u9fff\u3400-\u4dbf]|[^\s\u4e00-\u9fff\u3400-\u4dbf\w]+|\w+|\s+/g
  );
  return matches ?? [];
}

function mergeTokens(tokens: InlineToken[]): InlineToken[] {
  const merged: InlineToken[] = [];
  for (const token of tokens) {
    const last = merged[merged.length - 1];
    if (last && last.type === token.type) {
      last.value += token.value;
    } else {
      merged.push({ ...token });
    }
  }
  return merged;
}

function diffInlinePair(
  oldLine: string,
  newLine: string
): { leftTokens: InlineToken[]; rightTokens: InlineToken[] } {
  const ops = lcsDiff(tokenizeInline(oldLine), tokenizeInline(newLine));
  const leftTokens: InlineToken[] = [];
  const rightTokens: InlineToken[] = [];

  for (const op of ops) {
    if (op.type === "equal") {
      leftTokens.push({ type: "equal", value: op.value });
      rightTokens.push({ type: "equal", value: op.value });
    } else if (op.type === "del") {
      leftTokens.push({ type: "del", value: op.value });
    } else {
      rightTokens.push({ type: "add", value: op.value });
    }
  }

  return {
    leftTokens: mergeTokens(leftTokens),
    rightTokens: mergeTokens(rightTokens),
  };
}

export function computeTextDiff(original: string, modified: string): {
  unified: LineDiffItem[];
  sideBySide: SideBySideRow[];
  stats: { added: number; deleted: number; unchanged: number };
} {
  const oldLines = original === "" ? [] : original.split(/\r\n|\r|\n/);
  const newLines = modified === "" ? [] : modified.split(/\r\n|\r|\n/);

  const lineOps = lcsDiff(oldLines, newLines);

  const unified: LineDiffItem[] = [];
  let oldNo = 1;
  let newNo = 1;
  let added = 0;
  let deleted = 0;
  let unchanged = 0;

  for (const op of lineOps) {
    if (op.type === "equal") {
      unified.push({
        type: "equal",
        oldLineNo: oldNo++,
        newLineNo: newNo++,
        text: op.value,
      });
      unchanged++;
    } else if (op.type === "del") {
      unified.push({
        type: "del",
        oldLineNo: oldNo++,
        newLineNo: null,
        text: op.value,
      });
      deleted++;
    } else {
      unified.push({
        type: "add",
        oldLineNo: null,
        newLineNo: newNo++,
        text: op.value,
      });
      added++;
    }
  }

  // Pair consecutive deletions and additions for side-by-side rows
  const sideBySide: SideBySideRow[] = [];
  let idx = 0;
  while (idx < unified.length) {
    const item = unified[idx];
    if (item.type === "equal") {
      sideBySide.push({
        left: {
          lineNo: item.oldLineNo,
          type: "equal",
          tokens: [{ type: "equal", value: item.text }],
        },
        right: {
          lineNo: item.newLineNo,
          type: "equal",
          tokens: [{ type: "equal", value: item.text }],
        },
      });
      idx++;
      continue;
    }

    const dels: LineDiffItem[] = [];
    const adds: LineDiffItem[] = [];
    while (idx < unified.length && unified[idx].type !== "equal") {
      if (unified[idx].type === "del") {
        dels.push(unified[idx]);
      } else {
        adds.push(unified[idx]);
      }
      idx++;
    }

    const pairCount = Math.max(dels.length, adds.length);
    for (let k = 0; k < pairCount; k++) {
      const d = dels[k];
      const a = adds[k];
      if (d && a) {
        const { leftTokens, rightTokens } = diffInlinePair(d.text, a.text);
        sideBySide.push({
          left: { lineNo: d.oldLineNo, type: "del", tokens: leftTokens },
          right: { lineNo: a.newLineNo, type: "add", tokens: rightTokens },
        });
      } else if (d) {
        sideBySide.push({
          left: {
            lineNo: d.oldLineNo,
            type: "del",
            tokens: [{ type: "del", value: d.text }],
          },
          right: { lineNo: null, type: "empty", tokens: [] },
        });
      } else if (a) {
        sideBySide.push({
          left: { lineNo: null, type: "empty", tokens: [] },
          right: {
            lineNo: a.newLineNo,
            type: "add",
            tokens: [{ type: "add", value: a.text }],
          },
        });
      }
    }
  }

  return {
    unified,
    sideBySide,
    stats: { added, deleted, unchanged },
  };
}
