export const LENS_ASSESSMENT_CODE = 'LENS_PEHCHAN_64';

export const LENS_LEGACY_OPTION_MAP: Readonly<
  Record<number, Readonly<{ emoji: string; scoreAdjustment: number }>>
> = Object.freeze({
  1: Object.freeze({ emoji: '😊', scoreAdjustment: 5 }),
  2: Object.freeze({ emoji: '🙂', scoreAdjustment: 2 }),
  3: Object.freeze({ emoji: '😐', scoreAdjustment: 0 }),
  4: Object.freeze({ emoji: '😕', scoreAdjustment: -2 }),
  5: Object.freeze({ emoji: '😢', scoreAdjustment: -5 }),
});
