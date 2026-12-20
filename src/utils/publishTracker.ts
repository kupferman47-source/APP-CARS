export type SocialPublishChannel = 'status' | 'instagram' | 'facebook' | 'grupos';

export type VehiclePublishRecord = Partial<Record<SocialPublishChannel, string>>;
export type PublishLogMap = Record<string, VehiclePublishRecord>;

const PUBLISH_LOG_STORAGE_KEY = 'usadofacil_social_publish_log_v1';

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isPublishedToday(iso?: string): boolean {
  if (!iso) return false;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return false;
  return getLocalDateKey(parsed) === getLocalDateKey(new Date());
}

export function loadPublishLog(): PublishLogMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PUBLISH_LOG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as PublishLogMap;
  } catch {
    return {};
  }
}

export function savePublishLog(log: PublishLogMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PUBLISH_LOG_STORAGE_KEY, JSON.stringify(log));
  } catch {
    // Ignore storage quota errors
  }
}

export function markVehiclesPublished(
  current: PublishLogMap,
  vehicleIds: string[],
  channel: SocialPublishChannel
): PublishLogMap {
  const now = new Date().toISOString();
  const next: PublishLogMap = { ...current };
  for (const id of vehicleIds) {
    next[id] = {
      ...(next[id] || {}),
      [channel]: now,
    };
  }
  savePublishLog(next);
  return next;
}

export function toggleVehicleChannelPublishedToday(
  current: PublishLogMap,
  vehicleId: string,
  channel: SocialPublishChannel
): PublishLogMap {
  const existing = current[vehicleId] || {};
  const nextRecord: VehiclePublishRecord = { ...existing };
  if (isPublishedToday(existing[channel])) {
    delete nextRecord[channel];
  } else {
    nextRecord[channel] = new Date().toISOString();
  }
  const next: PublishLogMap = {
    ...current,
    [vehicleId]: nextRecord,
  };
  savePublishLog(next);
  return next;
}

export function hasAnyPublishToday(record?: VehiclePublishRecord): boolean {
  if (!record) return false;
  return Boolean(
    isPublishedToday(record.status) ||
      isPublishedToday(record.instagram) ||
      isPublishedToday(record.facebook) ||
      isPublishedToday(record.grupos)
  );
}

export function getPublishedTodayLabels(record?: VehiclePublishRecord): string[] {
  if (!record) return [];
  const labels: string[] = [];
  if (isPublishedToday(record.status)) labels.push('Status');
  if (isPublishedToday(record.instagram)) labels.push('Instagram');
  if (isPublishedToday(record.facebook)) labels.push('Facebook');
  if (isPublishedToday(record.grupos)) labels.push('Grupos');
  return labels;
}

export function formatShortPublishStamp(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (isPublishedToday(iso)) {
    return `Hoje ${hh}:${mm}`;
  }
  const day = String(d.getDate()).padStart(2, '0');
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${mon}`;
}
