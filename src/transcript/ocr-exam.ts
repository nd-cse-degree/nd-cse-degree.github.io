// Two printings of one exam table. No translation or matching on title.
// Require an identical sequence of unique numeric codes, and concordant
// results. The existing secondCopyRows pass still handles deduplication.
const date = /^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])$/;
const code = /^(\d{5,12})\s{2,}/;
const stroke = /^[|I!l]$/;

export function examCopies(lines: string[], confidences: number[]) {
  const unchanged = { lines, confidences };
  if (!lines.some(l => /\bcredits\b.*\b(?:record|mark|grade)\b.*\bexam date\b/i.test(l))) return unchanged;
  const rows = lines.flatMap((line, i) => {
    const match = code.exec(line);
    return match ? [{ id: match[1]!, i, cells: line.split(/\s{2,}/) }] : [];
  });
  const count = rows.length / 2;
  if (count < 3 || !Number.isInteger(count)) return unchanged;
  const first = rows.slice(0, count);
  if (new Set(first.map(r => r.id)).size !== count || first.some((r, j) => r.id !== rows[count + j]!.id)) return unchanged;
  const updates = first.map(({ cells, i }, j) => {
    const other = lines[rows[count + j]!.i]!;
    const tail = /\s{2,}(\d{1,2})\s{2,}(\S+)\s{2,}((?:19|20)\d\d)[ -]+(\d\d)\s*»?\s*$/.exec(other);
    const [credits, mark, exam] = cells.slice(-3);
    if (cells.length < 5 || !credits || !mark || !exam || !tail ||
        (!stroke.test(credits) && credits !== tail[1])) return;
    const candidate = tail[3]! + '-' + tail[4]!;
    // A doubled separator digit leaves the same year and month on
    // both copies. Do not use a conflicting mark to recover credits.
    if (tail[2] !== mark && (stroke.test(credits) || exam.replace(/-0(\d\d)$/, '-$1') !== candidate)) return;
    if (!date.test(candidate) || (date.test(exam) && candidate !== exam)) return;
    return { i, cells, credits, value: tail[1]!, exam, candidate };
  });
  if (updates.filter(Boolean).length < Math.ceil(count * 2 / 3)) return unchanged;

  // Never turn a stroke into a credit. Take a legible number from the
  // other printing only if it also makes the entire printed total balance.
  const totals = lines.slice(first[0]!.i + 1, rows[count]!.i).flatMap(l => {
    const m = /^total credits(?:\s+[a-z]+)*\s*[: ]\s*(\d+)(?:\.0+)?\b/i.exec(l);
    return m ? [Number(m[1])] : [];
  });
  const sum = first.reduce((s, r, i) => s + Number(updates[i]?.value ?? r.cells[2]), 0);
  const balanced = totals.length > 0 && totals.every(n => n === sum);
  const out = [...lines];
  const scores = [...confidences];
  for (const u of updates) {
    if (!u) continue;
    const n = u.cells.length;
    if (balanced && stroke.test(u.credits)) u.cells[n - 3] = u.value;
    if (/^(?:19|20)\d\d[-./]\d{2,3}$/.test(u.exam) && !date.test(u.exam)) u.cells[n - 1] = u.candidate;
    if (u.cells[n - 3] === u.credits && u.cells[n - 1] === u.exam) continue;
    out[u.i] = u.cells.join('   ');
    scores[u.i] = Math.min(scores[u.i] ?? 0, 65);
  }
  return { lines: out, confidences: scores };
}
