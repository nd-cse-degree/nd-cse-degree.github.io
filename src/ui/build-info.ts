// Which build of the app is running (DGS 2026-10-11, item 8): the git commit, its
// date, and whether the tree had uncommitted changes. The build writes it into
// each page's <head> (vite.config.ts `appBuildStamp`)
//   <meta name="app-build" content="fe64bda 2026-10-11" />
// and the page reads it there. Tests and scripts run the source directly,
// without a page, and read "dev".
//
// Never compiled into a script (2026-12-24). A script's file name is a hash of
// its content, and a script names the ones it loads; so a commit name inside the
// script both pages share gave every script a new name at every deploy, one
// that only edited a document or saved the rules sheet's copy included. The
// browser then had no use for its copies, and a page left open over such a
// deploy could no longer load its transcript reader (src/ui/app-updated.ts).
// Now a deploy renames only what changed and the files that name it, and one that
// changes no code renames nothing; the page itself is asked for on every visit
// anyway.

export interface AppBuild {
  /** Seven characters of the git commit, e.g. "fe64bda"; "dev" outside a build. */
  commit: string;
  /** The commit's date, YYYY-MM-DD; '' when unknown. */
  date: string;
  /** Built from a tree with uncommitted changes (never a deployed page). */
  modified: boolean;
}

/** The name of the page's <meta> that holds the build. */
export const APP_BUILD_META = 'app-build';

/** What that <meta> says: "fe64bda 2026-10-11", with " modified" after it for a
 * tree with uncommitted changes. Written by the build. */
export function buildMetaText(b: AppBuild): string {
  return `${b.commit}${b.date ? ` ${b.date}` : ''}${b.modified ? ' modified' : ''}`;
}

/** The same, read back; "dev" for no such text. */
export function buildFromMeta(text: string | null | undefined): AppBuild {
  const m = /^(\S+)(?: (\d{4}-\d{2}-\d{2}))?( modified)?$/.exec(text ?? '');
  return m ? { commit: m[1]!, date: m[2] ?? '', modified: m[3] !== undefined } : { commit: 'dev', date: '', modified: false };
}

export const APP_BUILD: AppBuild = buildFromMeta(
  typeof document === 'undefined' ? undefined : document.querySelector?.<HTMLMetaElement>(`meta[name="${APP_BUILD_META}"]`)?.content,
);
