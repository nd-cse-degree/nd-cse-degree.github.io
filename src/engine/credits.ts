// Printing credit counts (DGS 2026-09-08).
//
// Credits stopped being whole numbers when quarter-system universities began
// converting. The factor is the DGS Handbook's §3.14 pro-rata table, 0.66 for
// quarter hours (0.88 for trimester hours) — QUARTER_CREDIT_FACTOR in
// src/data/external.ts since 2026-10-04; it was 2/3 until 2026-09-12. The DGS
// chose to keep the exact product rather than round it, so the ARITHMETIC
// carries full precision — 4 quarter hours are 2.64 Notre Dame hours, and
// three such courses 7.92, not a rounded figure that would move the student
// against the §5.2 cap — and only the PRINTING is shortened. (Under 0.66 nine
// quarter hours are 5.94, not six: a student one quarter course from a
// threshold can land just short of it; the DGS ruled the arithmetic fine,
// policy review P1-units-4plus1-1, -2, -c6.) Everything a student reads goes
// through here.

/** A credit figure on the arithmetic's own grid: six decimals. Full precision
 * stays (above) — every real figure, a §3.14 product such as 2.64 or a value
 * the DGS typed such as 3.3, has at most a few decimals — but binary floating
 * point adds noise when they are added and subtracted (3 × 0.66 is
 * 1.9800000000000002; a cap's room after 1.98 + 2.64 + 2.64 is
 * 1.7399999999999989), and a sum that is exactly 24 came out as
 * 23.999999999999996, so the row printed "24 of 24 credits complete" and read
 * Not met (credit-transfer review 2026-10-28). Every converted credit, cap
 * room and sum the allocator keeps passes through here. */
export function exactCredits(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** A credit count as a student should read it: a whole number plain ("3"),
 * anything else to at most two decimals with no trailing zeros ("2.67",
 * "2.5"). Never scientific notation, never "2.6666666666666665". */
export function formatCredits(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const rounded = Number(n.toFixed(2));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
}

/** "1 credit", "3 credits", "2.67 credits": the noun decided on the printed
 * figure, so a pro-rata sum that prints "1" reads in the singular too
 * (red-team RT-019, 2026-12-10; DECISIONS 2026-10-14: a count of one reads in
 * the singular). */
export function creditsPhrase(n: number): string {
  const s = formatCredits(n);
  return `${s} ${s === '1' ? 'credit' : 'credits'}`;
}

/** A credit figure short of `limit` as formatCredits prints it — except that
 * it never prints as `limit` or more: 23.996 of 24 is cut to "23.99", not
 * rounded up to "24" beside a row that is not met (red-team RT-259; within a
 * millionth is reached, as thresholdStatus counts it). */
export function formatCreditsShortOf(n: number, limit: number): string {
  const s = formatCredits(n);
  return n < limit - 1e-6 && Number(s) >= limit ? formatCredits(Math.floor(n * 100) / 100) : s;
}

/** What a sum still lacks of `limit`: the rest of the figure printed beside it,
 * so the two add up (2.67 of 24 lacks 21.33) — and never nothing while the sum
 * is short: 23.997 of 24 is printed as 23.99 and lacks “0.01”. */
export function creditsLacking(n: number, limit: number): string {
  return formatCredits(exactCredits(limit - Number(formatCreditsShortOf(n, limit))));
}

/** "Four" for 4 — a title that spells its number (§4.3's residency). Digits
 * past ten. */
export function titleCountWord(n: number | undefined, handbook: number): string {
  const v = n ?? handbook;
  const words = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  return Number.isInteger(v) && v >= 0 && v <= 10 ? words[v]! : formatCredits(v);
}

/** "four" for 4 — a sentence's number, spelled as titleCountWord spells a
 * title's (red-team RT-141): the value the row reads, so a Parameters edit
 * reaches the notes, warnings and review requests that repeat the number, as
 * P4-data-5 made it reach the titles; the handbook's own number with the key
 * missing, as the titles do. */
export function countWord(n: number | undefined, handbook: number): string {
  return titleCountWord(n, handbook).toLowerCase();
}
