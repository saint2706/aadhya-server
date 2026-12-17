// Trajectory Stage 1 · student ID check digit, NEP stage, and observation checklists.
// Pure functions taking a TwinContext; no file, DB, or screen access.

import type { TwinContext, NepStage } from './types';

export type { NepStage };

// ---------- 9. Student IDs (issued by Project O) ----------
/** STATE-RTO-SCHOOL-SERIAL-CHECK. Luhn digit over the ID body, letters read in base 36. */
export function checkDigit(body: string): string {
  const digits = body
    .replace(/[^0-9A-Z]/gi, '')
    .toUpperCase()
    .split('')
    .map((c) => parseInt(c, 36).toString())
    .join('');
  let total = 0;
  digits
    .split('')
    .reverse()
    .forEach((ch, i) => {
      let n = +ch;
      if (i % 2 === 0) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      total += n;
    });
  return String((10 - (total % 10)) % 10);
}

export const idIsValid = (id: string): boolean => {
  const i = id.lastIndexOf('-');
  return id.slice(i + 1) === checkDigit(id.slice(0, i));
};

export const nepStage = (ctx: TwinContext, birthYear: number): NepStage => {
  const a = ctx.year - birthYear;
  return a < 8
    ? 'Foundational'
    : a < 11
      ? 'Preparatory'
      : a < 14
        ? 'Middle'
        : a < 18
          ? 'Secondary'
          : 'Post-Secondary';
};

// ---------- 10. Observation checklist ----------
/** Observers work from Lens statements, filtered to the student's NEP stage. */
export const checklistFor = (ctx: TwinContext, stage: string) =>
  ctx.checklist.filter((i) => i.stages.includes(stage));
