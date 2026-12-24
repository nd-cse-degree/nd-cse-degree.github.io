// Entry point of courses.html, the first of the three public "which courses count"
// lists: ND CSE courses. The other two have a script of their own,
// src/courses-reviewed.ts; how the three pages work as one is src/ui/course-rules.ts.
// Same rules loader as the audit page (live sheet → snapshot fallback); no student
// data is involved on these pages at all.
import './style-base.css'; // the sheet both pages share (W4, 2026-10-22)
import './style-courses.css'; // this page's own rules — after the shared sheet, so its rules win ties
import { startCourseRules } from './ui/course-rules.ts';
import { renderCoursesPage } from './ui/courses-page.ts';

startCourseRules({ cse: renderCoursesPage });
