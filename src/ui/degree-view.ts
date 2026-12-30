// Which degree the course rules are shown for (DGS 2026-12-29: “if the view is not given in
// the url, ask whether students are PhD or MSCSE. If the view is given, give different
// views.”). The address says it, and nothing else does: `?view=phd`, `?view=mscse`, or
// `?view=all` for the two side by side. So a reload, a bookmark and a copied link keep it,
// the links from the self-check bring the student's own, and nothing is stored in the
// browser. Every choice below is a real link to this page with the other view in its
// address; a plain click on it draws the page again in place (course-rules.ts).
import { type DegreeView, degreeViewOf } from './course-answers.ts';
import { el } from './dom.ts';

/** The view of the page on screen. Each list is drawn only once its address names one. */
export const viewHere = (): DegreeView => degreeViewOf(window.location.search) ?? 'all';

const NAME: Record<DegreeView, string> = { phd: 'Ph.D.', mscse: 'MSCSE', all: 'Both degrees' };

/** Where the question's skip link leads: no place in the lists. */
const QUESTION = 'degree';

/** This page's address with another view. The rest stays: the search and the filters (the
 * list drops those its new view has no column for), a frame's own parameters, and — from the
 * question, which stands where a link to one course has not arrived yet — that course. */
function viewHref(view: DegreeView, answers: boolean): string {
  const { pathname, search, hash } = window.location;
  const params = new URLSearchParams(search);
  params.set('view', view);
  return `${pathname}?${params.toString()}${answers && hash !== `#${QUESTION}` ? hash : ''}`;
}

function viewLink(view: DegreeView, answers: boolean, attrs: Record<string, string>, ...children: (Node | string)[]): HTMLAnchorElement {
  const a = el('a', { ...attrs, href: viewHref(view, answers), 'data-view': view }, ...children);
  // The list writes its filters into the address a moment after they change: read again
  // when the link is about to be used, or copied.
  for (const press of ['pointerdown', 'focus', 'contextmenu', 'click']) a.addEventListener(press, () => a.setAttribute('href', viewHref(view, answers)));
  return a;
}

/** “Rules for: Ph.D. | MSCSE | Both degrees”, beside the page's title. On paper only the
 * one the page was printed for is left. */
export function degreeSwitch(view: DegreeView): HTMLElement {
  return el(
    'nav',
    { class: 'degree-switch', 'aria-label': 'Degree' },
    el('span', { class: 'degree-label' }, 'Rules for: '),
    el(
      'span',
      { class: 'degree-options' },
      ...(['phd', 'mscse', 'all'] as const).map((v) =>
        v === view ? el('span', { class: 'degree-option', 'aria-current': 'true', tabindex: '-1', 'data-key': 'view.here' }, NAME[v]) : viewLink(v, false, { class: 'degree-option', 'data-key': `view.${v}` }, NAME[v]),
      ),
    ),
  );
}

/** The question itself, in the lists' place, in the self-check's own words. */
export function degreeQuestion(): HTMLElement {
  const choice = (view: DegreeView, head: string, sub: string): HTMLElement =>
    viewLink(view, true, { class: 'degree-choice', 'data-key': `view.${view}` }, el('span', { class: 'degree-choice-head' }, head), el('span', { class: 'degree-choice-sub' }, sub));
  return el(
    'section',
    { class: 'degree-question', id: QUESTION, tabindex: '-1' },
    el('h2', {}, 'Which degree are you working toward?'),
    el('p', { class: 'muted' }, 'You will see the course rules for that degree. You can switch at any time.'),
    el('div', { class: 'degree-choices' }, choice('phd', 'Ph.D. in Computer Science and Engineering', 'Handbook §4'), choice('mscse', 'M.S. in Computer Science and Engineering (MSCSE)', 'Handbook §3')),
    el('p', { class: 'muted small' }, 'Faculty and staff: ', viewLink('all', true, { 'data-key': 'view.all' }, 'see the rules for both degrees'), '.'),
  );
}
/** Before the question, for a keyboard: past the band. */
export const questionSkipLink = (): HTMLElement => el('a', { class: 'skip-link', href: `#${QUESTION}` }, 'Skip to the question');
