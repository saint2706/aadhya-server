import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Setting } from '../entities/setting.entity';
import type { ScoringSettings } from '../scoring';
import {
  DEFAULT_SETTINGS_VALUES,
  SETTINGS_KEYS,
  cloneSettingValue,
  isSettingsKey,
  validateSettingValue,
  type SettingsKey,
  type SettingsValueMap,
} from './settings.schema';

export interface SetSettingOptions {
  updatedBy?: string | null;
  effectiveFrom?: Date;
}

@Injectable()
export class SettingsService {
  private readonly cache = new Map<SettingsKey, SettingsValueMap[SettingsKey]>();

  constructor(
    @InjectRepository(Setting)
    private readonly settingRepository: Repository<Setting>,
  ) {}

  async get<K extends SettingsKey>(key: K): Promise<SettingsValueMap[K]> {
    if (!isSettingsKey(key)) {
      throw new BadRequestException(`Unknown setting key: ${String(key)}`);
    }

    if (this.cache.has(key)) {
      return cloneSettingValue(this.cache.get(key) as SettingsValueMap[K]);
    }

    const row = await this.settingRepository.findOne({ where: { key } });
    const resolved =
      row && row.value !== undefined && row.value !== null
        ? (row.value as SettingsValueMap[K])
        : DEFAULT_SETTINGS_VALUES[key];

    const stored = cloneSettingValue(resolved);
    this.cache.set(key, stored);
    return cloneSettingValue(stored);
  }

  async getAll(): Promise<SettingsValueMap> {
    const rows = await this.settingRepository.find();
    const rowMap = new Map<string, unknown>(rows.map((row) => [row.key, row.value]));

    const result = {} as Record<SettingsKey, unknown>;
    for (const key of SETTINGS_KEYS) {
      const value =
        rowMap.has(key) && rowMap.get(key) !== undefined && rowMap.get(key) !== null
          ? rowMap.get(key)
          : DEFAULT_SETTINGS_VALUES[key];
      const cloned = cloneSettingValue(value);
      this.cache.set(key, cloned as SettingsValueMap[SettingsKey]);
      result[key] = cloneSettingValue(cloned);
    }
    return result as SettingsValueMap;
  }

  async getScoringSettings(): Promise<ScoringSettings> {
    const all = await this.getAll();
    return {
      model: all['scoring.model'],
      stepRate: all['scoring.stepRate'],
      start: all['scoring.start'],
      cap: all['scoring.cap'],
      floor: all['scoring.floor'],
      partialStrength: all['scoring.partialStrength'],
      profileSeenMultiplier: all['scoring.profileSeenMultiplier'],
      zeroScoreStrength: all['scoring.zeroScoreStrength'],
      minClearForBand: all['scoring.minClearForBand'],
      clearWindowDays: all['scoring.clearWindowDays'],
      recheckAfterDays: all['scoring.recheckAfterDays'],
      bands: all['scoring.bands'],
      respondentWeight: all['scoring.respondentWeight'],
    };
  }

  async set<K extends SettingsKey>(
    key: K,
    value: SettingsValueMap[K],
    options?: SetSettingOptions,
  ): Promise<Setting> {
    const validationError = validateSettingValue(key, value);
    if (validationError) {
      throw new BadRequestException(validationError);
    }

    if (key === 'scoring.cap') {
      const currentFloor = await this.get('scoring.floor');
      if ((value as number) <= currentFloor) {
        throw new BadRequestException(
          `scoring.cap (${String(value)}) must be greater than scoring.floor (${currentFloor})`,
        );
      }
    }

    if (key === 'scoring.floor') {
      const currentCap = await this.get('scoring.cap');
      if ((value as number) >= currentCap) {
        throw new BadRequestException(
          `scoring.floor (${String(value)}) must be less than scoring.cap (${currentCap})`,
        );
      }
    }

    const effectiveFrom = options?.effectiveFrom ?? new Date();
    if (!(effectiveFrom instanceof Date) || Number.isNaN(effectiveFrom.getTime())) {
      throw new BadRequestException('effectiveFrom must be a valid Date');
    }

    const entity = this.settingRepository.create({
      key,
      value: cloneSettingValue(value),
      updatedBy: options?.updatedBy ?? null,
      effectiveFrom,
    });

    const saved = await this.settingRepository.save(entity);
    this.invalidateCache(key);
    return saved;
  }

  invalidateCache(key?: SettingsKey): void {
    if (key) {
      this.cache.delete(key);
    } else {
      this.cache.clear();
    }
  }

  async seedDefaults(): Promise<void> {
    const values = SETTINGS_KEYS.map((key) => ({
      key,
      value: cloneSettingValue(DEFAULT_SETTINGS_VALUES[key]),
    }));

    await this.settingRepository
      .createQueryBuilder()
      .insert()
      .into(Setting)
      .values(values)
      .orIgnore()
      .execute();

    this.invalidateCache();
  }
}
