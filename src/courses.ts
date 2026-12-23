// Entry point for the public "which courses count" lists: courses.html (ND CSE
// courses), courses-non-cse.html and courses-non-nd.html (DGS 2026-12-22). Same
// rules loader as the audit page (live sheet → snapshot fallback); no student
// data is involved on these pages at all.
//
// Each list has a page and an address of its own. Between them the page is not
// loaded again: the rules are here already, and a search is often finished on
// another list. A tab is a real link; a plain click on it draws the other list in
// place and puts its address in the browser's history, so Back, a reload and a copied
// address all work as between separate pages.
import './style-base.css'; // the sheet both pages share (W4, 2026-10-22)
import './style-courses.css'; // this page's own rules — after the shared sheet, so its rules win ties
import type { NotreDameNow } from './data/clock.ts';
import type { Rules } from './data/types.ts';
import { type GoToList, landOnHash, leaveList } from './ui/course-frame.ts';
import { type CourseList, LISTS, listOfPath } from './ui/course-lists.ts';
import { loadRulesWithCard } from './ui/loading.ts';
import { renderCoursesPage } from './ui/courses-page.ts';
import { renderNonCsePage, renderNonNdPage } from './ui/reviewed-courses-page.ts';
import { startTheme } from './ui/theme.ts';
import { isEmbedded, markEmbedMode, notifyEmbedHeight, postScrollTo, startHeightBroadcast } from './ui/embed.ts';

const RENDER = { cse: renderCoursesPage, 'non-cse': renderNonCsePage, 'non-nd': renderNonNdPage } satisfies Record<CourseList, (root: HTMLElement, rules: Rules, today: NotreDameNow, go?: GoToList) => void>;

function startLists(app: HTMLElement, rules: Rules, today: NotreDameNow): void {
  let here: CourseList | undefined;
  /** Draw a list into a box of its own, so that nothing of the last one — its
   * listeners on that box, its pending timers — acts on this one. */
  const show = (list: CourseList): void => {
    leaveList();
    here = list;
    document.title = `${LISTS[list].name} — CSE Graduate Course Rules`;
    const box = document.createElement('div');
    box.className = 'course-list-page';
    app.classList.add('courses-page');
    app.replaceChildren(box);
    RENDER[list](box, rules, today, go);
    notifyEmbedHeight(); // the page just went from one card, or another list, to its full height
  };
  const go: GoToList = (list, href, opts) => {
    try {
      window.history.pushState(null, '', href);
    } catch {
      return false; // a sandboxed page: the link loads the other page instead
    }
    show(list);
    // A tab keeps the reader's place: the band is the same on all three, so the tabs
    // stay where they were. A link from further down, and an address that names the
    // list (a search on the first page), go to the other list's top.
    const toList = opts?.toList === true || href.includes('#');
    const target = document.querySelector<HTMLElement>(toList ? '#list, #all-courses' : '[data-key="list.here"]');
    if (toList && target) {
      if (isEmbedded()) postScrollTo(target); // the frame cannot scroll itself, and Safari does not scroll the page around it
      else target.scrollIntoView({ block: 'start' });
    }
    target?.focus({ preventScroll: true }); // where a screen reader goes on: the tab, or the list
    return true;
  };
  window.addEventListener('popstate', () => {
    const list = listOfPath(window.location.pathname);
    if (list !== here) show(list); // Back or Forward to another list; within one, the browser scrolls
  });
  // An address changed by hand to another university or course of the list on screen
  // (the first page's rows are found by the browser itself).
  window.addEventListener('hashchange', () => {
    if (here !== 'cse') landOnHash();
  });
  show(listOfPath(window.location.pathname));
}

const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  // ?embed=1 — this page inside someone else's (src/ui/embed.ts). Marked before
  // anything renders so the loading card is already trimmed, and the height
  // broadcast starts with it so the parent frame can size itself around the
  // loading card too, not only around the finished page.
  markEmbedMode();
  // Night mode (DGS 2026-10-04): Auto / Light / Dark, src/ui/theme.ts.
  startTheme();
  startHeightBroadcast();
  // The loading card (src/ui/loading.ts) shows progress and, on failure, suggests
  // reloading; it resolves with the live rules or the saved copy the student chose.
  loadRulesWithCard(app, new Date().toISOString(), 'Graduate Course Rules').then(({ rules, today }) => startLists(app, rules, today));
}
