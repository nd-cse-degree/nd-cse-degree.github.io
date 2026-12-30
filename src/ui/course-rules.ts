// The three pages of course rules at work (DGS 2026-12-22): load the sheet, draw the
// list the address names, and go from one list to another. Each list has a page and an
// address of its own. Between them the page is not loaded again: the rules are here
// already, and a search is often finished on another list. A tab is a real link; a
// plain click on it draws the other list in place and puts its address in the browser's
// history, so Back, a reload and a copied address all work as between separate pages.
//
// Each page starts with the code of its own list (2026-12-24): src/courses.ts has the
// first list's, src/courses-reviewed.ts the other two's, and each hands it to
// `startCourseRules`. The other script, which then only hands over its lists, is fetched
// once the page's own list is drawn and the page is idle: from then on a tab waits for
// nothing and needs no connection. A press before that fetches it at once. When it cannot
// be fetched — no connection, or the site was replaced since the page was opened — the
// link is followed as any link is: that list's page starts afresh, so nothing has to be
// said, and it does no harm that the browser remembers a failed import for the life of a
// page. (vite.config.ts keeps the script out of the build's preload links: in Safari's
// engine one that failed left the page it starts blank, reload after reload.)
import type { NotreDameNow } from '../data/clock.ts';
import type { Rules } from '../data/types.ts';
import { applyContactOverrides } from './contacts.ts';
import { type CourseList, type DegreeView, LISTS, LIST_ORDER, degreeViewOf, listOfPath } from './course-answers.ts';
import { type GoToList, courseFrame, landOnHash, leaveList, plainClick } from './course-frame.ts';
import { degreeQuestion, questionSkipLink } from './degree-view.ts';
import { el } from './dom.ts';
import { isEmbedded, markEmbedMode, notifyEmbedHeight, postScrollTo, startHeightBroadcast } from './embed.ts';
import { whenIdle } from './idle.ts';
import { loadRulesWithCard } from './loading.ts';
import { startTheme } from './theme.ts';

type DrawList = (root: HTMLElement, rules: Rules, today: NotreDameNow, view: DegreeView, go?: GoToList) => void;
type Lists = Partial<Record<CourseList, DrawList>>;

/** The lists whose code this page has. */
const DRAW: Lists = {};
/** Fetches a list's code; false when it could not. Asked again, the browser answers
 * from what it has. */
async function bring(list: CourseList): Promise<boolean> {
  try {
    await (list === 'cse' ? import('../courses.ts') : import('../courses-reviewed.ts'));
  } catch {
    /* the answer says it */
  }
  return DRAW[list] !== undefined;
}

let started = false;
/** What each script calls with the lists it has. The page's own script, the first to
 * run, starts the page; one fetched later has nothing more to do. */
export function startCourseRules(lists: Lists): void {
  Object.assign(DRAW, lists);
  if (started) return;
  started = true;
  const app = document.querySelector<HTMLDivElement>('#app');
  if (!app) return;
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
  loadRulesWithCard(app, new Date().toISOString(), 'Graduate Course Rules').then(({ rules, today }) => showLists(app, rules, today));
}

/** The page while its address names no degree: the question, in the lists' place (DGS
 * 2026-12-29). The band and “Who to contact” are the lists' own. */
function askDegree(box: HTMLElement, rules: Rules, today: NotreDameNow): void {
  applyContactOverrides(rules.parameters);
  const frame = courseFrame(rules, today, 'the semester named here is wrong too');
  box.classList.add('asks-degree');
  box.append(questionSkipLink(), frame.masthead(), el('main', { id: 'main' }, degreeQuestion(), frame.contactsAtEnd), frame.footer());
}

function showLists(app: HTMLElement, rules: Rules, today: NotreDameNow): void {
  let here: CourseList | undefined;
  /** The degree the page on screen is for; none while it asks. */
  let shownFor: DegreeView | undefined;
  /** Counts the reader's moves: code that arrives after a later one draws nothing. */
  let move = 0;
  /** Draw a list into a box of its own, so that nothing of the last one — its
   * listeners on that box, its pending timers — acts on this one. */
  const show = (list: CourseList): void => {
    leaveList();
    here = list;
    shownFor = degreeViewOf(window.location.search);
    document.title = `${shownFor ? `${LISTS[list].name} — ` : ''}CSE Graduate Course Rules`;
    const box = document.createElement('div');
    box.className = 'course-list-page';
    app.classList.add('courses-page');
    app.replaceChildren(box);
    if (shownFor) DRAW[list]!(box, rules, today, shownFor, go);
    else askDegree(box, rules, today);
    notifyEmbedHeight(); // the page just went from one card, or another list, to its full height
  };
  // The question's answers and the switch beside the title (degree-view.ts): the same
  // list, drawn for that degree. An answer takes the question's place in the history, so
  // Back does not ask again; from one degree to the other is a step of its own.
  app.addEventListener('click', (e) => {
    const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[data-view]');
    if (!link || !plainClick(e)) return;
    try {
      window.history[shownFor ? 'pushState' : 'replaceState'](null, '', link.href);
    } catch {
      return; // a sandboxed page: the link loads the page with that address instead
    }
    e.preventDefault();
    move += 1;
    show(here!);
    document.querySelector<HTMLElement>('[data-key="view.here"]')?.focus({ preventScroll: true });
  });
  /** Go to a list whose code is here; false when the page may not. */
  const goNow: GoToList = (list, href, opts) => {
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
  const go: GoToList = (list, href, opts) => {
    const mine = ++move;
    if (DRAW[list]) return goNow(list, href, opts);
    void bring(list).then((came) => {
      if (mine === move && !(came && goNow(list, href, opts))) window.location.assign(href);
    });
    return true;
  };
  go.pressed = (list) => {
    if (!DRAW[list]) void bring(list);
  };
  window.addEventListener('popstate', () => {
    const list = listOfPath(window.location.pathname);
    const mine = ++move;
    if (list === here && degreeViewOf(window.location.search) === shownFor) return; // within one list the browser scrolls
    if (DRAW[list]) return show(list); // Back or Forward to another list, or to the other degree
    // …whose code is not here: this page was reloaded since. The address is that
    // list's already, so where the code cannot come, a reload has it.
    void bring(list).then((came) => {
      if (mine !== move) return;
      if (came) show(list);
      else window.location.reload();
    });
  });
  // An address changed by hand to another university or course of the list on screen
  // (the first page's rows are found by the browser itself).
  window.addEventListener('hashchange', () => {
    if (here !== 'cse') landOnHash();
  });
  const first = listOfPath(window.location.pathname);
  // The page's own script has its list, unless a host serves the page at an address that names none.
  const [mine = 'cse'] = LIST_ORDER.filter((list) => DRAW[list]);
  if (DRAW[first]) show(first);
  else void bring(first).then((came) => show(came ? first : mine));
  whenIdle(() => Promise.all(LIST_ORDER.filter((list) => !DRAW[list]).map(bring)));
}
