import {
  LS_AI_MODEL, LS_MAX_OUTPUT_TOKENS, LS_REPLY_LENGTH_LIMIT, LS_COMPRESS_THRESHOLD, LS_TEMPRATURE, LS_SAMPLERS, LS_ROLEPLAY_STYLE, LS_SAFETY_SETTINGS,
  LS_MAX_CHAT_LENGTH, LS_FONT_SIZE, LS_IMAGE_RESOLUTION, LS_GEMINI_IMAGE_SIZE, LS_PORTRAIT_SAVE_SIZE, LS_PORTRAIT_RESIZE_ENABLED, LS_EMOTION_PANEL_ENABLED,
  LS_EMOTION_POPUP_ENABLED, LS_EMOTION_POPUP_DURATION, LS_ALWAYS_SHOW_INITIALS, LS_TEXTING_MODE, LS_RECAP_AFTER_DAYS, LS_USER_PERSONAS, LS_ACTIVE_PERSONA_ID,
  LS_INITIAL_MESSAGES, LS_SPENDING_LEDGER, LS_SPENDING_BUDGET, LS_LAST_BACKUP_AT,
} from "../../utils/constants";
import { getSpendingSnapshot } from "../spending/spending";
import { LS_LIFE_DIAL } from "../life/lifeDial";
import { LS_TOOLS } from "../tools/toolSettings";

// Automatic backups (#198). With no server, nothing can back up while the
// app is closed, so once you've backed up to Google Drive this visit with
// "daily" on, it backs up to Drive every day while the app is open. The
// passphrase is kept only in memory until the app closes, never stored.

const DAY = 24 * 60 * 60 * 1000;
export const LS_DRIVE_AUTO = "drive_auto_backup";

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Only a convenience.
  }
};

export const lastBackupAt = () => Number(read(LS_LAST_BACKUP_AT)) || 0;
export const markBackupDone = (now: number) => write(LS_LAST_BACKUP_AT, String(now));
// How often (#291): off, daily or weekly. "true" is the older daily switch.
export type DriveSchedule = "off" | "daily" | "weekly";
export const driveSchedule = (): DriveSchedule => {
  const v = read(LS_DRIVE_AUTO);
  return v === "weekly" ? "weekly" : v === "daily" || v === "true" ? "daily" : "off";
};
export const setDriveSchedule = (schedule: DriveSchedule) => write(LS_DRIVE_AUTO, schedule);
export const driveAutoOn = () => driveSchedule() !== "off";
export const scheduleMs = (schedule: DriveSchedule) => (schedule === "weekly" ? 7 * DAY : DAY);

export const driveBackupDue = (now: number, lastAt: number, schedule: DriveSchedule = "daily") => schedule !== "off" && now - lastAt >= scheduleMs(schedule);

// The same settings the full backup carries, read from where they're kept,
// for a backup made outside the Settings page.
const SETTINGS_KEYS = [
  LS_AI_MODEL, LS_MAX_OUTPUT_TOKENS, LS_REPLY_LENGTH_LIMIT, LS_COMPRESS_THRESHOLD, LS_TEMPRATURE, LS_SAMPLERS, LS_ROLEPLAY_STYLE, LS_SAFETY_SETTINGS,
  LS_MAX_CHAT_LENGTH, LS_FONT_SIZE, LS_IMAGE_RESOLUTION, LS_GEMINI_IMAGE_SIZE, LS_PORTRAIT_SAVE_SIZE, LS_PORTRAIT_RESIZE_ENABLED, LS_EMOTION_PANEL_ENABLED,
  LS_EMOTION_POPUP_ENABLED, LS_EMOTION_POPUP_DURATION, LS_ALWAYS_SHOW_INITIALS, LS_TEXTING_MODE, LS_RECAP_AFTER_DAYS, LS_USER_PERSONAS, LS_ACTIVE_PERSONA_ID,
  LS_INITIAL_MESSAGES, LS_LIFE_DIAL, LS_TOOLS,
];
export const settingsFromStorage = () => ({
  ...Object.fromEntries(SETTINGS_KEYS.map((k) => {
    const raw = read(k);
    if (raw == null) return [k, undefined];
    try {
      return [k, JSON.parse(raw)];
    } catch {
      return [k, raw];
    }
  })),
  [LS_SPENDING_LEDGER]: getSpendingSnapshot().ledger,
  [LS_SPENDING_BUDGET]: getSpendingSnapshot().budget,
});
