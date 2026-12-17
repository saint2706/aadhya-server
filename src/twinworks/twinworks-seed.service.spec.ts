import { readFileSync } from 'fs';
import { join } from 'path';
import type { DataSource } from 'typeorm';
import { Role } from '../entities/role.entity';
import { Support } from '../entities/support.entity';
import { TwinWorksSeedService, validateTwinWorksSeedData } from './twinworks-seed.service';

const rawTwinWorks = JSON.parse(
  readFileSync(join(process.cwd(), 'src/data/seed/TwinWorks_Seed.json'), 'utf8'),
);
const rawPhysicalDraft = JSON.parse(
  readFileSync(join(process.cwd(), 'src/data/seed/physical_minimums_draft.json'), 'utf8'),
);

function createSeedHarness() {
  const roles: Role[] = [];
  const supports: Support[] = [];

  const roleRepo = {
    find: jest.fn(async () => roles.map((r) => ({ ...r }))),
    create: jest.fn((data: Partial<Role>) => ({ ...data }) as Role),
    save: jest.fn(async (entity: Role) => {
      const now = new Date();
      const idx = roles.findIndex((r) => r.id === entity.id);
      if (idx >= 0) {
        roles[idx] = { ...roles[idx], ...entity, updatedAt: now };
        return roles[idx];
      }
      const created = { ...entity, createdAt: now, updatedAt: now };
      roles.push(created);
      return created;
    }),
  };

  const supportRepo = {
    find: jest.fn(async () => supports.map((s) => ({ ...s }))),
    create: jest.fn((data: Partial<Support>) => ({ ...data }) as Support),
    save: jest.fn(async (entity: Support) => {
      const now = new Date();
      const idx = supports.findIndex((s) => s.id === entity.id);
      if (idx >= 0) {
        supports[idx] = { ...supports[idx], ...entity, updatedAt: now };
        return supports[idx];
      }
      const created = { ...entity, createdAt: now, updatedAt: now };
      supports.push(created);
      return created;
    }),
  };

  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Role) return roleRepo;
      if (entity === Support) return supportRepo;
      throw new Error(`Unexpected repo: ${String(entity)}`);
    }),
  };

  const dataSource = {
    transaction: jest.fn(async <T>(work: (m: typeof manager) => Promise<T>) => work(manager)),
  } as unknown as DataSource;

  const seeder = new TwinWorksSeedService(dataSource);
  return { seeder, roles, supports, dataSource };
}

describe('TwinWorksSeedService (D1)', () => {
  it('seeds 33 roles (R01-R25, I01-I08) and 7 supports with physical minimums and physicalHelps idempotently', async () => {
    const { seeder, roles, supports, dataSource } = createSeedHarness();

    const first = await seeder.seedFromFiles();
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(first.roles).toEqual({ created: 33, updated: 0, unchanged: 0, total: 33 });
    expect(first.supports).toEqual({ created: 7, updated: 0, unchanged: 0, total: 7 });

    expect(roles).toHaveLength(33);
    expect(supports).toHaveLength(7);

    const r01 = roles.find((r) => r.id === 'R01');
    expect(r01).toMatchObject({
      id: 'R01',
      name: 'Assembly Operator',
      family: 'Assembly',
      stream: 'Livelihood Jobs',
      physicalMinimums: { vision: 60, movement: 50 },
    });

    const i01 = roles.find((r) => r.id === 'I01');
    expect(i01).toMatchObject({
      id: 'I01',
      stream: 'Livelihood Projects',
      physicalMinimums: { vision: 60, movement: 75 },
      colourVisionCheck: false,
    });

    const colourFlaggedIds = roles
      .filter((r) => r.colourVisionCheck)
      .map((r) => r.id)
      .sort();
    expect(colourFlaggedIds).toEqual(['I02', 'I06', 'R09']);

    const seating = supports.find((s) => s.id === 'seating');
    expect(seating?.helps).toEqual({ kin: 20 });
    expect(seating?.physicalHelps).toEqual({ movement: 25 });

    const buddy = supports.find((s) => s.id === 'buddy');
    expect(buddy?.physicalHelps).toEqual({ vision: 10, movement: 10 });

    const routine = supports.find((s) => s.id === 'routine');
    expect(routine?.physicalHelps).toEqual({});

    // Re-running seed is a complete no-op
    const second = await seeder.seedFromFiles();
    expect(second.roles).toEqual({ created: 0, updated: 0, unchanged: 33, total: 33 });
    expect(second.supports).toEqual({ created: 0, updated: 0, unchanged: 7, total: 7 });
  });

  it('normalizes mobility alias to movement and updates only modified rows on re-seed', async () => {
    const { seeder, roles } = createSeedHarness();
    await seeder.seed(rawTwinWorks, rawPhysicalDraft);

    const modifiedDraft = JSON.parse(JSON.stringify(rawPhysicalDraft));
    modifiedDraft.groups.wiring.minimums = { vision: 75, mobility: 55 };

    const updated = await seeder.seed(rawTwinWorks, modifiedDraft);
    expect(updated.roles).toEqual({ created: 0, updated: 1, unchanged: 32, total: 33 });
    expect(updated.supports).toEqual({ created: 0, updated: 0, unchanged: 7, total: 7 });

    const r09 = roles.find((r) => r.id === 'R09');
    expect(r09?.physicalMinimums).toEqual({ vision: 75, movement: 55 });
  });

  it('rejects malformed seed inputs cleanly', () => {
    expect(() => validateTwinWorksSeedData(null, rawPhysicalDraft)).toThrow(/Malformed TwinWorks/);
    expect(() => validateTwinWorksSeedData(rawTwinWorks, [])).toThrow(/Malformed physical/);

    const badAttrDraft = JSON.parse(JSON.stringify(rawPhysicalDraft));
    badAttrDraft.groups.wiring.minimums = { unknown_sense: 50 };
    expect(() => validateTwinWorksSeedData(rawTwinWorks, badAttrDraft)).toThrow(
      /unknown attribute/i,
    );
  });
});
