export const SAMPLE_STUDENT_CODES: ReadonlySet<string> = new Set<string>([
  'P-01',
  'P-02',
  'P-03',
  'P-04',
  'P-05',
  'P-06',
  'P-07',
  'P-08',
  'P-09',
  'P-10',
  'P-11',
  'P-12',
]);

export const SAMPLE_STUDENT_PROJECT_O_IDS: ReadonlySet<string> = new Set<string>([
  'GA-05-DEM-00101-4',
  'GA-05-DEM-00102-2',
  'GA-05-DEM-00103-0',
  'GA-05-DEM-00104-8',
  'GA-05-DEM-00105-5',
  'GA-05-DEM-00106-3',
  'GA-05-DEM-00107-1',
  'GA-05-DEM-00108-9',
  'GA-05-DEM-00109-7',
  'GA-05-DEM-00110-5',
  'GA-05-DEM-00111-3',
  'GA-05-DEM-00112-1',
]);

export interface SampleCheckPerson {
  id?: string | null;
  username?: string | null;
  metadata?: Record<string, any> | null;
}

function normalizeUpper(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.toUpperCase() : null;
}

export function isSampleStudentCode(value: unknown): boolean {
  const normalized = normalizeUpper(value);
  if (!normalized) {
    return false;
  }
  return SAMPLE_STUDENT_CODES.has(normalized) || SAMPLE_STUDENT_PROJECT_O_IDS.has(normalized);
}

export function isSampleStudent(person: SampleCheckPerson | null | undefined): boolean {
  if (!person) {
    return false;
  }

  const meta = person.metadata;
  if (meta && typeof meta === 'object') {
    if (meta.sample === true || meta.isSample === true || meta.consent?.sample === true) {
      return true;
    }
    if (
      isSampleStudentCode(meta.code) ||
      isSampleStudentCode(meta.studentCode) ||
      isSampleStudentCode(meta.studentId)
    ) {
      return true;
    }
  }

  if (isSampleStudentCode(person.username) || isSampleStudentCode(person.id)) {
    return true;
  }

  return false;
}

export function isAllowStubsForRealDataEnabled(envValue?: string | undefined): boolean {
  const raw = envValue !== undefined ? envValue : process.env.ALLOW_STUBS_FOR_REAL_DATA;
  if (typeof raw !== 'string') {
    return false;
  }
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}
