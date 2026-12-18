// Text runs → visual lines, with two-column pages read column by column.
// Pure (no pdfjs, no DOM) so it is unit-tested with synthetic runs; pdf.ts
// feeds it the runs pdfjs extracts from each page.
//
// Why columns matter (2026-09-05): Banner-style official transcripts (IIT,
// Notre Dame's own official PDF, many others) print TWO independent columns
// per page — left column top to bottom, then the right column. Grouping runs
// by y alone splices the columns into one line ("CS 445 … 0.00 TR   CS 525 …
// 3.00 A" — a Fall 2013 course and a Spring 2014 course on the same line, with
// the right column's term header trailing a left-column course), and the
// parsers then attach the wrong term to a course or lose the second course.

/** One positioned text run from a page. x/y in PDF user units, y up. */
export interface Run {
  x: number;
  y: number;
  text: string;
  width: number;
  /** Drawn rotated (a diagonal watermark) — never body text. */
  rotated?: boolean;
}

/** A page's pdfjs text items → Runs in the page's READING orientation, plus
 * the page width in that orientation (2026-09-05).
 *
 * Two kinds of sideways pages exist. (1) Landscape transcripts stored with
 * /Rotate 90 (Northeastern): every item carries a rotated transform although
 * the reader sees upright text, and raw x/y are the un-rotated page's —
 * composing the item transform with the viewport's (which applies /Rotate)
 * gives device space, where upright text is upright again. (2) Pages whose
 * CONTENT is drawn sideways with no /Rotate (a Parchment official transcript
 * after re-saving; the sanitizer's output): every run then shares one 90°
 * direction in device space. So the dominant text direction is measured per
 * page and, when it is not left→right, the whole page is turned to make it
 * so. Either way y is flipped back to "up", so the rest of this module is
 * unchanged, and only text at odds with the page (a diagonal watermark, a
 * vertical label) keeps `rotated`. */
export function runsFromTextItems(
  items: readonly { str: string; transform: number[]; width?: number }[],
  viewport: { transform: number[]; width: number; height: number },
): { runs: Run[]; width: number } {
  const [m0, m1, m2, m3, m4, m5] = viewport.transform as [number, number, number, number, number, number];
  const placed: { x: number; y: number; text: string; width: number; ux: number; uy: number; axisAligned: boolean }[] = [];
  for (const item of items) {
    if (item.str.trim() === '') continue;
    const [a, b, c, d, e, f] = item.transform as [number, number, number, number, number, number];
    // device ← text  =  (device ← user) ∘ (user ← text)
    const da = a * m0 + b * m2;
    const db = a * m1 + b * m3;
    const dc = c * m0 + d * m2;
    const dd = c * m1 + d * m3;
    const dx = e * m0 + f * m2 + m4;
    const dy = e * m1 + f * m3 + m5;
    const len = Math.hypot(da, db) || 1;
    const ux = da / len; // unit text direction in device space (y down)
    const uy = db / len;
    // Axis-aligned = a multiple of 90°, with the up vector perpendicular —
    // or slanted no more than an italic's ~20° (DGS 2026-12-05: a record
    // whose term headers ("Fall <year>") are drawn oblique — a horizontal run
    // with a 12° shear — read as rotated and dropped as a watermark, so no
    // row had a year). A diagonal watermark is caught by its direction.
    const axisAligned = (Math.abs(ux) > 0.999 || Math.abs(uy) > 0.999) && Math.abs(dc * da + dd * db) < 0.35 * (len * Math.hypot(dc, dd) || 1);
    placed.push({ x: dx, y: dy, text: item.str, width: item.width ?? 0, ux, uy, axisAligned });
  }
  // Dominant direction: the 90° quadrant most runs share (0 = left→right).
  const quadrant = (r: { ux: number; uy: number }) => ((Math.round(Math.atan2(r.uy, r.ux) / (Math.PI / 2)) % 4) + 4) % 4;
  const counts = [0, 0, 0, 0];
  for (const r of placed) if (r.axisAligned) counts[quadrant(r)] = (counts[quadrant(r)] ?? 0) + 1;
  const dominant = counts.indexOf(Math.max(...counts));
  const total = counts.reduce((s, n) => s + n, 0);
  const turn = dominant !== 0 && total > 0 && counts[dominant]! >= 0.9 * total ? dominant : 0;
  // Rotate device coordinates so the dominant direction becomes left→right:
  // R = [[tx, ty], [-ty, tx]] for the dominant unit vector t.
  const tx = [1, 0, -1, 0][turn]!;
  const ty = [0, 1, 0, -1][turn]!;
  const width = turn % 2 === 0 ? viewport.width : viewport.height;
  const height = turn % 2 === 0 ? viewport.height : viewport.width;
  // The turned frame's origin: shift so coordinates stay within [0, width] × [0, height].
  const shiftX = turn === 1 ? 0 : turn === 2 ? viewport.width : turn === 3 ? viewport.height : 0;
  const shiftY = turn === 1 ? viewport.width : turn === 2 ? viewport.height : 0;
  const runs: Run[] = placed.map((r) => {
    const x = tx * r.x + ty * r.y + shiftX;
    const yDown = -ty * r.x + tx * r.y + shiftY;
    const rotated = !r.axisAligned || quadrant(r) !== turn;
    return { x, y: height - yDown, text: r.text, width: r.width, rotated };
  });
  return { runs: withoutOverprints(runs), width };
}

/** The same text drawn twice in the same place — a PDF that prints each run
 * twice, for a bolder look (DGS 2026-12-05: a Chinese record whose every
 * line read doubled, as an invented "SAMP004270 SAMP004270 …   3.0 3.0   81.5
 * 81.5" would): the second copy
 * is dropped, so the line reads once. Only a copy of the same text at the
 * same spot, within half a unit, goes; the same words elsewhere on the page
 * (a title every term, a header repeated per column) stay. */
export function withoutOverprints(runs: Run[]): Run[] {
  const seen = new Map<string, Run[]>();
  return runs.filter((r) => {
    const same = seen.get(r.text) ?? [];
    if (same.some((o) => Math.abs(o.x - r.x) <= 0.5 && Math.abs(o.y - r.y) <= 0.5 && Math.abs(o.width - r.width) <= 0.5)) return false;
    same.push(r);
    seen.set(r.text, same);
    return true;
  });
}

/** Drop text watermarks before any line grouping (2026-09-05; a UMass
 * transcript whose background repeats "University of Massachusetts Amherst"
 * read only 6 courses — the tiles merged into course lines and broke the
 * column split). Two signals, both position-based so no wording is assumed:
 *   1. rotated runs — diagonal watermarks; transcript text is never rotated;
 *   2. a phrase (≥ 6 letters) repeated ≥ 6 times on the page at ≥ 3 different
 *      x positions — a tiled background. Real repeats (a thesis-credit title
 *      every term, "Good Standing") sit in ONE column, i.e. at one or two x
 *      positions, so they survive. */
export function dropWatermarks(runs: Run[]): Run[] {
  // Signal 3 (2026-09-05, Duke / UC San Diego): a security band drawn as ONE
  // run that repeats a phrase across the page ("DUKE UNIVERSITY ? DUKE
  // UNIVERSITY ? DUKE …"). Such a run merges with whatever real line shares
  // its baseline, so it is dropped outright.
  const upright = runs.filter((r) => !r.rotated && !isRepeatedPhraseRun(r.text));
  const norm = (r: Run) => r.text.replace(/\s+/g, ' ').trim().toLowerCase();
  const bucket = (r: Run) => Math.round(r.x / 4);
  // A field label — word runs a word space apart that end with a colon, "QTR
  // ATTEMPTED:", "CUM GRADED AT:" — sits at the same places in every term's
  // totals block (DGS 2026-12-06: a record printing five such blocks, whose
  // labels passed for a tiled background and went, leaving "QTR <n> <n>
  // GPA:" to read as a course). A watermark's phrase never ends with a colon,
  // so a label's words are never a tile.
  const labelWords = new Set<Run>();
  let phrase: Run[] = [];
  // Within a phrase (its values may sit a single space from their labels,
  // "ATTEMPTED: <n> EARNED: <n>"), a run ending with a colon is a label,
  // and so are the words just before it ("CUM GRADED AT:").
  const closePhrase = () => {
    phrase.forEach((r, i) => {
      if (!/:\s*$/.test(r.text)) return;
      labelWords.add(r);
      for (let k = i - 1; k >= 0 && /^[\p{L}.&/'-]+$/u.test(phrase[k]!.text.trim()); k--) labelWords.add(phrase[k]!);
    });
    phrase = [];
  };
  for (const r of [...upright].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const last = phrase[phrase.length - 1];
    if (last === undefined || Math.abs(last.y - r.y) > 2 || r.x - (last.x + last.width) > 8 || r.x < last.x) closePhrase();
    phrase.push(r);
  }
  closePhrase();
  // phrase → x bucket → how many times it sits there
  const grid = new Map<string, Map<number, number>>();
  for (const r of upright) {
    if (labelWords.has(r)) continue;
    const key = norm(r);
    if ((key.match(/[a-z]/g) ?? []).length < 3) continue;
    const at = grid.get(key) ?? new Map<number, number>();
    at.set(bucket(r), (at.get(bucket(r)) ?? 0) + 1);
    grid.set(key, at);
  }
  const tiled = new Set<string>();
  for (const [key, at] of grid) {
    const total = [...at.values()].reduce((s, n) => s + n, 0);
    const letters = (key.match(/[a-z]/g) ?? []).length;
    // Six-letter phrases tile at ≥ 3 x positions; a SHORT word ("COPY",
    // 2026-09-05) must repeat more, at ≥ 4 positions — column headers ("HRS")
    // and subject codes sit at one or two x positions and survive.
    // F4 (transcript accuracy program, Batch B 2026-10-09): a tile's positions
    // are the ones it repeats DOWN the page at (≥ 2 occurrences in the x
    // bucket). Alberta's page 2 printed the header word "Units" at two x
    // positions under five term headings AND once each in three GPA lines of
    // running text ("… / 9.0 units taken = 3.1", whose x shifts with the
    // numbers before it): thirteen occurrences at five positions passed for
    // a tile and the header lost its "Units" / "Taken" runs. A lone
    // occurrence at its own x never made a tile — the keep rule below already
    // spares it — so it does not count toward the positions either.
    const repeatedAt = [...at.values()].filter((n) => n >= 2).length;
    if ((letters >= 6 && total >= 6 && at.size >= 3) || (total >= 8 && repeatedAt >= 4)) tiled.add(key);
  }
  if (tiled.size === 0) return upright;
  // A tiled phrase is dropped only where it repeats down the page; a lone
  // occurrence at its own x — the genuine header naming the university — stays.
  // A phrase whose occurrences mostly CONTINUE a line of text is a word of
  // the content, not a tile (2026-12-09: a word recurring in course titles —
  // "Lexicon I", "Third Level Lexicon II", invented — seven runs at four x
  // positions passed for a tile, and five titles lost it): such a run sits a
  // word's gap from another word on its baseline. A watermark's tile, even
  // one laid across a row, seldom does.
  const continuesText = (r: Run): boolean =>
    upright.some((o) => o !== r && norm(o) !== norm(r) && /\p{L}/u.test(o.text) && Math.abs(o.y - r.y) <= 1 && (Math.abs(o.x - (r.x + r.width)) <= 6 || Math.abs(r.x - (o.x + o.width)) <= 6));
  for (const key of [...tiled]) {
    const runsOf = upright.filter((r) => !labelWords.has(r) && norm(r) === key);
    if (runsOf.length > 0 && 2 * runsOf.filter(continuesText).length >= runsOf.length) tiled.delete(key);
  }
  // …and so is a column header's word, repeated over every table of the page
  // (DGS 2026-12-17: a two-column page whose course tables, totals blocks and
  // transfer table each print "Attempted   Earned   …   Points" — six runs
  // at three x positions, read as a tile, and the header that was left no
  // longer fitted its rows). A header word sits beside the SAME word, a
  // column apart, on two lines in three or more; a watermark's tile lands
  // beside whatever text it overlays (a "COPY" tile beside a subject column
  // meets that column on half its lines). Its steady neighbour must not be a
  // tile itself.
  const besides = (r: Run): Set<string> =>
    new Set(upright.filter((o) => o !== r && Math.abs(o.y - r.y) <= 1 && Math.abs(o.x - r.x) <= 160 && (norm(o).match(/[a-z]/g) ?? []).length >= 3 && !tiled.has(norm(o))).map(norm));
  for (const key of [...tiled]) {
    const runsOf = upright.filter((r) => !labelWords.has(r) && norm(r) === key);
    if (runsOf.length < 3) continue;
    const counts = new Map<string, number>();
    for (const r of runsOf) for (const n of besides(r)) counts.set(n, (counts.get(n) ?? 0) + 1);
    if ([...counts.values()].some((n) => 3 * n >= 2 * runsOf.length)) tiled.delete(key);
  }
  if (tiled.size === 0) return upright;
  const isTile = (r: Run): boolean => !labelWords.has(r) && tiled.has(norm(r)) && (grid.get(norm(r))?.get(bucket(r)) ?? 0) >= 2;
  const tiles = upright.filter(isTile);
  // The rest of a band drawn tile by tile (DGS 2026-12-05, a Duke record: the
  // institution's name in tile runs with a "•" run between them, and the tile
  // the page edge cuts — "TATE" at the band's left end, "EXAMPLE ST" at its
  // right, for "EXAMPLE STATE"). Left behind, those pieces joined the course
  // rows on the band's baseline ("TATE ABC • 501K …", so the row's code no
  // longer opened its line) and
  // stood between a title and its second line. On the baseline of a dropped
  // tile, a run of separators alone goes, and so does a band's OUTERMOST run
  // — left of its first tile, right of its last — when it is a piece of the
  // phrase (its end, or its start); a grade or a word of a course row that
  // shares the baseline sits between the tiles, and stays.
  const pieces = new Set<Run>();
  const bands = new Map<number, Run[]>();
  for (const t of tiles) bands.set(Math.round(t.y), [...(bands.get(Math.round(t.y)) ?? []), t]);
  for (const [y, band] of bands) {
    const first = Math.min(...band.map((t) => t.x));
    const last = Math.max(...band.map((t) => t.x + t.width));
    const phrases = [...new Set(band.map(norm))];
    for (const r of upright) {
      if (Math.abs(r.y - y) > 1.5 || isTile(r)) continue;
      const text = norm(r);
      if (/^[•·∙●◦|]+$/.test(text.replace(/\s+/g, ''))) pieces.add(r);
      else if (r.x + r.width <= first + 1 && phrases.some((p) => p.length > text.length && p.endsWith(text))) pieces.add(r);
      else if (r.x >= last - 1 && phrases.some((p) => p.length > text.length && p.startsWith(text))) pieces.add(r);
    }
  }
  return upright.filter((r) => !isTile(r) && !pieces.has(r));
}

/** The phrase a run repeats (≥ 8 letters, at least twice), or undefined.
 * Any 12-character window that recurs later in the run defines the unit —
 * a band cut at the page edge may start mid-phrase ("… SAN DIEGO ? UNIVERSITY
 * OF CALIFORNIA, SAN DIEGO ? UNIVERSITY OF CALIF"). */
export function repeatedPhrase(text: string): string | undefined {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length < 24) return undefined;
  const starts = [0, ...[...t.matchAll(/ /g)].map((m) => m.index + 1)].filter((i) => i < t.length / 2);
  for (const i of starts) {
    const head = t.slice(i, i + 12);
    if (head.length < 12) break;
    const j = t.indexOf(head, i + 6);
    if (j === -1) continue;
    const unit = t.slice(i, j);
    if ((unit.match(/[A-Za-z]/g) ?? []).length < 8) continue;
    return unit.replace(/^[\s?•·*|,-]+|[\s?•·*|,-]+$/g, '').trim();
  }
  return undefined;
}

/** True for a run whose text is a phrase repeated across it — a watermark
 * band, never a transcript line. */
export function isRepeatedPhraseRun(text: string): boolean {
  return repeatedPhrase(text) !== undefined;
}

/** The institution a page's watermark names, when its repeated phrase (a
 * band) contains an institution word — so a transcript whose only clean
 * mention of the university is the watermark (UC San Diego) still gets a
 * university guess (2026-09-05). */
export function watermarkInstitution(runs: Run[]): string | undefined {
  const INSTITUTION_RE = /universit|institute of technology|polytechnic|college/i;
  const seen = new Map<string, number>();
  for (const r of runs) {
    const unit = repeatedPhrase(r.text);
    if (!unit || !INSTITUTION_RE.test(unit)) continue;
    seen.set(unit, (seen.get(unit) ?? 0) + 1);
  }
  let best: string | undefined;
  for (const [unit, n] of seen) if (best === undefined || n > (seen.get(best) ?? 0)) best = unit;
  return best;
}

/** Group runs into visual lines: same y (2-unit tolerance), sorted
 * left-to-right, with wide horizontal gaps rendered as three spaces so column
 * boundaries survive into the text (the parsers split cells on 2+ spaces). */
export function groupLines(runs: Run[]): string[] {
  return groupLineRuns(runs).map((l) => l.text);
}

/** `groupLines` with the runs each line was built from, in reading order
 * (OCR step 11, 2026-10-09): the OCR path builds its runs from word boxes
 * that each carry the engine's confidence, and a line's confidence is the
 * least of its words' — so it needs to know which runs made which line. The
 * objects are the caller's own (never copied), so a caller may look them up. */
export function groupLineRuns(runs: Run[], options: { joinDrift?: boolean } = {}): { text: string; runs: Run[] }[] {
  const lines: { text: string; runs: Run[] }[] = [];
  const sorted = [...runs].sort((a, b) => b.y - a.y || a.x - b.x);
  // ONE TEXT ITEM PER GLYPH (2026-10-08, from two insideND unofficial
  // transcripts the DGS redacted and provided, measured structure-only — a
  // re-saved or redacted PDF can come out this way): every letter is its own
  // item, with a separate space item between words.
  // Joined with a space each, "University of Notre Dame" read as
  // "U n i v e r s i t y o f N o t r e D a m e" and the import rejected the
  // transcript as not Notre Dame's. In those files letters of one word touch
  // (gap −0.4…+0.4 units) and words are ≥ 2 units apart, so where most of a
  // LINE's runs are single characters (80%, over at least two runs — F4,
  // Batch B 2026-10-09: the page-level 60% rule left a page between 40% and
  // 59% glyphs reading letter-spaced words, and joined a word-level line on
  // a glyph page), runs that touch (≤ 1 unit) are joined with no space.
  // Word-level lines — where most runs are words — read exactly as before.
  // On a page that is itself mostly glyphs (60% of 20 or more runs — the
  // insideND pages measure 75–77%, so a quarter of their runs are words) a
  // line is joined at half (F4 review, 2026-10-09): "F a l l 2023 Main G R"
  // and "G P A 3.500" — six glyph runs beside two word runs, three beside
  // one — are glyph lines the 80% test alone missed. The page's share never
  // joins a word-level line (two word runs, 0%): such a line on a glyph page
  // keeps its spaces, as pinned.
  const singles = (rs: Run[]) => rs.filter((r) => r.text.trim().length === 1).length;
  const glyphPage = runs.length >= 20 && singles(runs) >= 0.6 * runs.length;
  let current: Run[] = [];
  const textOf = (line: Run[]): string => {
    const glyphLine = line.length >= 2 && (singles(line) >= 0.8 * line.length || (glyphPage && singles(line) >= 0.5 * line.length));
    let text = '';
    let cursor = -Infinity;
    for (const r of line) {
      const gap = r.x - cursor;
      if (text !== '') text += gap > 8 ? '   ' : glyphLine && gap <= 1 ? '' : ' ';
      text += r.text;
      cursor = r.x + r.width;
    }
    return text.trim();
  };
  const flush = () => {
    if (current.length === 0) return;
    current.sort((a, b) => a.x - b.x);
    lines.push({ text: textOf(current), runs: current });
    current = [];
  };
  for (const r of sorted) {
    if (current.length > 0 && Math.abs(current[0]!.y - r.y) > 2) flush();
    current.push(r);
  }
  flush();
  if (!options.joinDrift) return lines;
  // A row whose cells sit at slightly different heights (DGS 2026-12-16: a
  // scanned record re-typeset by its OCR software, each word drawn where the
  // scan had it, a row's code, title and grade 2 units above its credits and
  // hours, or its grade and status 2 units below the rest) comes out as two
  // lines of pieces: "XQ·· TITLE   GRADE   STATUS" over "4   60". The
  // pieces are one line again when:
  //  - the page is such a re-typeset page: half of its lines of two runs or
  //    more, and five at least, hold words a quarter unit or more apart in
  //    height, where a page a program wrote puts a line's words on one
  //    baseline (a header printed on two lines stays two, for the reader);
  //  - one piece lies wholly left of the other, the row split at one point,
  //    or is figures only (an hours cell below its row, between its credits
  //    and its code): a header printed on two lines, its second line's words
  //    under the first line's, never is;
  //  - the whole line spans no more than `DRIFT_JOIN_UNITS` of height, and no
  //    run of one piece overlaps a run of the other across the page (two
  //    printed lines are a line's height apart, 8 units and more).
  // Text-layer pages only (`pageLayout`'s option), and never a scanner's
  // invisible layer (`pdf.ts`): that one is read as flagged, with OCR offered.
  const joined: { text: string; runs: Run[] }[] = [];
  const top = (rs: Run[]) => Math.max(...rs.map((r) => r.y));
  const bottom = (rs: Run[]) => Math.min(...rs.map((r) => r.y));
  const several = lines.filter((l) => l.runs.length >= 2);
  const jittered = several.filter((l) => top(l.runs) - bottom(l.runs) > 0.25).length;
  if (several.length < 5 || jittered * 2 < several.length) return lines;
  const apart = (a: Run[], b: Run[]) => a.every((x) => b.every((y) => x.x + x.width <= y.x + 0.5 || y.x + y.width <= x.x + 0.5));
  const leftOf = (a: Run[], b: Run[]) => Math.max(...a.map((r) => r.x + r.width)) <= Math.min(...b.map((r) => r.x)) + 0.5;
  const figures = (a: Run[]) => a.every((r) => /^\d{1,3}(?:[.,]\d{1,2})?$/.test(r.text.trim()));
  for (const line of lines) {
    const prev = joined[joined.length - 1];
    if (
      prev !== undefined &&
      Math.max(top(prev.runs), top(line.runs)) - Math.min(bottom(prev.runs), bottom(line.runs)) <= DRIFT_JOIN_UNITS &&
      apart(prev.runs, line.runs) &&
      (leftOf(prev.runs, line.runs) || leftOf(line.runs, prev.runs) || figures(prev.runs) || figures(line.runs))
    ) {
      const merged = [...prev.runs, ...line.runs].sort((a, b) => a.x - b.x);
      joined[joined.length - 1] = { text: textOf(merged), runs: merged };
    } else joined.push(line);
  }
  return joined;
}

/** The most height one line's runs may span when pieces split by their
 * drift are joined (`groupLineRuns`'s `joinDrift`): the 2 units runs of a
 * line may differ by, and a quarter-line more. */
const DRIFT_JOIN_UNITS = 3.5;

/** Split a page's runs into its text columns — `[runs]` for an ordinary page,
 * `[left, right]` for a two-column layout. Deliberately conservative: every
 * test below must hold, so a single-column TABLE (course rows whose right
 * half is credits / grade / points) is never split:
 *   1. a vertical band near the middle (40–60% of the page width) that at most
 *      2% of the runs cross — full-width headers and footers are tolerated,
 *      but course titles that run past the middle are not;
 *   2. both sides hold at least 30% of the runs;
 *   3. the right column's left edge is WORDY: at least five runs starting
 *      there contain a four-letter word (term headers, "College of …",
 *      "Ehrs:", "Good Standing"), of at least three different texts, and
 *      the right half is not more than 75% numbers and grades. A table's
 *      right half starts with numbers ("3.000"), one-letter grades or one
 *      repeated header ("Attempted"), so it fails this test.
 * Runs that cross the band (headers) stay with the left column, where they
 * were read first. */
export function splitColumns(runs: Run[], pageWidth: number, hint?: ColumnHint): Run[][] {
  return columnLayout(runs, pageWidth, hint).columns;
}

/** Where a two-column page's columns meet (F4, Batch B 2026-10-09): the gap's
 * x and the right column's left edge — handed to the NEXT page, whose runs may
 * be too few for the full test (a Banner transcript's last page often holds
 * one term in each column and nothing else). */
export interface ColumnHint {
  gapX: number;
  rightEdge: number;
}

/** `splitColumns` with the layout it found: the columns, and the hint for the
 * next page (this page's gap when it was found, else the hint the page split
 * by, else none). */
export function columnLayout(runs: Run[], pageWidth: number, hint?: ColumnHint): { columns: Run[][]; hint?: ColumnHint } {
  const repeated = repeatedHeaderColumns(runs);
  if (repeated !== undefined) return { columns: repeated };
  const found = findColumnLayout(runs, pageWidth);
  if (found !== undefined) return { columns: splitAt(runs, found), hint: found };
  // A SHORT page — under the 40 runs the full test needs — splits at the
  // previous page's gap only when its runs line up with that layout: at least
  // 30% of its baselines hold a run that begins within 12 units of the hinted
  // right edge (a Banner row is six runs and the two columns share their
  // baselines, so neither runs nor "the first run of a line" is the measure),
  // those runs include two different WORDY texts (a term header, "Ehrs:",
  // "Good Standing" — the full test's wordy-edge evidence; a numbers column
  // that happens to sit at the hinted edge has none), nothing (bar a rule
  // or a "CONTINUED" banner) crosses the gap, AND both sides show what a
  // course column holds (F4 review, 2026-10-09 — a one-column label/value
  // block, "Degree Awarded:   Bachelor of Science" / "Conferred:   May 20,
  // 2024", lines up with the hint too: labels left, wordy values at the
  // edge, nothing crossing; split, the conferral line parted from its date
  // and the same-line evidence rule of 2026-09-03 could no longer read the
  // award): a term header, a course code or number, a column header word, a
  // running total or a Banner section title — left of the gap on a baseline
  // that also holds a run at the edge, and among the runs at the edge
  // (`courseColumnEvidence`). A one-column last page (Banner's legend page:
  // full-width prose, nothing beginning at the right edge) fails these tests
  // and is read whole, as before.
  // Banner's last page (DGS 2026-12-05, an Illinois record): the left column
  // carries on with the record's terms, the right holds only the closing
  // TRANSCRIPT TOTALS block and its END OF TRANSCRIPT banner — too few runs
  // there for the full test, too many on the page for the short-page test
  // below. Read whole, the totals were read into the course rows beside them
  // (a row followed on its line by "TOTAL TRANSFER" and its figures) and the merged header line
  // mapped every grade after it to the points. With the previous page's gap:
  // a right side that names that closing block, a left side that is a course
  // column, and a gap (nearly) nothing crosses, the page is the same two
  // columns. A record of two careers closes its first one so too, beside that
  // career's last rows (DGS 2026-12-08: read whole, its transfer-credit box
  // took the rows beside it for another school's).
  if (hint !== undefined && runs.length >= 40) {
    const words = joinWords(runs);
    const right = words.filter((r) => r.x >= hint.gapX - 2);
    const left = words.filter((r) => r.x < hint.gapX - 2);
    const crossing = words.filter((r) => !DECORATIVE_RE.test(r.text) && r.x < hint.gapX - 2 && r.x + r.width > hint.gapX + 2).length;
    if (crossing <= Math.max(2, runs.length * 0.02) && right.some((r) => BANNER_CLOSING_RE.test(r.text) || CAREER_CLOSING_RE.test(r.text)) && courseColumnEvidence(left)) {
      return { columns: splitAt(runs, hint), hint };
    }
  }
  // A page of the year-banded grid `yearBands` reads (DGS 2026-12-05): the
  // previous page's gap, a year header with nothing right of the gap at its
  // height, and the two sides' rows on the same baselines.
  if (hint !== undefined && runs.length >= 40) {
    const split = splitAt(runs, hint);
    if (split.length === 2 && yearBands(groupLineRuns(split[0]!), groupLineRuns(split[1]!)) !== undefined) return { columns: split, hint };
  }
  if (hint !== undefined && runs.length > 0 && runs.length < 40) {
    const words = joinWords(runs);
    const baselines = words.filter((r, i, all) => i === 0 || Math.abs(all[i - 1]!.y - r.y) > 2).length; // joinWords sorts by y
    const atEdge = words.filter((r) => Math.abs(r.x - hint.rightEdge) <= 12);
    const edgeBaselines = new Set(atEdge.map((r) => Math.round(r.y / 2)));
    const baselinesAtEdge = edgeBaselines.size;
    const wordyAtEdge = new Set(atEdge.filter((r) => /[A-Za-z]{4}/.test(r.text)).map((r) => r.text.trim())).size;
    const crossing = words.filter((r) => !DECORATIVE_RE.test(r.text) && r.x < hint.gapX - 2 && r.x + r.width > hint.gapX + 2).length;
    const leftOnEdgeBaselines = words.filter((r) => r.x < hint.gapX - 2 && edgeBaselines.has(Math.round(r.y / 2)));
    const continues = courseColumnEvidence(leftOnEdgeBaselines) && courseColumnEvidence(atEdge);
    if (baselinesAtEdge >= 2 && baselinesAtEdge >= 0.3 * baselines && wordyAtEdge >= 2 && crossing === 0 && continues) {
      return { columns: splitAt(runs, hint), hint };
    }
  }
  return { columns: [runs] };
}

/** What a transcript's course column prints, as the hinted split's positive
 * evidence (F4 review, 2026-10-09): a term header ("Spring 2021", "Term:
 * Fall 2013"), a Banner section title or running total ("INSTITUTION
 * CREDIT", "Ehrs: 6.00 …", "Good Standing"), a course code ("ACMS 60850",
 * "CS-610") or a subject run followed within 40 units on its baseline by the
 * course number ("CS" "610" — Banner prints the two in separate runs). A
 * label ("Degree Awarded:", "Term:"), a degree name, a date or a number
 * alone is none of these. */
const TERM_HEADER_RE = /\b(?:fall|spring|summer|autumn|winter)\s+(?:19|20)\d{2}\b/i;
const SECTION_OR_TOTAL_RE = /^(?:ehrs|gpa-hrs|qpts|overall|good\s+standing|dean'?s\s+list|term\s+(?:gpa|totals?)|current\s+term|cumulative|institution\s+credit|transfer\s+credit|transcript\s+totals|courses?\s+in\s+progress)\b/i;
const COURSE_CODE_RE = /^[A-Z]{2,5}[- ]?\d{3,5}[A-Z]{0,2}$/;
const SUBJECT_RUN_RE = /^[A-Z]{2,5}$/;
const COURSE_NUMBER_RE = /^(?!(?:19|20)\d{2}$)\d{3,5}[A-Z]{0,2}$/;
function courseColumnEvidence(runs: Run[]): boolean {
  for (const r of runs) {
    const text = r.text.trim();
    if (TERM_HEADER_RE.test(text) || SECTION_OR_TOTAL_RE.test(text) || COURSE_CODE_RE.test(text)) return true;
    if (SUBJECT_RUN_RE.test(text) && runs.some((n) => Math.abs(n.y - r.y) <= 2 && n.x > r.x && n.x - (r.x + r.width) <= 40 && COURSE_NUMBER_RE.test(n.text.trim()))) return true;
  }
  return false;
}

/** A year header in a column: an academic year, a semester or a season
 * word with a year ("Academic Year 2030-2031", "Fall 2031"). */
const YEAR_BAND_RE = /\b(?:academic\s+year|semester|term|fall|spring|autumn|winter|summer)\b.*\b(?:19|20)\d{2}\b|\b(?:19|20)\d{2}\b.*\b(?:academic\s+year|semester|term|fall|spring|autumn|winter|summer)\b/i;
/** Two columns that are ONE table under year headers (DGS 2026-12-05, a
 * Chinese record: "Academic Year 2030-2031" printed in the left column, the
 * year's courses filling both columns below it on shared baselines, the next
 * year's header lower down). Read column by column, every right-hand course
 * took the last year of the left column. The page is read band by band: from
 * each year header to the next, the left column's lines and then the right
 * column's. Only when every such header has nothing in the right column at
 * its height, the right column names no year of its own, and the two columns
 * share most baselines — a Banner page, whose columns are independent, has
 * its own headers in its right column and text beside its left ones.
 * Undefined when the page is not such a grid. */
export function yearBands(left: { text: string; runs: Run[] }[], right: { text: string; runs: Run[] }[]): { text: string; runs: Run[] }[] | undefined {
  const yOf = (l: { runs: Run[] }) => l.runs[0]?.y ?? 0;
  if (right.length < 5 || right.some((l) => YEAR_BAND_RE.test(l.text))) return undefined;
  const headers = left.filter((l) => YEAR_BAND_RE.test(l.text) && !right.some((r) => Math.abs(yOf(r) - yOf(l)) <= 2));
  if (headers.length === 0) return undefined;
  const shared = right.filter((r) => left.some((l) => Math.abs(yOf(l) - yOf(r)) <= 1.5)).length;
  if (shared < 0.6 * right.length) return undefined;
  // Banner's column break ("CONTINUED ON NEXT COLUMN" at the foot of the
  // left column, "… Information continued:" atop the right) says the right
  // column goes on from the left one's end (2026-12-09).
  if ([...left, ...right].some((l) => /\bcontinued\s+on\s+next\s+column\b|\binformation\s+continued\b/i.test(l.text))) return undefined;
  // Bands from the top: above the first header, then from each header down.
  const cuts = headers.map(yOf).sort((a, b) => b - a);
  const bandOf = (y: number) => cuts.filter((c) => y <= c + 0.5).length;
  // A year's courses fill both columns, so every band from a header down but
  // the last holds right-column lines (2026-12-09: a Banner page printed on a
  // line grid shares its baselines too, and its right column — the end of
  // the left column's last term — stopped above the left column's later term
  // headers; read band by band, those rows went under the first term).
  if (cuts.some((_, k) => (k < cuts.length - 1 || cuts.length === 1) && !right.some((r) => bandOf(yOf(r)) === k + 1))) return undefined;
  const out: { text: string; runs: Run[] }[] = [];
  for (let band = 0; band <= cuts.length; band++) {
    out.push(...left.filter((l) => bandOf(yOf(l)) === band), ...right.filter((r) => bandOf(yOf(r)) === band));
  }
  return out;
}

/** A page of THREE or more independent columns under one header row that
 * prints the same column heading once per column at an even spacing (DGS
 * 2026-12-05: a landscape record of four columns, each with its own
 * semester headers, "Course   Credit   Score   GPA" four times across the
 * page; the two-column split read it as two halves of two merged columns
 * each). The runs above the header are read first, whole; below it, each
 * column top to bottom, left to right. Undefined unless one baseline holds
 * one heading three or more times at gaps within 10 % of each other. */
export function repeatedHeaderColumns(runs: Run[]): Run[][] | undefined {
  const byLine = new Map<number, Run[]>();
  for (const r of runs) {
    if (r.rotated || !/\p{L}{2}/u.test(r.text) || /\d/.test(r.text)) continue;
    // One baseline within 2 units: a header's words may sit a unit apart
    // (DGS 2026-12-06).
    let key = [...byLine.keys()].find((k) => Math.abs(k - r.y) <= 2);
    if (key === undefined) key = r.y;
    byLine.set(key, [...(byLine.get(key) ?? []), r]);
  }
  // Every heading printed three or more times at an even spacing; the
  // columns are measured from the leftmost one (each group's first heading).
  let best: { y: number; xs: number[]; mean: number } | undefined;
  for (const [y, line] of byLine) {
    const counts = new Map<string, number[]>();
    for (const r of line) counts.set(r.text.trim(), [...(counts.get(r.text.trim()) ?? []), r.x]);
    const evenly: { text: string; xs: number[]; mean: number }[] = [];
    for (const [text, found] of counts) {
      if (found.length < 3) continue;
      const xs = found.sort((a, b) => a - b);
      const gaps = xs.slice(1).map((x, i) => x - xs[i]!);
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      if (mean < 60 || gaps.some((g) => Math.abs(g - mean) > 0.1 * mean)) continue;
      evenly.push({ text, xs, mean });
    }
    // A column's header is a group of headings, repeated whole: one word
    // repeated alone is no header (2026-12-09: a term-summary box, "Term
    // Units   Term Units   Term GPA Units   Term Grade Points   Term GPA",
    // prints "Term" three times at even gaps; read as three columns, every
    // course row under it lost its credits and title to the next column).
    for (const e of evenly) {
      if (!evenly.some((o) => o.text !== e.text && o.xs.length === e.xs.length && Math.abs(o.mean - e.mean) <= 0.05 * e.mean)) continue;
      if (best === undefined || e.xs[0]! < best.xs[0]!) best = { y, xs: e.xs, mean: e.mean };
    }
    // A table's header printed TWICE, side by side (DGS 2026-12-06: a record
    // flowing one table down two columns, "Course   Credit   Score   Term
    // Date of Exam" over each): three or more headings each printed twice at
    // one offset, one of them a term or a date — every row then carries its
    // own term, so reading the columns one after the other puts no row
    // under another's term (a side-by-side table of two semesters, whose
    // rows take the semester printed above them, has no such column and is
    // read as before).
    const doubled = [...counts.entries()].filter(([, found]) => found.length === 2).map(([text, found]) => ({ text, xs: [...found].sort((a, b) => a - b) }));
    for (const d of doubled) {
      const offset = d.xs[1]! - d.xs[0]!;
      if (offset < 120) continue;
      const same = doubled.filter((e) => Math.abs(e.xs[1]! - e.xs[0]! - offset) <= 3);
      if (same.length < 3 || !same.some((e) => /\b(?:term|semester|session|date)\b|学期|日期/i.test(e.text))) continue;
      const x0 = Math.min(...same.map((e) => e.xs[0]!));
      if (best === undefined || x0 < best.xs[0]!) best = { y, xs: [x0, x0 + offset], mean: offset };
    }
  }
  if (best === undefined) return undefined;
  const { y, xs } = best;
  // Each column begins where most lines under the first heading begin (the
  // commonest left edge left of it — a rule or a footnote further left is
  // not the column).
  const edges = new Map<number, number>();
  for (const r of runs) if (r.y < y - 2 && !r.rotated && r.x < xs[0]! && !/^[\W_]+$/.test(r.text)) edges.set(Math.round(r.x), (edges.get(Math.round(r.x)) ?? 0) + 1);
  if (edges.size === 0) return undefined;
  const edge = [...edges.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
  const offset = xs[0]! - edge;
  const starts = xs.map((x) => x - offset);
  const top = runs.filter((r) => r.y > y + 12);
  const columns: Run[][] = starts.map(() => []);
  for (const r of runs) {
    if (r.y > y + 12) continue;
    let at = 0;
    for (let k = 1; k < starts.length; k++) if (r.x >= starts[k]! - 2) at = k;
    columns[at]!.push(r);
  }
  return [top, ...columns];
}

function splitAt(runs: Run[], at: ColumnHint): Run[][] {
  const right = runs.filter((r) => r.x >= at.gapX - 2);
  const left = runs.filter((r) => r.x < at.gapX - 2);
  return repairStraddlers(left, right, at.gapX, Math.min(at.rightEdge, ...right.map((r) => r.x)));
}

/** Horizontal rules ("_____") and Banner's "CONTINUED ON NEXT COLUMN ****"
 * banners are drawn to the full column width and touch the gap; they say
 * nothing about the layout, so they do not count as crossings. */
const DECORATIVE_RE = /^[\W_]+$|CONTINUED ON/i; // covers "_____", "-----", "*****" boxes
/** Banner's closing banners, the right column of a record's last page. */
const BANNER_CLOSING_RE = /\*{3,}\s*(?:TRANSCRIPT\s+TOTALS|END\s+OF\s+TRANSCRIPT)\s*\*{3,}/i;
/** The same closing block on a record that prints a career's totals and its
 * end ("Undergraduate Career Totals", "End of Undergraduate Record" — DGS
 * 2026-12-08, a record of two careers, the first one's last page). */
const CAREER_CLOSING_RE = /\b(?:(?:undergraduate|graduate)\s+)?career\s+totals\b|\bend\s+of\s+(?:(?:undergraduate|graduate)\s+)?record\b/i;

/** The x of the vertical gap between a two-column page's columns (runs at
 * x ≥ gap − 2 belong to the right column), or undefined for a one-column
 * page. The three tests are described on `splitColumns`. Exported so the
 * transcript sanitizer (scripts/sanitize/) can de-identify column by column. */
export function findColumnGap(runs: Run[], pageWidth: number): number | undefined {
  return findColumnLayout(runs, pageWidth)?.gapX;
}

/** `findColumnGap` with the right column's left edge beside the gap. */
function findColumnLayout(runs: Run[], pageWidth: number): ColumnHint | undefined {
  if (runs.length < 40 || !(pageWidth > 0)) return undefined;
  // Some generators emit one run PER WORD (the DGS's synthetic Oregon State
  // transcript, 2026-09-20): a title such as "ALGORITHMS: DESIGN, ANALYSIS,"
  // then never "crosses" the middle, because no single word does. The
  // crossing test therefore reads word runs joined into phrases — the same
  // 8-unit gap that groupLines() treats as one space, so table cells (three
  // spaces apart) stay separate.
  const measurable = joinWords(runs).filter((r) => !DECORATIVE_RE.test(r.text));
  const tolerance = Math.max(2, runs.length * 0.02);
  // The gap is often only a few units wide, so every candidate position is
  // tried in turn and the first that passes all three tests wins.
  for (let x = pageWidth * 0.4; x <= pageWidth * 0.6; x += pageWidth / 200) {
    const crossing = measurable.filter((r) => r.x < x - 2 && r.x + r.width > x + 2).length;
    if (crossing > tolerance) continue;
    const right = runs.filter((r) => r.x >= x - 2);
    const left = runs.filter((r) => r.x < x - 2);
    if (right.length < runs.length * 0.3 || left.length < runs.length * 0.3) continue;
    // The column's left edge: the leftmost x where a SUBSTANTIAL share of
    // the right-hand runs start (2026-09-05) — not the single leftmost run (a
    // page number or letterhead), and not the busiest x (the title column).
    const buckets = new Map<number, number>();
    for (const r of right) buckets.set(Math.round(r.x / 4), (buckets.get(Math.round(r.x / 4)) ?? 0) + 1);
    const maxCount = Math.max(...buckets.values());
    const edgeBucket = Math.min(...[...buckets.entries()].filter(([, n]) => n >= Math.max(3, 0.2 * maxCount)).map(([b]) => b));
    const rightEdge = edgeBucket * 4;
    // The band between the candidate and that edge must be (nearly) empty —
    // otherwise the candidate sits inside the left column's last cells.
    if (right.filter((r) => r.x < rightEdge - 12).length > tolerance) continue;
    const wordyAtEdge = right.filter((r) => r.x >= rightEdge - 6 && r.x <= rightEdge + 12 && /[A-Za-z]{4}/.test(r.text));
    // A column of course codes and abbreviations ("CSE", "EE P", "QTR") has
    // few long words at its edge (DGS 2026-12-06: a record printing its latest
    // term at the top of the right column, read merged with the left one):
    // three distinct words suffice there when a term header ("Spring 2031")
    // opens a line near that edge (indented, as a term header often is,
    // within 15% of the page's width) — a wide table's right half never holds one.
    const termAtEdge = joinWords(right).some((r) => r.x >= rightEdge - 6 && r.x <= rightEdge + pageWidth * 0.15 && /^(?:fall|spring|summer|autumn|winter)\s+(?:19|20)\d{2}\b/i.test(r.text.trim()));
    if (wordyAtEdge.length < (termAtEdge ? 3 : 5)) continue;
    // A table header that straddles the candidate — "COURSE CODE   COURSE
    // TITLE" on the left of it, "UNITS TAKEN   MARK   GRADE" on the right,
    // on ONE baseline — says the page is one wide table whose short titles
    // leave a blank band (the ANU sample, 2026-09-26): its rows would
    // otherwise be read as titles first and numbers afterwards. Two real
    // columns each carry a complete header, or none at this baseline.
    if (headerStraddles(left, right)) continue;
    // Five copies of ONE word are a column header, not a column (the DGS's
    // synthetic transcripts, 2026-09-20): "Attempted" printed above every
    // term's numbers passed the test, and the page's credits and grades were
    // read after all its titles. A real text column starts with varied text
    // — term headers, "Ehrs:", a college name — so three distinct words are
    // asked for, and the right half must not be mostly numbers and grades.
    if (new Set(wordyAtEdge.map((r) => r.text.trim())).size < 3) continue;
    const numericOrGrade = right.filter((r) => /^[\d.,/]+$|^[A-Z][+\-]?$/.test(r.text.trim())).length;
    if (numericOrGrade > right.length * 0.75) continue; // a Banner column is ~half numbers (course numbers, credits, points)
    return { gapX: x, rightEdge };
  }
  return undefined;
}

const LEFT_HEADER_RE = /\b(?:course\s*(?:code|no\.?|number|id)|subj(?:ect)?|crs|title|description|module|unit\s+code)\b/i;
const RIGHT_HEADER_RE = /\b(?:units?(?:\s+taken)?|credits?|cred|crdt|hrs|hours|marks?|grade|grd|points?|pts|ects|attempted|earned|result)\b/i;
/** True when some baseline holds a code/title header left of the candidate
 * gap and a credits/grade header right of it, neither side complete. */
function headerStraddles(left: Run[], right: Run[]): boolean {
  const textAt = (runs: Run[], y: number) => runs.filter((r) => Math.abs(r.y - y) <= 2).map((r) => r.text).join('  ');
  for (const r of left) {
    if (!LEFT_HEADER_RE.test(r.text)) continue;
    const l = textAt(left, r.y);
    const rt = textAt(right, r.y);
    if (rt === '') continue;
    if (!RIGHT_HEADER_RE.test(l) && RIGHT_HEADER_RE.test(rt) && !LEFT_HEADER_RE.test(rt)) return true;
  }
  return false;
}

/** Runs on one baseline whose horizontal gap is a word space (≤ 8 units)
 * joined into one run, for the layout tests that ask "does this text cross
 * the middle of the page?". The runs themselves are left as they were. */
function joinWords(runs: Run[]): Run[] {
  const sorted = [...runs].sort((a, b) => b.y - a.y || a.x - b.x);
  const out: Run[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.y - r.y) <= 2 && r.x - (last.x + last.width) <= 8 && r.x >= last.x) {
      out[out.length - 1] = { ...last, text: `${last.text} ${r.text}`, width: r.x + r.width - last.x };
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

/** pdfjs occasionally merges a left column's last cell with the right
 * column's text on the same baseline into ONE run ("PTS R Fall 2018" — the
 * table header and the next column's term header). No split by position can
 * separate such a run, but when it ends with a term header that header is
 * the right column's: it is cut off and placed at the right column's edge, so
 * the right column's courses inherit the right term (2026-09-05). Other
 * straddlers stay with the left column, where they were read first. */
function repairStraddlers(left: Run[], right: Run[], gapX: number, rightEdge: number): Run[][] {
  const TERM_TAIL_RE = /\s+((?:Fall|Spring|Summer|Autumn|Winter)\s+(?:19|20)\d{2})\s*$/i;
  const repairedLeft: Run[] = [];
  const repairedRight = [...right];
  for (const r of left) {
    const m = r.x + r.width > gapX + 2 ? TERM_TAIL_RE.exec(r.text) : null;
    if (!m) {
      repairedLeft.push(r);
      continue;
    }
    const share = m[1]!.length / r.text.length;
    repairedLeft.push({ ...r, text: r.text.slice(0, m.index), width: r.width * (1 - share) });
    repairedRight.push({ x: rightEdge, y: r.y, text: m[1]!, width: r.width * share });
  }
  return [repairedLeft, repairedRight];
}

/** A page's runs → its lines: watermarks dropped, then column by column when
 * the page has two. `hint` is the previous page's column layout
 * (`pageLayout`), which a short last page may split by (F4, 2026-10-09). */
export function runsToLines(runs: Run[], pageWidth: number, hint?: ColumnHint): string[] {
  return pageLayout(runs, pageWidth, hint).lines;
}

/** `runsToLines` with the column layout to hand to the next page: callers
 * that read a document page by page (src/transcript/pdf.ts,
 * scripts/dev/pdf-lines-node.mts, src/transcript/ocr-lines.ts) pass each
 * page's `hint` to the next. `lineRuns[i]` holds the runs line `i` was built
 * from (the institution line a watermark contributes has none). */
/** Words a column header prints. */
const HEADER_WORD_RE = /^(?:course(?:\s+(?:name|title|code))?|credits?|score|marks?|grade(?:\s+points?)?|gpa|points?|term|semester|date(?:\s+of\s+exam(?:ination)?)?|title|name|units?|hours?)$/i;
/** A header word printed on a line of its own just above a header line — the
 * column's name set between two header lines (DGS 2026-12-06: a record
 * printing "GPA" between its Chinese and its English header lines, over the
 * column between "Score" and "Term") — joins the header line below it, at
 * its own x, where it overlaps none of that line's words. */
export function withHeaderWordsJoined(runs: Run[]): Run[] {
  const lines = new Map<number, Run[]>();
  for (const r of runs) lines.set(Math.round(r.y), [...(lines.get(Math.round(r.y)) ?? []), r]);
  const moved = new Map<Run, number>();
  for (const [y, line] of lines) {
    if (line.length > 4 || !line.every((r) => /^(?:gpa|grade\s+points?|points?)$/i.test(r.text.trim()))) continue;
    const below = [...lines.entries()].filter(([yb]) => yb < y && yb >= y - 16).sort((a, b) => b[0] - a[0])[0];
    if (below === undefined) continue;
    const [yb, header] = below;
    if (header.filter((r) => HEADER_WORD_RE.test(r.text.trim())).length < 3) continue;
    const overlaps = (r: Run) => header.some((h) => r.x < h.x + h.width && h.x < r.x + r.width);
    if (line.some(overlaps)) continue;
    for (const r of line) moved.set(r, yb);
  }
  return moved.size === 0 ? runs : runs.map((r) => (moved.has(r) ? { ...r, y: moved.get(r)! } : r));
}

export function pageLayout(runs: Run[], pageWidth: number, hint?: ColumnHint, options: { joinDrift?: boolean } = {}): { lines: string[]; lineRuns: Run[][]; hint?: ColumnHint } {
  const layout = columnLayout(withHeaderWordsJoined(dropWatermarks(runs)), pageWidth, hint);
  const columnLines = layout.columns.map((column) => groupLineRuns(column, options));
  const grouped = (columnLines.length === 2 ? yearBands(columnLines[0]!, columnLines[1]!) : undefined) ?? columnLines.flat();
  const lines = grouped.map((l) => l.text);
  const lineRuns = grouped.map((l) => l.runs);
  // A watermark that names the institution is worth one clean line at the
  // top of the page for the university guess (2026-09-05).
  const named = watermarkInstitution(runs);
  return { lines: named ? [named, ...lines] : lines, lineRuns: named ? [[], ...lineRuns] : lineRuns, ...(layout.hint !== undefined ? { hint: layout.hint } : {}) };
}
