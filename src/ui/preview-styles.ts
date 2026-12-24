// The transcript previews' stylesheet, loaded with the transcript readers
// (2026-12-24, DGS: "make the app and the course site more lightweight"). Its
// rules draw nothing before a student has clicked Import and picked a file, so
// the first load does without them.
//
// Both change handlers (nd-upload.ts, external-upload.ts) wait for it together
// with the PDF reader's own files, inside the same try: when it cannot load, the
// row says what it says for a reader that could not, and offers the reload when
// a newer version replaced the page (app-updated.ts, DGS 2026-12-05).

let sheet: Promise<unknown> | undefined;

/** Resolves once the sheet is on the page. One that could not load is asked for
 * again at the next import. (Chrome asks again for a reader's own file too;
 * Safari remembers that one as failed until the page is reloaded.) */
export function previewStyles(): Promise<unknown> {
  return (sheet ??= load().catch((e: unknown) => {
    sheet = undefined;
    throw e;
  }));
}

/** Vite adds the <link> on the first import() only and lets a later one pass
 * without waiting, which would draw a preview with no styles. So after a failure
 * a copy of that <link>, in its place, asks for the file again. */
function load(): Promise<unknown> {
  const link = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href*="style-preview"]');
  if (link === null) return import('../style-preview.css');
  return new Promise((ready, refuse) => {
    const copy = link.cloneNode() as HTMLLinkElement;
    copy.onload = ready;
    copy.onerror = () => refuse(new Error('style-preview.css could not load'));
    link.replaceWith(copy);
  });
}
