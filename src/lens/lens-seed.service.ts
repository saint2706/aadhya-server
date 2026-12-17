import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import {
  LENS_DOMAIN_CODES,
  lensDomainToIntelligenceKey,
  toActivityAttributeKey,
  type LensDomainCode,
} from '../constants/intelligence.constants';
import { Activity } from '../entities/activity.entity';
import { Assessment } from '../entities/assessment.entity';
import { LENS_ASSESSMENT_CODE, LENS_LEGACY_OPTION_MAP } from './lens.constants';

export interface LensSeedDomain {
  code: LensDomainCode;
  name: string;
}

export interface LensSeedResponseScaleEntry {
  code: number;
  points: number;
  label: string;
}

export interface LensSeedBand {
  code: string;
  minAvgCode: number;
  maxAvgCode: number;
  inclusiveMax: boolean;
  label: string;
  guidance: string;
}

export interface LensSeedItem {
  itemKey: string;
  domainCode: LensDomainCode;
  displayOrder: number;
  ebaAnchor?: string | null;
  text: string;
}

export interface LensSeedData {
  instrument: {
    maxPointsPerDomain: number;
    respondents: string[];
  };
  domains: LensSeedDomain[];
  responseScale: LensSeedResponseScaleEntry[];
  bands?: LensSeedBand[];
  items: LensSeedItem[];
  shadeNotes?: Array<{
    shade: string;
    domainCode: string;
    text: string;
  }>;
}

export interface LensActivityOption {
  value: number;
  label: string;
  emoji: string;
  scoreAdjustment: number;
  points: number;
}

export interface LensSeedResult {
  assessmentId: string;
  assessmentCode: string;
  activeVersion: number;
  created: number;
  updated: number;
  deactivated: number;
  unchanged: number;
  bumpedVersion: boolean;
}

const VALID_DOMAIN_CODES: ReadonlySet<string> = new Set(LENS_DOMAIN_CODES);

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function computeLensItemContentHash(
  text: string,
  domainCode: string,
  options: ReadonlyArray<LensActivityOption>,
): string {
  const normalizedOptions = options
    .slice()
    .sort((a, b) => a.value - b.value)
    .map((opt) => ({
      value: opt.value,
      label: normalizeWhitespace(opt.label),
      points: opt.points,
      scoreAdjustment: opt.scoreAdjustment,
    }));

  const payload = JSON.stringify({
    domainCode: domainCode.trim().toUpperCase(),
    text: normalizeWhitespace(text),
    options: normalizedOptions,
  });

  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function validateLensSeedData(raw: unknown): LensSeedData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Malformed Lens seed: root value must be a JSON object');
  }

  const obj = raw as Record<string, unknown>;

  if (!Array.isArray(obj.domains) || obj.domains.length === 0) {
    throw new Error('Malformed Lens seed: "domains" must be a non-empty array');
  }

  const domainMap = new Map<LensDomainCode, string>();
  for (let i = 0; i < obj.domains.length; i += 1) {
    const entry = obj.domains[i] as Record<string, unknown> | null;
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Malformed Lens seed: domains[${i}] must be an object`);
    }
    if (typeof entry.code !== 'string' || !VALID_DOMAIN_CODES.has(entry.code)) {
      throw new Error(`Malformed Lens seed: domains[${i}].code "${String(entry.code)}" is invalid`);
    }
    if (typeof entry.name !== 'string' || entry.name.trim().length === 0) {
      throw new Error(`Malformed Lens seed: domains[${i}].name must be a non-empty string`);
    }
    domainMap.set(entry.code as LensDomainCode, entry.name.trim());
  }

  if (!Array.isArray(obj.responseScale) || obj.responseScale.length !== 5) {
    throw new Error(
      'Malformed Lens seed: "responseScale" must be an array of 5 answer codes (1-5)',
    );
  }

  const seenCodes = new Set<number>();
  for (let i = 0; i < obj.responseScale.length; i += 1) {
    const entry = obj.responseScale[i] as Record<string, unknown> | null;
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Malformed Lens seed: responseScale[${i}] must be an object`);
    }
    const code = entry.code;
    if (typeof code !== 'number' || !Number.isInteger(code) || code < 1 || code > 5) {
      throw new Error(
        `Malformed Lens seed: responseScale[${i}].code must be an integer between 1 and 5`,
      );
    }
    if (seenCodes.has(code)) {
      throw new Error(`Malformed Lens seed: duplicate responseScale code ${code}`);
    }
    seenCodes.add(code);

    if (typeof entry.points !== 'number' || !Number.isFinite(entry.points)) {
      throw new Error(`Malformed Lens seed: responseScale[${i}].points must be a finite number`);
    }
    if (typeof entry.label !== 'string' || entry.label.trim().length === 0) {
      throw new Error(`Malformed Lens seed: responseScale[${i}].label must be a non-empty string`);
    }
  }
  for (let code = 1; code <= 5; code += 1) {
    if (!seenCodes.has(code)) {
      throw new Error(`Malformed Lens seed: responseScale is missing code ${code}`);
    }
  }

  if (!Array.isArray(obj.items) || obj.items.length === 0) {
    throw new Error('Malformed Lens seed: "items" must be a non-empty array');
  }

  const seenKeys = new Set<string>();
  const validatedItems: LensSeedItem[] = [];

  for (let i = 0; i < obj.items.length; i += 1) {
    const item = obj.items[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') {
      throw new Error(`Malformed Lens seed: items[${i}] must be an object`);
    }
    if (typeof item.itemKey !== 'string' || item.itemKey.trim().length === 0) {
      throw new Error(`Malformed Lens seed: items[${i}].itemKey must be a non-empty string`);
    }
    const itemKey = item.itemKey.trim();
    if (seenKeys.has(itemKey)) {
      throw new Error(`Malformed Lens seed: duplicate itemKey "${itemKey}"`);
    }
    seenKeys.add(itemKey);

    if (typeof item.domainCode !== 'string' || !VALID_DOMAIN_CODES.has(item.domainCode)) {
      throw new Error(
        `Malformed Lens seed: items[${i}] ("${itemKey}") has invalid domainCode "${String(item.domainCode)}"`,
      );
    }
    if (typeof item.text !== 'string' || item.text.trim().length === 0) {
      throw new Error(`Malformed Lens seed: items[${i}] ("${itemKey}") must have non-empty text`);
    }
    if (
      typeof item.displayOrder !== 'number' ||
      !Number.isInteger(item.displayOrder) ||
      item.displayOrder < 1
    ) {
      throw new Error(
        `Malformed Lens seed: items[${i}] ("${itemKey}") must have a positive integer displayOrder`,
      );
    }

    validatedItems.push({
      itemKey,
      domainCode: item.domainCode as LensDomainCode,
      displayOrder: item.displayOrder,
      ebaAnchor: typeof item.ebaAnchor === 'string' ? item.ebaAnchor.trim() : null,
      text: item.text.trim(),
    });
  }

  const instrumentObj = (obj.instrument ?? {}) as Record<string, unknown>;
  const maxPointsPerDomain =
    typeof instrumentObj.maxPointsPerDomain === 'number' &&
    Number.isFinite(instrumentObj.maxPointsPerDomain)
      ? instrumentObj.maxPointsPerDomain
      : 40;
  const respondents = Array.isArray(instrumentObj.respondents)
    ? instrumentObj.respondents.filter((r): r is string => typeof r === 'string')
    : ['TEACHER', 'PARENT', 'FACILITATOR'];

  return {
    instrument: {
      maxPointsPerDomain,
      respondents,
    },
    domains: Array.from(domainMap.entries()).map(([code, name]) => ({ code, name })),
    responseScale: (obj.responseScale as LensSeedResponseScaleEntry[])
      .map((entry) => ({
        code: entry.code,
        points: entry.points,
        label: entry.label.trim(),
      }))
      .sort((a, b) => a.code - b.code),
    bands: Array.isArray(obj.bands) ? (obj.bands as LensSeedBand[]) : undefined,
    items: validatedItems,
    shadeNotes: Array.isArray(obj.shadeNotes)
      ? (obj.shadeNotes as LensSeedData['shadeNotes'])
      : undefined,
  };
}

@Injectable()
export class LensSeedService {
  constructor(private readonly dataSource: DataSource) {}

  resolveDefaultSeedPath(): string {
    const candidates = [
      path.join(process.cwd(), 'src/data/seed/Lens_Seed.json'),
      path.join(__dirname, '../data/seed/Lens_Seed.json'),
      path.join(process.cwd(), 'dist/data/seed/Lens_Seed.json'),
    ];
    const found = candidates.find((candidate) => fs.existsSync(candidate));
    if (!found) {
      throw new Error('Could not locate Lens_Seed.json in src/data/seed or dist/data/seed');
    }
    return found;
  }

  readSeedFile(filePath?: string): LensSeedData {
    const resolvedPath = filePath ?? this.resolveDefaultSeedPath();
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`Lens seed file not found: ${resolvedPath}`);
    }

    let parsed: unknown;
    try {
      const content = fs.readFileSync(resolvedPath, 'utf8');
      parsed = JSON.parse(content);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Malformed Lens seed JSON in ${resolvedPath}: ${detail}`);
    }

    return validateLensSeedData(parsed);
  }

  async seedFromFile(filePath?: string): Promise<LensSeedResult> {
    const seed = this.readSeedFile(filePath);
    return this.seed(seed);
  }

  async seed(rawSeed: unknown): Promise<LensSeedResult> {
    const seed = validateLensSeedData(rawSeed);
    const domainNames = new Map<LensDomainCode, string>(
      seed.domains.map((domain) => [domain.code, domain.name]),
    );

    const options: LensActivityOption[] = seed.responseScale.map((entry) => {
      const legacy = LENS_LEGACY_OPTION_MAP[entry.code];
      return {
        value: entry.code,
        label: entry.label,
        emoji: legacy.emoji,
        scoreAdjustment: legacy.scoreAdjustment,
        points: entry.points,
      };
    });

    return this.dataSource.transaction(async (manager) => {
      const assessmentRepo = manager.getRepository(Assessment);
      const activityRepo = manager.getRepository(Activity);

      let assessment = await assessmentRepo.findOne({
        where: { code: LENS_ASSESSMENT_CODE },
      });

      let isNewAssessment = false;
      if (!assessment) {
        isNewAssessment = true;
        assessment = assessmentRepo.create({
          code: LENS_ASSESSMENT_CODE,
          name: 'Lens Pehchan 64',
          description:
            'URF Lens observation instrument across eight multiple-intelligence domains in EBA settings.',
          introduction:
            'Observe the student across familiar EBA activities and select how strongly each statement reflects what you have seen.',
          conclusion:
            'Thank you for recording your observations. These insights help build a strength-based plan.',
          activeVersion: 1,
        });
        assessment = await assessmentRepo.save(assessment);
      }

      const currentActiveVersion = assessment.activeVersion ?? 1;
      const existingActivities = await activityRepo.find({
        where: { assessmentId: assessment.id },
      });

      const activeByKey = new Map<string, Activity>();
      const maxVersionByKey = new Map<string, number>();

      for (const act of existingActivities) {
        if (!act.itemKey) {
          continue;
        }
        const prevMax = maxVersionByKey.get(act.itemKey) ?? 0;
        if (act.version > prevMax) {
          maxVersionByKey.set(act.itemKey, act.version);
        }
        if (act.isActive) {
          const prevActive = activeByKey.get(act.itemKey);
          if (!prevActive || act.version > prevActive.version) {
            activeByKey.set(act.itemKey, act);
          }
        }
      }

      const incomingKeys = new Set<string>();
      const toCreate: Array<{ item: LensSeedItem; contentHash: string; nextVersion: number }> = [];
      const toSupersede: Array<{
        existing: Activity;
        item: LensSeedItem;
        contentHash: string;
        nextVersion: number;
      }> = [];
      let unchanged = 0;

      for (const item of seed.items) {
        incomingKeys.add(item.itemKey);
        const contentHash = computeLensItemContentHash(item.text, item.domainCode, options);
        const existingActive = activeByKey.get(item.itemKey);

        if (!existingActive) {
          const prevMax = maxVersionByKey.get(item.itemKey) ?? 0;
          const nextVersion = isNewAssessment ? 1 : Math.max(prevMax + 1, currentActiveVersion + 1);
          toCreate.push({ item, contentHash, nextVersion });
        } else if (existingActive.contentHash === contentHash) {
          unchanged += 1;
        } else {
          const prevMax = maxVersionByKey.get(item.itemKey) ?? existingActive.version;
          const nextVersion = Math.max(prevMax + 1, currentActiveVersion + 1);
          toSupersede.push({ existing: existingActive, item, contentHash, nextVersion });
        }
      }

      const toDeactivate: Activity[] = [];
      for (const [itemKey, activeRow] of activeByKey.entries()) {
        if (!incomingKeys.has(itemKey)) {
          toDeactivate.push(activeRow);
        }
      }

      const hasChanges = toCreate.length > 0 || toSupersede.length > 0 || toDeactivate.length > 0;
      if (!hasChanges) {
        return {
          assessmentId: assessment.id,
          assessmentCode: LENS_ASSESSMENT_CODE,
          activeVersion: currentActiveVersion,
          created: 0,
          updated: 0,
          deactivated: 0,
          unchanged,
          bumpedVersion: false,
        };
      }

      const buildActivityEntity = (
        item: LensSeedItem,
        contentHash: string,
        version: number,
      ): Activity => {
        const intelligenceKey = lensDomainToIntelligenceKey(item.domainCode);
        const attributeKey = toActivityAttributeKey(intelligenceKey);
        const domainName = domainNames.get(item.domainCode) ?? item.domainCode;

        return activityRepo.create({
          assessmentId: assessment!.id,
          type: 'MCQ',
          domain: 'intelligence',
          attribute: attributeKey,
          intelligence: intelligenceKey,
          assessmentKind: 'INTELLIGENCE',
          itemKey: item.itemKey,
          version,
          isActive: true,
          roleWeights: null,
          contentHash,
          metadata: {
            id: item.itemKey,
            questionId: item.displayOrder,
            displayOrder: item.displayOrder,
            key: attributeKey,
            label: domainName,
            title: item.text,
            subtitle: item.ebaAnchor ?? domainName,
            mediumText: item.text,
            smallText: domainName,
            tinyText: item.domainCode,
            domainCode: item.domainCode,
            ebaAnchor: item.ebaAnchor ?? null,
            options,
          },
        });
      };

      // Mark superseded and removed rows inactive without mutating wording/metadata or deleting them
      for (const entry of toSupersede) {
        await activityRepo.update({ id: entry.existing.id }, { isActive: false });
      }
      for (const removed of toDeactivate) {
        await activityRepo.update({ id: removed.id }, { isActive: false });
      }

      // Insert brand-new and new-version rows
      const newRows: Activity[] = [
        ...toCreate.map((c) => buildActivityEntity(c.item, c.contentHash, c.nextVersion)),
        ...toSupersede.map((s) => buildActivityEntity(s.item, s.contentHash, s.nextVersion)),
      ];
      if (newRows.length > 0) {
        await activityRepo.save(newRows);
      }

      let nextActiveVersion = currentActiveVersion;
      let bumpedVersion = false;
      if (!isNewAssessment) {
        nextActiveVersion = currentActiveVersion + 1;
        assessment.activeVersion = nextActiveVersion;
        await assessmentRepo.save(assessment);
        bumpedVersion = true;
      }

      return {
        assessmentId: assessment.id,
        assessmentCode: LENS_ASSESSMENT_CODE,
        activeVersion: nextActiveVersion,
        created: toCreate.length,
        updated: toSupersede.length,
        deactivated: toDeactivate.length,
        unchanged,
        bumpedVersion,
      };
    });
  }
}
