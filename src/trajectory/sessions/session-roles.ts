import * as fs from 'fs';
import * as path from 'path';
import type { Demand, Sessions } from '../engine/types';

let cachedSessions: Sessions | null = null;

export function resolveTrajectorySeedPath(): string {
  const candidates = [
    path.join(process.cwd(), 'src/data/seed/Trajectory_Seed.json'),
    path.join(__dirname, '../../data/seed/Trajectory_Seed.json'),
    path.join(process.cwd(), 'dist/data/seed/Trajectory_Seed.json'),
  ];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error('Could not locate Trajectory_Seed.json in src/data/seed or dist/data/seed');
  }
  return found;
}

export function loadTrajectorySeedSessions(filePath?: string): Sessions {
  const resolvedPath = filePath ?? resolveTrajectorySeedPath();
  const raw = JSON.parse(fs.readFileSync(resolvedPath, 'utf8')) as { sessions?: Sessions };
  if (!raw || typeof raw !== 'object' || !raw.sessions || typeof raw.sessions !== 'object') {
    throw new Error(`Malformed Trajectory seed: missing sessions map in ${resolvedPath}`);
  }
  return raw.sessions;
}

export function getDefaultTrajectorySessions(): Sessions {
  if (!cachedSessions) {
    cachedSessions = loadTrajectorySeedSessions();
  }
  return cachedSessions;
}

export function isValidSessionCode(sessions: Sessions, sessionCode: string): boolean {
  if (!sessionCode || typeof sessionCode !== 'string') {
    return false;
  }
  return Object.prototype.hasOwnProperty.call(sessions, sessionCode);
}

export function getSessionRoleWeights(
  sessions: Sessions,
  sessionCode: string,
  role: string,
): Demand | null {
  if (!isValidSessionCode(sessions, sessionCode) || !role || typeof role !== 'string') {
    return null;
  }
  const session = sessions[sessionCode];
  if (!session?.roles || !Object.prototype.hasOwnProperty.call(session.roles, role)) {
    return null;
  }
  return session.roles[role];
}

export function isValidSessionRole(sessions: Sessions, sessionCode: string, role: string): boolean {
  return getSessionRoleWeights(sessions, sessionCode, role) !== null;
}

const ISO_DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

/**
 * Parses an ISO date or datetime string and normalizes it to UTC midnight for visit grouping.
 * Rejects malformed strings and rolled-over calendar dates (e.g. 2026-02-30).
 */
export function parseSessionDateUtc(dateInput: string): Date {
  if (typeof dateInput !== 'string' || dateInput.trim().length === 0) {
    throw new RangeError('sessionDate must be a valid ISO date string');
  }
  const trimmed = dateInput.trim();
  const match = ISO_DATE_PREFIX.exec(trimmed);
  if (!match) {
    throw new RangeError('sessionDate must start with YYYY-MM-DD');
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const parsedFull = new Date(trimmed);
  if (Number.isNaN(parsedFull.getTime())) {
    throw new RangeError('sessionDate is not a valid date');
  }

  const utcDay = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDay.getUTCFullYear() !== year ||
    utcDay.getUTCMonth() !== month - 1 ||
    utcDay.getUTCDate() !== day
  ) {
    throw new RangeError(`sessionDate "${dateInput}" is not a valid calendar date`);
  }

  return utcDay;
}

export function formatSessionDateIsoDay(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
