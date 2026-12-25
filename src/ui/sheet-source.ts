// Where the rules live: the DGS's Google Spreadsheet, named and linked in the
// self-check's footer (DGS request, 2026-09-04). Students cannot open it — it is
// shared with faculty only — so the footer says so and points them at courses.html.
// The "Source: …" line that also stood under the dated line of every page went on
// 2026-12-25 (DGS): do not bring it back.
//
// The link itself comes from data/sheet-urls.json (`sheet_edit_url`), the ONE
// place the sheet's addresses are recorded; if the sheet is ever replaced, update
// that file and both the link here and the CSV fetch follow. The JSON import
// carries `with { type: 'json' }` because this module is also loaded by
// `node --test` (tests/sheet-source.test.ts), which requires the attribute;
// Vite accepts it too.
import sheetUrls from '../../data/sheet-urls.json' with { type: 'json' };
import { el } from './dom.ts';
import { handbookLink } from './handbook.ts';

/** The spreadsheet's title as it appears in Google Drive. */
export const SHEET_NAME = 'CSE-Degree-Checking-Rules'; // renamed from CSE-Degree-Audit-Rules on 2026-09-05 (DGS)

/** The human (edit/view) link — NOT one of the published-CSV links the app fetches. */
export const SHEET_EDIT_URL: string = sheetUrls.sheet_edit_url;

/** A link to the spreadsheet, opening in a new tab. */
function sheetLink(): HTMLAnchorElement {
  return el('a', { href: SHEET_EDIT_URL, target: '_blank', rel: 'noopener noreferrer' }, SHEET_NAME);
}

/** The self-check's footer explanation — deliberately short (DGS, 2026-09-04:
 *  readers, even faculty, do not need the sheet's internals): the data come
 *  from the DGS's rules spreadsheet, which is created based on the Graduate
 *  Studies Handbook (linked), only faculty can open it, and students see the
 *  same rules on the course rules page (which had a version of its own until
 *  trim review P-12, 2026-09-18). Returns the paragraph's children, so the
 *  footer can prepend its own opening sentence.
 *  `courseRules`: the course-rules link's attributes, from the caller's
 *  `siblingAnchorAttrs` — embedded, the ND course-rules page in the top
 *  window, never the app's own page inside the frame (DGS 2026-12-09). */
export function sheetSourceNote(courseRules: Record<string, string>): (string | Node)[] {
  return [
    // The sheet's keeper, not the decider: kept on the MSCSE tab, whose rewrite
    // turns a deciding "DGS" into "ADGS" (red-team RT-140, 2026-12-11).
    el('span', { 'data-keep-dgs': '' }, 'The data come from the DGS’s rules spreadsheet, '),
    sheetLink(),
    ', which is created based on the ',
    handbookLink(),
    '. ',
    el('strong', {}, 'The spreadsheet is accessible by faculty only'),
    '; ',
    'students see the same rules on the ',
    el('a', courseRules, 'course rules page'),
    '.',
  ];
}
