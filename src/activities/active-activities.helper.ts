import type { Activity } from '../entities/activity.entity';

/**
 * Filters an activity list to only active items belonging to the active
 * questionnaire version (isActive !== false and version <= activeVersion when set).
 * Deduplicates by itemKey defensively by keeping the highest version.
 */
export function filterActiveActivitiesForVersion(
  activities: ReadonlyArray<Activity>,
  activeVersion?: number | null,
): Activity[] {
  const filtered = activities.filter((activity) => {
    if (activity.isActive === false) {
      return false;
    }
    if (activeVersion !== null && activeVersion !== undefined) {
      const version = activity.version ?? 1;
      if (version > activeVersion) {
        return false;
      }
    }
    return true;
  });

  const keyed = new Map<string, Activity>();
  const unkeyed: Activity[] = [];

  for (const activity of filtered) {
    if (!activity.itemKey) {
      unkeyed.push(activity);
      continue;
    }
    const existing = keyed.get(activity.itemKey);
    if (!existing || (activity.version ?? 1) > (existing.version ?? 1)) {
      keyed.set(activity.itemKey, activity);
    }
  }

  const combined = [...keyed.values(), ...unkeyed];
  combined.sort((a, b) => {
    const orderA = typeof a.metadata?.displayOrder === 'number' ? a.metadata.displayOrder : null;
    const orderB = typeof b.metadata?.displayOrder === 'number' ? b.metadata.displayOrder : null;
    if (orderA !== null && orderB !== null && orderA !== orderB) {
      return orderA - orderB;
    }
    if (orderA !== null && orderB === null) return -1;
    if (orderA === null && orderB !== null) return 1;
    return 0;
  });

  return combined;
}
