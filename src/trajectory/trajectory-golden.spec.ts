// C3: Golden tests for Spec Section 1.9 (Trajectory_Seed observations 1-21).
// Starting from the seed `base` profiles and applying observations 1-21 in order,
// each observation as its own visit using the pure evidence-step scoring engine.

import { readFileSync } from 'fs';
import { join } from 'path';
import {
  INTELLIGENCE_KEYS,
  applyBatch,
  observationToEvent,
  recompute,
  type IntelligenceKey,
  type RecomputeEvent,
} from '../scoring';

interface SeedObservation {
  id: number;
  date: string;
  session?: string;
  code: string;
  role?: string;
  observer: string;
  observerRole: string;
  profileHidden: boolean;
  source: 'session' | 'rehearsal';
  scores: Partial<Record<IntelligenceKey, number>>;
}

interface SeedStudent {
  code: string;
  base: Record<IntelligenceKey, number>;
}

interface SeedData {
  sessions: Record<string, { roles: Record<string, Partial<Record<IntelligenceKey, number>>> }>;
  students: SeedStudent[];
  observations: SeedObservation[];
  laterObservations: SeedObservation[];
}

const seedPath = join(__dirname, '..', 'data', 'seed', 'Trajectory_Seed.json');
const SEED = JSON.parse(readFileSync(seedPath, 'utf8')) as SeedData;

const round1 = (value: number): number => Math.round(value * 10) / 10;

interface ObsTransition {
  id: number;
  code: string;
  before: Partial<Record<IntelligenceKey, number>>;
  after: Partial<Record<IntelligenceKey, number>>;
}

function replaySeedObservations(): {
  profiles: Record<string, Record<IntelligenceKey, number>>;
  transitions: Map<number, ObsTransition>;
  eventsByStudentKey: Record<string, Record<IntelligenceKey, RecomputeEvent[]>>;
} {
  const profiles: Record<string, Record<IntelligenceKey, number>> = {};
  const eventsByStudentKey: Record<string, Record<IntelligenceKey, RecomputeEvent[]>> = {};

  for (const student of SEED.students) {
    profiles[student.code] = { ...student.base };
    eventsByStudentKey[student.code] = {
      spa: [],
      kin: [],
      log: [],
      lin: [],
      mus: [],
      inter: [],
      intra: [],
      nat: [],
    };
  }

  const allObservations = [...SEED.observations, ...SEED.laterObservations].sort(
    (a, b) => a.id - b.id,
  );
  const transitions = new Map<number, ObsTransition>();

  for (const obs of allObservations) {
    const profile = profiles[obs.code];
    const roleWeights =
      obs.source === 'session' && obs.session && obs.role
        ? SEED.sessions[obs.session].roles[obs.role]
        : null;

    const before: Partial<Record<IntelligenceKey, number>> = {};
    const after: Partial<Record<IntelligenceKey, number>> = {};

    for (const k of INTELLIGENCE_KEYS) {
      const score = obs.scores[k];
      if (score === undefined || score === null) {
        continue;
      }
      const roleWeight = roleWeights && roleWeights[k] !== undefined ? roleWeights[k]! : null;
      const event = observationToEvent(score, roleWeight, obs.profileHidden);
      if (!event) {
        continue;
      }

      before[k] = profile[k];
      const next = applyBatch(profile[k], [event]);
      profile[k] = next;
      after[k] = next;

      eventsByStudentKey[obs.code][k].push({
        id: `obs-${obs.id}-${k}`,
        visitId: `obs-${String(obs.id).padStart(2, '0')}`,
        visitDate: obs.date,
        kind: 'EVIDENCE',
        source: obs.source === 'rehearsal' ? 'REHEARSAL' : 'SESSION',
        target: event.target,
        strength: event.strength,
        profileHidden: obs.profileHidden,
        occurredAt: obs.date,
      });
    }

    transitions.set(obs.id, { id: obs.id, code: obs.code, before, after });
  }

  return { profiles, transitions, eventsByStudentKey };
}

describe('Trajectory_Seed observations 1-21 evidence-step goldens (Spec 1.9)', () => {
  const { profiles, transitions, eventsByStudentKey } = replaySeedObservations();

  it('loads exactly observations 1 through 21 from Trajectory_Seed.json', () => {
    expect(transitions.size).toBe(21);
    for (let id = 1; id <= 21; id += 1) {
      expect(transitions.has(id)).toBe(true);
    }
  });

  it('obs 1 (P-07, S1 Waterer & checker, profileHidden=true): nat 85.0->86.5, intra 70.0->73.0, kin 82.0->82.9', () => {
    const t = transitions.get(1)!;
    expect(t.code).toBe('P-07');
    expect(round1(t.before.nat!)).toBe(85.0);
    expect(round1(t.after.nat!)).toBe(86.5);
    expect(round1(t.before.intra!)).toBe(70.0);
    expect(round1(t.after.intra!)).toBe(73.0);
    expect(round1(t.before.kin!)).toBe(82.0);
    expect(round1(t.after.kin!)).toBe(82.9);
  });

  it('obs 13 (P-08, S3 Namer, lin=0 weight 0.8 -> strength 0.4, nat=1 glimpse): lin 30.0->28.8, nat unchanged at 50.0', () => {
    const t = transitions.get(13)!;
    expect(t.code).toBe('P-08');
    expect(round1(t.before.lin!)).toBe(30.0);
    expect(round1(t.after.lin!)).toBe(28.8);
    expect(round1(t.before.nat!)).toBe(50.0);
    expect(round1(t.after.nat!)).toBe(50.0);
  });

  it('obs 15 (P-07, S3 Spotter, profileHidden=false half strength): kin 82.9->83.8', () => {
    const t = transitions.get(15)!;
    expect(t.code).toBe('P-07');
    expect(round1(t.before.kin!)).toBe(82.9);
    expect(round1(t.after.kin!)).toBe(83.8);
  });

  it('obs 18 (P-06, rehearsal, profileHidden=true): log 81.2->83.1, kin 30.0->33.5', () => {
    const t = transitions.get(18)!;
    expect(t.code).toBe('P-06');
    expect(round1(t.before.log!)).toBe(81.2);
    expect(round1(t.after.log!)).toBe(83.1);
    expect(round1(t.before.kin!)).toBe(30.0);
    expect(round1(t.after.kin!)).toBe(33.5);
  });

  it('recompute() from each student base profile matches sequential per-visit replay across all 12 students', () => {
    const asOf = new Date('2027-02-01T00:00:00Z');
    for (const student of SEED.students) {
      for (const k of INTELLIGENCE_KEYS) {
        const res = recompute(eventsByStudentKey[student.code][k], {
          initialScore: student.base[k],
          now: asOf,
        });
        expect(res.score).toBeCloseTo(profiles[student.code][k], 10);
      }
    }
  });
});
