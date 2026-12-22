// Types for moved.js, for the tests only (tests/old-address.test.ts). The old
// address serves moved.js as it is; this file is not published.
import type { Student, Term } from '../src/engine/types.ts';

export interface Saved {
  record: Student | null;
  simulation: { term: Term; student: Student } | null;
  unreadable: string[];
}
export interface SavedFile {
  name: string;
  text: string;
}
export const NEW_ADDRESS: string;
export const RECORD_KEY: string;
export const SIMULATION_KEY: string;
export const UNREADABLE_KEY: string;
export const LOOKING: string;
export const HOST: string;
export const HOST_PAGE: string;
export function newAddress(page: 'tool' | 'courses', search?: string, hash?: string): string;
export function holdsEntries(student: Student): boolean;
export function savedHere(read: (key: string) => string | null): Saved;
export function holdsNothing(saved: Saved): boolean;
export function recordFile(student: Student, now: Date): SavedFile;
export function simulationFile(simulation: { term: Term; student: Student }, now: Date): SavedFile;
export function unreadableFile(text: string, index: number): SavedFile;
