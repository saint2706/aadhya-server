import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import {
  INTELLIGENCE_KEYS,
  toIntelligenceKey,
  type IntelligenceKey,
} from '../constants/intelligence.constants';
import { toPhysicalAttributeKey, type PhysicalAttributeKey } from '../constants/physical.constants';
import { Role } from '../entities/role.entity';
import { Support } from '../entities/support.entity';

export interface ValidatedTwinWorksRoleSeed {
  id: string;
  name: string;
  family: string;
  stream: string;
  demand: Record<IntelligenceKey, number>;
  physicalMinimums: Partial<Record<PhysicalAttributeKey, number>>;
  colourVisionCheck: boolean;
  source: string | null;
  tagging: string | null;
  legalConditions: string[];
}

export interface ValidatedTwinWorksSupportSeed {
  id: string;
  label: string;
  what: string;
  helps: Partial<Record<IntelligenceKey, number>>;
  physicalHelps: Partial<Record<PhysicalAttributeKey, number>>;
  source: string | null;
}

export interface ValidatedTwinWorksSeedBundle {
  roles: ValidatedTwinWorksRoleSeed[];
  supports: ValidatedTwinWorksSupportSeed[];
}

export interface EntitySeedCounts {
  created: number;
  updated: number;
  unchanged: number;
  total: number;
}

export interface TwinWorksSeedResult {
  roles: EntitySeedCounts;
  supports: EntitySeedCounts;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
}

function normalizePhysicalRecord(
  raw: unknown,
  label: string,
): Partial<Record<PhysicalAttributeKey, number>> {
  const result: Partial<Record<PhysicalAttributeKey, number>> = {};
  if (raw === null || raw === undefined) {
    return result;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Malformed physical seed: ${label} must be an object`);
  }
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    if (rawVal === null || rawVal === undefined) {
      continue;
    }
    const attr = toPhysicalAttributeKey(rawKey);
    if (!attr) {
      throw new Error(`Malformed physical seed: unknown attribute "${rawKey}" in ${label}`);
    }
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal) || rawVal < 0 || rawVal > 100) {
      throw new Error(
        `Malformed physical seed: ${label}.${rawKey} must be a finite number between 0 and 100`,
      );
    }
    result[attr] = rawVal;
  }
  return result;
}

export function validateTwinWorksSeedData(
  rawTwinWorks: unknown,
  rawPhysicalDraft: unknown,
): ValidatedTwinWorksSeedBundle {
  if (!rawTwinWorks || typeof rawTwinWorks !== 'object' || Array.isArray(rawTwinWorks)) {
    throw new Error('Malformed TwinWorks seed: root must be a JSON object');
  }
  if (
    !rawPhysicalDraft ||
    typeof rawPhysicalDraft !== 'object' ||
    Array.isArray(rawPhysicalDraft)
  ) {
    throw new Error('Malformed physical_minimums_draft: root must be a JSON object');
  }

  const tw = rawTwinWorks as Record<string, unknown>;
  const phys = rawPhysicalDraft as Record<string, unknown>;

  // 1. Parse physical minimums by roleId from groups
  const minimumsByRoleId = new Map<string, Partial<Record<PhysicalAttributeKey, number>>>();
  if (phys.groups !== undefined) {
    if (!phys.groups || typeof phys.groups !== 'object' || Array.isArray(phys.groups)) {
      throw new Error('Malformed physical_minimums_draft: "groups" must be an object');
    }
    for (const [groupName, groupVal] of Object.entries(phys.groups as Record<string, unknown>)) {
      if (!groupVal || typeof groupVal !== 'object' || Array.isArray(groupVal)) {
        throw new Error(`Malformed physical_minimums_draft: groups.${groupName} must be an object`);
      }
      const g = groupVal as Record<string, unknown>;
      if (!Array.isArray(g.roles)) {
        throw new Error(
          `Malformed physical_minimums_draft: groups.${groupName}.roles must be an array`,
        );
      }
      const normalizedMins = normalizePhysicalRecord(g.minimums, `groups.${groupName}.minimums`);
      for (const roleId of g.roles) {
        if (typeof roleId !== 'string' || roleId.trim().length === 0) {
          throw new Error(
            `Malformed physical_minimums_draft: groups.${groupName}.roles contains invalid roleId`,
          );
        }
        const trimmed = roleId.trim();
        if (minimumsByRoleId.has(trimmed)) {
          throw new Error(
            `Malformed physical_minimums_draft: duplicate role "${trimmed}" across groups`,
          );
        }
        minimumsByRoleId.set(trimmed, { ...normalizedMins });
      }
    }
  }

  // 2. Parse supportPhysicalHelps
  const physicalHelpsBySupportId = new Map<string, Partial<Record<PhysicalAttributeKey, number>>>();
  if (phys.supportPhysicalHelps !== undefined) {
    if (
      !phys.supportPhysicalHelps ||
      typeof phys.supportPhysicalHelps !== 'object' ||
      Array.isArray(phys.supportPhysicalHelps)
    ) {
      throw new Error(
        'Malformed physical_minimums_draft: "supportPhysicalHelps" must be an object',
      );
    }
    for (const [supportId, helpsVal] of Object.entries(
      phys.supportPhysicalHelps as Record<string, unknown>,
    )) {
      physicalHelpsBySupportId.set(
        supportId.trim(),
        normalizePhysicalRecord(helpsVal, `supportPhysicalHelps.${supportId}`),
      );
    }
  }

  // 2b. Parse colourVisionCheckRoles (data-driven role list from JSON seed)
  const colourVisionCheckRoleSet = new Set<string>();
  if (phys.colourVisionCheckRoles !== undefined) {
    if (!Array.isArray(phys.colourVisionCheckRoles)) {
      throw new Error(
        'Malformed physical_minimums_draft: "colourVisionCheckRoles" must be an array',
      );
    }
    for (const roleId of phys.colourVisionCheckRoles) {
      if (typeof roleId !== 'string' || roleId.trim().length === 0) {
        throw new Error(
          'Malformed physical_minimums_draft: "colourVisionCheckRoles" contains invalid roleId',
        );
      }
      colourVisionCheckRoleSet.add(roleId.trim());
    }
  }

  // 3. Validate roles from TwinWorks_Seed.json
  if (!Array.isArray(tw.roles) || tw.roles.length === 0) {
    throw new Error('Malformed TwinWorks seed: "roles" must be a non-empty array');
  }

  const seenRoleIds = new Set<string>();
  const roles: ValidatedTwinWorksRoleSeed[] = [];

  for (let i = 0; i < tw.roles.length; i += 1) {
    const entry = tw.roles[i] as Record<string, unknown> | null;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Malformed TwinWorks seed: roles[${i}] must be an object`);
    }
    if (typeof entry.id !== 'string' || entry.id.trim().length === 0) {
      throw new Error(`Malformed TwinWorks seed: roles[${i}].id must be a non-empty string`);
    }
    const id = entry.id.trim();
    if (seenRoleIds.has(id)) {
      throw new Error(`Malformed TwinWorks seed: duplicate role id "${id}"`);
    }
    seenRoleIds.add(id);

    if (typeof entry.name !== 'string' || entry.name.trim().length === 0) {
      throw new Error(`Malformed TwinWorks seed: roles["${id}"].name must be a non-empty string`);
    }
    if (typeof entry.family !== 'string' || entry.family.trim().length === 0) {
      throw new Error(`Malformed TwinWorks seed: roles["${id}"].family must be a non-empty string`);
    }
    if (typeof entry.stream !== 'string' || entry.stream.trim().length === 0) {
      throw new Error(`Malformed TwinWorks seed: roles["${id}"].stream must be a non-empty string`);
    }

    if (!entry.demand || typeof entry.demand !== 'object' || Array.isArray(entry.demand)) {
      throw new Error(`Malformed TwinWorks seed: roles["${id}"].demand must be an object`);
    }
    const rawDemand = entry.demand as Record<string, unknown>;
    const demand = {} as Record<IntelligenceKey, number>;
    for (const k of INTELLIGENCE_KEYS) {
      const val = rawDemand[k];
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) {
        throw new Error(
          `Malformed TwinWorks seed: roles["${id}"].demand.${k} must be a finite number between 0 and 100`,
        );
      }
      demand[k] = val;
    }

    const legalConditions = Array.isArray(entry.legalConditions)
      ? entry.legalConditions.filter((c): c is string => typeof c === 'string')
      : [];

    roles.push({
      id,
      name: entry.name.trim(),
      family: entry.family.trim(),
      stream: entry.stream.trim(),
      demand,
      physicalMinimums: minimumsByRoleId.get(id) ?? {},
      colourVisionCheck: colourVisionCheckRoleSet.has(id),
      source: typeof entry.source === 'string' ? entry.source.trim() : null,
      tagging: typeof entry.tagging === 'string' ? entry.tagging.trim() : null,
      legalConditions,
    });
  }

  // 4. Validate supports from TwinWorks_Seed.json
  if (!tw.supports || typeof tw.supports !== 'object' || Array.isArray(tw.supports)) {
    throw new Error('Malformed TwinWorks seed: "supports" must be an object');
  }

  const supports: ValidatedTwinWorksSupportSeed[] = [];
  for (const [rawId, rawVal] of Object.entries(tw.supports as Record<string, unknown>)) {
    const id = rawId.trim();
    if (!id) {
      throw new Error('Malformed TwinWorks seed: support id must be non-empty');
    }
    if (!rawVal || typeof rawVal !== 'object' || Array.isArray(rawVal)) {
      throw new Error(`Malformed TwinWorks seed: supports["${id}"] must be an object`);
    }
    const entry = rawVal as Record<string, unknown>;
    if (typeof entry.label !== 'string' || entry.label.trim().length === 0) {
      throw new Error(
        `Malformed TwinWorks seed: supports["${id}"].label must be a non-empty string`,
      );
    }
    if (typeof entry.what !== 'string' || entry.what.trim().length === 0) {
      throw new Error(
        `Malformed TwinWorks seed: supports["${id}"].what must be a non-empty string`,
      );
    }
    if (!entry.helps || typeof entry.helps !== 'object' || Array.isArray(entry.helps)) {
      throw new Error(`Malformed TwinWorks seed: supports["${id}"].helps must be an object`);
    }

    const helps: Partial<Record<IntelligenceKey, number>> = {};
    for (const [hk, hv] of Object.entries(entry.helps as Record<string, unknown>)) {
      const key = toIntelligenceKey(hk);
      if (!key) {
        throw new Error(
          `Malformed TwinWorks seed: supports["${id}"].helps has unknown key "${hk}"`,
        );
      }
      if (typeof hv !== 'number' || !Number.isFinite(hv) || hv < 0 || hv > 100) {
        throw new Error(
          `Malformed TwinWorks seed: supports["${id}"].helps.${hk} must be a finite number between 0 and 100`,
        );
      }
      helps[key] = hv;
    }

    supports.push({
      id,
      label: entry.label.trim(),
      what: entry.what.trim(),
      helps,
      physicalHelps: physicalHelpsBySupportId.get(id) ?? {},
      source: typeof entry.source === 'string' ? entry.source.trim() : null,
    });
  }

  if (supports.length === 0) {
    throw new Error('Malformed TwinWorks seed: "supports" must contain at least one support');
  }

  return { roles, supports };
}

@Injectable()
export class TwinWorksSeedService {
  constructor(private readonly dataSource: DataSource) {}

  resolveDefaultSeedPath(filename: string): string {
    const candidates = [
      path.join(process.cwd(), 'src/data/seed', filename),
      path.join(__dirname, '../data/seed', filename),
      path.join(process.cwd(), 'dist/data/seed', filename),
    ];
    const found = candidates.find((candidate) => fs.existsSync(candidate));
    if (!found) {
      throw new Error(`Could not locate ${filename} in src/data/seed or dist/data/seed`);
    }
    return found;
  }

  readJsonFile(filePath: string, label: string): unknown {
    if (!fs.existsSync(filePath)) {
      throw new Error(`${label} file not found: ${filePath}`);
    }
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Malformed JSON in ${label} (${filePath}): ${detail}`);
    }
  }

  async seedFromFiles(
    twinWorksPath?: string,
    physicalDraftPath?: string,
  ): Promise<TwinWorksSeedResult> {
    const resolvedTw = twinWorksPath ?? this.resolveDefaultSeedPath('TwinWorks_Seed.json');
    const resolvedPhys =
      physicalDraftPath ?? this.resolveDefaultSeedPath('physical_minimums_draft.json');

    const rawTw = this.readJsonFile(resolvedTw, 'TwinWorks_Seed.json');
    const rawPhys = this.readJsonFile(resolvedPhys, 'physical_minimums_draft.json');

    return this.seed(rawTw, rawPhys);
  }

  async seed(rawTwinWorks: unknown, rawPhysicalDraft: unknown): Promise<TwinWorksSeedResult> {
    const bundle = validateTwinWorksSeedData(rawTwinWorks, rawPhysicalDraft);

    return this.dataSource.transaction(async (manager) => {
      const roleRepo = manager.getRepository(Role);
      const supportRepo = manager.getRepository(Support);

      const existingRoles = await roleRepo.find();
      const existingRoleMap = new Map<string, Role>(existingRoles.map((r) => [r.id, r]));

      let rolesCreated = 0;
      let rolesUpdated = 0;
      let rolesUnchanged = 0;

      for (const seedRole of bundle.roles) {
        const existing = existingRoleMap.get(seedRole.id);
        if (!existing) {
          const created = roleRepo.create({
            id: seedRole.id,
            name: seedRole.name,
            family: seedRole.family,
            stream: seedRole.stream,
            demand: seedRole.demand,
            physicalMinimums: seedRole.physicalMinimums,
            colourVisionCheck: seedRole.colourVisionCheck,
            source: seedRole.source,
            tagging: seedRole.tagging,
            legalConditions: seedRole.legalConditions,
          });
          await roleRepo.save(created);
          rolesCreated += 1;
          continue;
        }

        const isSame =
          existing.name === seedRole.name &&
          existing.family === seedRole.family &&
          existing.stream === seedRole.stream &&
          (existing.source ?? null) === seedRole.source &&
          (existing.tagging ?? null) === seedRole.tagging &&
          stableJson(existing.demand) === stableJson(seedRole.demand) &&
          stableJson(existing.physicalMinimums ?? {}) === stableJson(seedRole.physicalMinimums) &&
          Boolean(existing.colourVisionCheck) === seedRole.colourVisionCheck &&
          stableJson(existing.legalConditions ?? []) === stableJson(seedRole.legalConditions);

        if (isSame) {
          rolesUnchanged += 1;
          continue;
        }

        existing.name = seedRole.name;
        existing.family = seedRole.family;
        existing.stream = seedRole.stream;
        existing.demand = seedRole.demand;
        existing.physicalMinimums = seedRole.physicalMinimums;
        existing.colourVisionCheck = seedRole.colourVisionCheck;
        existing.source = seedRole.source;
        existing.tagging = seedRole.tagging;
        existing.legalConditions = seedRole.legalConditions;
        await roleRepo.save(existing);
        rolesUpdated += 1;
      }

      const existingSupports = await supportRepo.find();
      const existingSupportMap = new Map<string, Support>(existingSupports.map((s) => [s.id, s]));

      let supportsCreated = 0;
      let supportsUpdated = 0;
      let supportsUnchanged = 0;

      for (const seedSupport of bundle.supports) {
        const existing = existingSupportMap.get(seedSupport.id);
        if (!existing) {
          const created = supportRepo.create({
            id: seedSupport.id,
            label: seedSupport.label,
            what: seedSupport.what,
            helps: seedSupport.helps,
            physicalHelps: seedSupport.physicalHelps,
            source: seedSupport.source,
          });
          await supportRepo.save(created);
          supportsCreated += 1;
          continue;
        }

        const isSame =
          existing.label === seedSupport.label &&
          existing.what === seedSupport.what &&
          (existing.source ?? null) === seedSupport.source &&
          stableJson(existing.helps ?? {}) === stableJson(seedSupport.helps) &&
          stableJson(existing.physicalHelps ?? {}) === stableJson(seedSupport.physicalHelps);

        if (isSame) {
          supportsUnchanged += 1;
          continue;
        }

        existing.label = seedSupport.label;
        existing.what = seedSupport.what;
        existing.helps = seedSupport.helps;
        existing.physicalHelps = seedSupport.physicalHelps;
        existing.source = seedSupport.source;
        await supportRepo.save(existing);
        supportsUpdated += 1;
      }

      return {
        roles: {
          created: rolesCreated,
          updated: rolesUpdated,
          unchanged: rolesUnchanged,
          total: bundle.roles.length,
        },
        supports: {
          created: supportsCreated,
          updated: supportsUpdated,
          unchanged: supportsUnchanged,
          total: bundle.supports.length,
        },
      };
    });
  }
}
