// The loading card as each page's own HTML holds it (2026-12-29, DGS: “perform
// code optimization to make the app, sites, etc. more lightweight”). A page's
// script is its largest file, and the page was blank until it had arrived: 1.6 s
// on a slow phone connection, where this card, which needs only the stylesheet,
// is there after 0.6. The build writes it where a page's HTML says
// `<!-- loading-card: the page's name -->` (vite.config.ts), and
// src/ui/loading.ts takes the same card over, ticks its steps and says what went
// wrong — so what the card looks like is written here and nowhere else.
//
// Read by the build as well as by the page: no DOM here.
import { OPTIONAL_TABS, type SheetTab } from '../data/types.ts';
import { DEPARTMENT, UNIVERSITY } from './brand.ts';

/** The line in a page's HTML the build replaces with the card. */
export const LOADING_CARD_MARK = /<!-- loading-card: ([^<>]+?) -->/;

/** What the card calls the upper bound, in seconds: the loader's three attempts
 * for a tab end to end (src/data/load.ts ATTEMPT_TIMEOUTS_MS). */
export const BUDGET_S = 30;

/** The steps, in the order shown; a tab's step has the tab's own name. */
const STEPS = {
  clock: 'Checking today’s date at Notre Dame',
  connect: 'Connecting to the spreadsheet',
  courses: 'Reading the course list',
  noncse: 'Reading the non-CSE course list',
  parameters: 'Reading the parameters',
  categories: 'Reading the categories',
  external: 'Reading the course rules',
  universities: 'Reading the university list',
  check: 'Checking when the rules were last updated',
} as const satisfies Record<'clock' | 'connect' | SheetTab | 'check', string>;
export type StepName = keyof typeof STEPS;

/** The card, its first two steps under way. `tool` is the page's name, under the
 * department's; `sheetUrls` is data/sheet-urls.json: an optional tab has a step
 * once it is published, as the loader asks for it only then. */
export function loadingCardHtml(tool: string, sheetUrls: Readonly<Record<string, unknown>>): string {
  const names = (Object.keys(STEPS) as StepName[]).filter((name) => !(OPTIONAL_TABS as readonly string[]).includes(name) || Boolean(sheetUrls[name]));
  const step = (name: StepName): string => {
    const underWay = name === 'clock' || name === 'connect';
    return `<li data-step="${name}"${underWay ? ' class="active"' : ''}><span class="dot">${underWay ? '<span class="spin sm" aria-hidden="true"></span>' : ''}</span>${STEPS[name]} <span class="detail"></span></li>`;
  };
  return [
    // One polite live region. A timer rewrites the elapsed counter and the bar
    // inside it ten times a second (blue-team review 2026-10-17, U22):
    // role="status" implies aria-atomic="true", so every tick re-announced the
    // WHOLE card and drowned the step ticks the region is for. The counter and the
    // bar are hidden from assistive technology (the visual tick stays) and the card
    // announces only the line that changed. The card stays the region: one created
    // or filled later is often not announced at all.
    '<div class="load-card first" role="status" aria-live="polite" aria-atomic="false">',
    // The department and the page's own name, as the opening dialog that follows has
    // them (DGS 2026-12-22): the loading and the first question are one screen. In a
    // frame the host page carries them (style-base.css hides this there).
    `<div class="card-brand"><div class="eyebrow"><span class="nd-mark"><span class="nd-mark-name">${UNIVERSITY}</span></span><span class="eyebrow-dot"> · </span><span class="eyebrow-dept">${DEPARTMENT}</span></div><p class="card-tool">${tool}</p></div>`,
    // The bound is printed once, on the elapsed line under the bar, not here as well
    // (trim review 2026-09-18, P-92).
    '<div class="load-head"><span class="spin" aria-hidden="true"></span><div><strong>Loading the current course rules</strong><div class="load-sub">from the DGS’s Google Spreadsheet — usually a few seconds; a slow answer is asked for again</div></div></div>',
    `<ol class="steps">${names.map(step).join('')}</ol>`,
    '<div class="bar load-bar" aria-hidden="true"><i></i></div>',
    `<div class="elapsed" aria-hidden="true"><span>0.0</span> s elapsed · up to about ${BUDGET_S} s</div>`,
    '</div>',
  ].join('');
}
