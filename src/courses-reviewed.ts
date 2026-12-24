// Entry point of courses-non-cse.html and courses-non-nd.html (DGS 2026-12-22): the
// courses of other departments and other universities that the DGS has reviewed. Apart
// from src/courses.ts since 2026-12-24, so that these pages do not download the first
// list's code, nor courses.html theirs (src/ui/course-rules.ts has the rest).
import './style-base.css'; // the sheet both pages share (W4, 2026-10-22)
import './style-courses.css'; // these pages' own rules — after the shared sheet, so their rules win ties
import { startCourseRules } from './ui/course-rules.ts';
import { renderNonCsePage, renderNonNdPage } from './ui/reviewed-courses-page.ts';

startCourseRules({ 'non-cse': renderNonCsePage, 'non-nd': renderNonNdPage });
