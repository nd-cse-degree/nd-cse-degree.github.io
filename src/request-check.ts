// Entry point of request-check.html, for whoever receives the students' requests (DGS
// 2026-12-29). The page is src/check/page.ts; no other page of the site links to it.
import './style-base.css';
import './style-check.css'; // this page's own rules — after the shared sheet, so its rules win ties
import { startRequestCheck } from './check/page.ts';

startRequestCheck();
