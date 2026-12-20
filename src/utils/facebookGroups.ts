import { getLocalDateKey } from './publishTracker';
import {
  loadCloudFacebookGroups,
  saveFacebookGroupsToCloud,
  type CloudFacebookGroupItem,
} from './firebaseSync';

export type SavedFacebookGroup = CloudFacebookGroupItem;

export const MAX_SAVED_FACEBOOK_GROUPS = 21;

const GROUPS_STORAGE_KEY = 'usadofacil_fb_groups_v1';
const GROUP_POST_LOG_STORAGE_KEY = 'usadofacil_fb_group_post_log_v1';

// Map: vehicleId -> { [groupId]: YYYY-MM-DD }
export type FacebookGroupPostLog = Record<string, Record<string, string>>;

export function normalizeFacebookGroupUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (!/facebook\.com|fb\.com|fb\.me/i.test(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function inferFacebookGroupName(url: string, indexFallback: number): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const groupsIdx = segments.findIndex((s) => s.toLowerCase() === 'groups');
    const slug = groupsIdx >= 0 ? segments[groupsIdx + 1] : segments[0];
    if (slug && !/^\d+$/.test(slug)) {
      const pretty = decodeURIComponent(slug)
        .replace(/[-_.]+/g, ' ')
        .trim();
      if (pretty.length >= 2) {
        return pretty.charAt(0).toUpperCase() + pretty.slice(1);
      }
    }
  } catch {
    // Ignore parse failure
  }
  return `Grupo Facebook #${indexFallback}`;
}

export function loadLocalFacebookGroups(): SavedFacebookGroup[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GROUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedFacebookGroup =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as SavedFacebookGroup).id === 'string' &&
              typeof (item as SavedFacebookGroup).url === 'string'
          )
      )
      .slice(0, MAX_SAVED_FACEBOOK_GROUPS);
  } catch {
    return [];
  }
}

export function saveLocalFacebookGroups(groups: SavedFacebookGroup[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      GROUPS_STORAGE_KEY,
      JSON.stringify(groups.slice(0, MAX_SAVED_FACEBOOK_GROUPS))
    );
  } catch {
    // Ignore quota errors
  }
}

export async function hydrateFacebookGroupsFromCloud(): Promise<SavedFacebookGroup[] | null> {
  const cloud = await loadCloudFacebookGroups();
  if (!cloud) return null;
  const sliced = cloud.slice(0, MAX_SAVED_FACEBOOK_GROUPS);
  saveLocalFacebookGroups(sliced);
  return sliced;
}

export function persistFacebookGroups(groups: SavedFacebookGroup[]): void {
  const sliced = groups.slice(0, MAX_SAVED_FACEBOOK_GROUPS);
  saveLocalFacebookGroups(sliced);
  void saveFacebookGroupsToCloud(sliced);
}

export function loadFacebookGroupPostLog(): FacebookGroupPostLog {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(GROUP_POST_LOG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as FacebookGroupPostLog;
  } catch {
    return {};
  }
}

export function saveFacebookGroupPostLog(log: FacebookGroupPostLog): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GROUP_POST_LOG_STORAGE_KEY, JSON.stringify(log));
  } catch {
    // Ignore storage errors
  }
}

export function isPostedInGroupToday(
  log: FacebookGroupPostLog,
  vehicleId: string,
  groupId: string
): boolean {
  return log[vehicleId]?.[groupId] === getLocalDateKey();
}

export function markGroupPostedToday(
  log: FacebookGroupPostLog,
  vehicleId: string,
  groupId: string
): FacebookGroupPostLog {
  const today = getLocalDateKey();
  const next: FacebookGroupPostLog = {
    ...log,
    [vehicleId]: {
      ...(log[vehicleId] || {}),
      [groupId]: today,
    },
  };
  saveFacebookGroupPostLog(next);
  return next;
}

export function toggleGroupPostedToday(
  log: FacebookGroupPostLog,
  vehicleId: string,
  groupId: string
): FacebookGroupPostLog {
  const today = getLocalDateKey();
  const existingForVehicle = { ...(log[vehicleId] || {}) };
  if (existingForVehicle[groupId] === today) {
    delete existingForVehicle[groupId];
  } else {
    existingForVehicle[groupId] = today;
  }
  const next: FacebookGroupPostLog = {
    ...log,
    [vehicleId]: existingForVehicle,
  };
  saveFacebookGroupPostLog(next);
  return next;
}

export function countVehicleGroupsPostedToday(
  log: FacebookGroupPostLog,
  vehicleId: string,
  groups: SavedFacebookGroup[]
): number {
  const today = getLocalDateKey();
  const map = log[vehicleId];
  if (!map) return 0;
  return groups.reduce((acc, g) => (map[g.id] === today ? acc + 1 : acc), 0);
}
