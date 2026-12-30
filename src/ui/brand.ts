// The University's mark and the department's name (DGS 2026-12-22: “put in the
// University's logo too”) — for the band at the top of both pages and the head
// of the loading card and the opening dialog, so the three read as one place.
//
// The mark is the University's own file, unmodified: the academic mark in white,
// which its rules allow on a dark ground without asking (the gold-and-white one
// needs Notre Dame Creative's permission), and under 768 px its white wordmark
// (https://onmessage.nd.edu/university-branding/website-requirements/minimum-web-standards/header-requirements/).
// style-base.css draws them — 200 px wide, a shield's width clear above and
// below. Never recolour, crop, redraw or animate one; a new file comes from the
// University (docs/CLAUDE-HANDOFF.md, “The design”). The University's name is in
// the page as text beside the picture: a screen reader reads it, and paper and a
// high-contrast screen show it instead of a white picture on white.
import { el } from './dom.ts';
import { isEmbedded } from './embed.ts';

/** The self-check's title: its heading, and the head of its loading card and of
 * its opening dialog (DGS 2026-12-26; “Graduate Degree Requirement Simulation
 * Tool” before). */
export const TOOL_NAME = 'Graduate Degree Simulation';
/** The software's name, where nothing around it says whose it is: LICENSE.md, the
 * README, the browser tab and the page without JavaScript (index.html), the emails,
 * the tab of the file Print makes (DGS 2026-12-26, in Korean: change the software's
 * name, the license and the rest to the new name; “ND CSE Degree Requirement
 * Progress Simulation” before). tests/one-name.test.ts holds them together. In
 * running text it is “the degree simulation tool”. “Self-check” stays the word for
 * the check itself — “This is a self-check, not an official audit” — and in the
 * subjects of the emails that ask for something or report a standing, where
 * “simulation” would read as a request that is not real. */
export const SOFTWARE_NAME = `CSE ${TOOL_NAME}`;

const ND_URL = 'https://www.nd.edu/';
/** The two names, for the band and for the file Print makes (results-page.ts). */
export const UNIVERSITY = 'University of Notre Dame';
export const DEPARTMENT = 'Computer Science and Engineering';

/** The mark, then the department's name. On the band the mark links to the
 * University, as its rules ask; on a card shown before the page it does not. */
export function brandLockup({ linked }: { linked: boolean }): HTMLElement {
  const name = el('span', { class: 'nd-mark-name' }, UNIVERSITY);
  return el(
    'div',
    { class: 'eyebrow' },
    linked ? el('a', { class: 'nd-mark', href: ND_URL, target: '_blank', rel: 'noopener noreferrer' }, name) : el('span', { class: 'nd-mark' }, name),
    el('span', { class: 'eyebrow-dot' }, ' · '),
    el('span', { class: 'eyebrow-dept' }, DEPARTMENT),
  );
}

/** The navy head of a card shown before the page itself. None in a frame: the
 * host page carries the department's name there. The loading card has the same
 * one, written as HTML (src/ui/loading-card.ts). */
export function cardBrand(tool: string): HTMLElement | null {
  return isEmbedded() ? null : el('div', { class: 'card-brand' }, brandLockup({ linked: false }), el('p', { class: 'card-tool' }, tool));
}
