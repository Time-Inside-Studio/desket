export type MemoryPolicy = 'timeline' | 'isolated' | 'global';
export type SessionCreateInput = {
  title?: string;
  timelineId?: string;
  timelineOrder?: number | null;
  memoryPolicy?: MemoryPolicy;
};
export type SessionUpdateFields = SessionCreateInput & { pinned?: boolean; archived?: boolean; summary?: string };
export type SessionUpdateInput = SessionUpdateFields & { id: string; patch?: SessionUpdateFields };

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}

function validFields(value: unknown, update: boolean): value is SessionUpdateFields {
  if (!record(value)) return false;
  const allowed = update
    ? ['title', 'timelineId', 'timelineOrder', 'memoryPolicy', 'pinned', 'archived', 'summary']
    : ['title', 'timelineId', 'timelineOrder', 'memoryPolicy'];
  if (Object.keys(value).some(key => !allowed.includes(key))) return false;
  for (const key of ['title', 'timelineId', 'summary']) {
    if (value[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > 4000)) return false;
  }
  if (value.timelineOrder !== undefined && value.timelineOrder !== null &&
    (typeof value.timelineOrder !== 'number' || !Number.isFinite(value.timelineOrder))) return false;
  if (value.memoryPolicy !== undefined && (typeof value.memoryPolicy !== 'string' ||
    !['timeline', 'isolated', 'global'].includes(value.memoryPolicy))) return false;
  return ['pinned', 'archived'].every(key => value[key] === undefined || typeof value[key] === 'boolean');
}

export function isSessionCreateInput(value: unknown): value is SessionCreateInput {
  return validFields(value, false);
}

export function isSessionUpdateInput(value: unknown): value is SessionUpdateInput {
  if (!record(value) || !isSessionId(value.id)) return false;
  const { id: _id, patch, ...fields } = value;
  return validFields(fields, true) && (patch === undefined || validFields(patch, true));
}
