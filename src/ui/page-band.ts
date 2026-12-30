// The pieces of the page frame that the self-check and the course rules both
// draw: the band's first line, the title with the semester beside it, and the
// clock banner. Apart from page-frame.ts,
// bodies unchanged, since 2026-12-24: that file is the self-check's own (its
// notices, its privacy text, its footer), and a file both pages use is downloaded
// whole by both — the course rules loaded all of it to draw these two.
import type { NotreDameNow } from '../data/clock.ts';
import { termLabel } from '../engine/term.ts';
import type { Program, Term } from '../engine/types.ts';
import { brandLockup } from './brand.ts';
import { clockNotice } from './clock-notice.ts';
import { el } from './dom.ts';
import { isEmbedded } from './embed.ts';
import { type SiblingPage, siblingAnchorAttrs } from './sibling-links.ts';
import { themeToggle } from './theme.ts';

/** The band's first line, the same on both pages (DGS 2026-12-22): the
 * department, the two pages as tabs — the one you are on marked, the other a
 * link — and the Auto · Light · Dark switch (night mode, DGS 2026-10-04 —
 * src/ui/theme.ts). In a frame the switch is alone on it: the host page has a
 * name and a menu of its own. The course-rules tab opens on this student's
 * degree view, as the sentence it replaced did (blue-team review 2026-10-17, U29).
 * The request check is neither page, and both tabs are links there (2026-12-29). */
export function mastheadTop(page: SiblingPage | undefined, program?: Program): HTMLElement {
  const embed = isEmbedded();
  const tab = (to: SiblingPage, label: string): HTMLElement =>
    to === page
      ? el('span', { class: 'site-tab', 'aria-current': 'page' }, label)
      : el('a', { class: 'site-tab', ...siblingAnchorAttrs(to, window.location.search, embed, to === 'course-rules' && program ? { view: program } : undefined) }, label);
  return el(
    'div',
    { class: 'masthead-top' },
    embed ? null : brandLockup({ linked: true }),
    embed ? null : el('nav', { class: 'site-nav', 'aria-label': 'Pages' }, tab('self-check', 'Degree simulation'), tab('course-rules', 'Course rules')),
    themeToggle(),
  );
}

/** “Current semester: Spring 2027” — the semester the page is for (DGS
 * 2026-12-26: the course pages should show it clearly, and the self-check the
 * same way). Beside the title; in a frame, which has no title of ours, at the
 * head of the notices. */
export function semesterLine(words: string, term: Term): HTMLElement {
  return el('p', { class: 'semester-line' }, `${words}: `, el('strong', {}, termLabel(term)));
}

/** The page's heading with that line beside it. In a frame the heading is for
 * screen readers and the document outline only (DGS 2026-09-16). */
export function titleLine(title: string, semester: HTMLElement): HTMLElement {
  if (isEmbedded()) return el('h1', { tabindex: '-1', class: 'visually-hidden' }, title);
  return el('div', { class: 'title-line' }, el('h1', { tabindex: '-1' }, title), semester);
}

/** The lasting "Today's date came from this device" notice (review R-6;
 * red-team RT-024): null when the date is Notre Dame's own. */
export function clockBanner(today: Pick<NotreDameNow, 'source' | 'zoneOk'>, isoDay: string, wrongToo: string): HTMLElement | null {
  const notice = clockNotice(today, isoDay, wrongToo);
  return notice ? el('div', { class: 'banner clock', role: 'note' }, el('strong', {}, notice.lead), notice.text) : null;
}
