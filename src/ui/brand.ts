// The department's name as cse.nd.edu sets it — the University in small
// capitals over the department (DGS 2026-12-22) — for the band at the top of
// both pages and the head of the loading card and the opening dialog, so the
// three read as one place.
import { el } from './dom.ts';
import { isEmbedded } from './embed.ts';

export function brandLockup(): HTMLElement {
  return el(
    'div',
    { class: 'eyebrow' },
    el('span', { class: 'eyebrow-univ' }, 'University of Notre Dame'),
    el('span', { class: 'eyebrow-dot' }, ' · '),
    el('span', { class: 'eyebrow-dept' }, 'Computer Science and Engineering'),
  );
}

/** The navy head of a card shown before the page itself. None in a frame: the
 * host page carries the department's name there. */
export function cardBrand(tool: string): HTMLElement | null {
  return isEmbedded() ? null : el('div', { class: 'card-brand' }, brandLockup(), el('p', { class: 'card-tool' }, tool));
}
