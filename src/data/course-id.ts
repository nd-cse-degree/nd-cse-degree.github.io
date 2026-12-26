// The one spelling of a course id: upper case, one space between the subject
// and the number ("cse63801", "CSE  63801" → "CSE 63801"; DGS 2026-09-11, "let
// app ignore the case and space"). Its own module, with no imports, so the
// Parameters reader (params.ts) and the assembly (assemble.ts, which imports
// params.ts) can both use it (red-team RT-006, 2026-12-10).

// Remembered per id (efficiency, 2026-10-07): one render asks for the same
// few dozen ids several times per course (rule lookup, department, same-term
// check, the incomplete-id test) across two or three classify runs. A modest
// gain — classify of the Ph.D. example 15 → 7 µs; about 0.1–0.25 ms per render
// for a 40–86-course record. The answer depends on the id alone — if it ever
// takes a second input, the key must include it, or drop this cache. Capped so
// text typed into a box cannot grow it without limit.
const canonicalIds = new Map<string, string>();
export function canonicalCourseId(courseId: string): string {
  let id = canonicalIds.get(courseId);
  if (id === undefined) {
    if (canonicalIds.size >= 2000) canonicalIds.clear();
    const flat = courseId.toUpperCase().replace(/\s+/g, ' ').trim();
    // One separator between the subject and the number ("CSE-60641",
    // "CSE.60641", "CSE_60641", "CSE/60641"), and a section suffix after a
    // five-digit number ("CSE 60641-01"), are the same slip as a missing
    // space (red-team RT-063, 2026-12-10: a listed course was filed as an
    // unlisted one from outside CSE). The ExternalCourses match already
    // ignored them (normalizeCourseId). A cross-listing ("CSE/EE 60641") is
    // left as typed: a separator is dropped only directly before a digit.
    const joined = flat
      .replace(/\s+/g, '')
      .replace(/^([A-Z]{2,6})[-–—_./](?=\d)/, '$1')
      .replace(/^([A-Z]{2,6}\d{5})[-.]\d{1,2}$/, '$1');
    const m = /^([A-Z]{2,6})(\d[\dX]{3,5})$/.exec(joined);
    id = m ? `${m[1]} ${m[2]}` : flat;
    canonicalIds.set(courseId, id);
  }
  return id;
}

/** A CSE course by its own number. Never the Parameters list `cse_subject_codes`, which says
 * what other universities call CSE. The sheet's two tabs of Notre Dame courses, the public
 * lists and the review request's rows are all divided by it. */
export const isCseNumber = (courseId: string): boolean => /^CSE\b/.test(canonicalCourseId(courseId));
