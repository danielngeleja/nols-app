import type { DiscoveryEvent, DiscoveryItineraryDay } from "./types";
const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const text = (v: unknown) => typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
function event(value: unknown): DiscoveryEvent | null {
  const e = record(value);
  if (Object.keys(e).length) {
    const parts = text(e.time).split(/\s*[-–—]\s*/).filter(Boolean);
    const start = text(e.startTime || e.start || parts[0]), end = text(e.endTime || e.end || parts[1]);
    const activity = text(e.label || e.activity || e.description), description = text(e.description);
    return start || end || activity ? { start, end, activity, vibe: text(e.difficulty || e.experienceVibe || e.vibe), ...(description && description !== activity ? { description } : {}) } : null;
  }
  const line = text(value); if (!line) return null;
  const range = line.match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})\s*[-–—]\s*(.+)$/);
  if (range) return { start: range[1], end: range[2], activity: range[3].trim(), vibe: "" };
  const start = line.match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(.+)$/);
  return start ? { start: start[1], end: "", activity: start[2].trim(), vibe: "" } : { start: "", end: "", activity: line, vibe: "" };
}
/** Shared by the traveller's approved catalogue and the partner's package view. */
export function normalizeTourItinerary(value: unknown): DiscoveryItineraryDay[] {
  if (!Array.isArray(value)) return [];
  return value.map((raw, index) => {
    const day = record(raw);
    const structured = Array.isArray(day.events) ? day.events.map(event).filter((e): e is DiscoveryEvent => !!e) : [];
    const timeline = Array.isArray(day.timeline) ? day.timeline : typeof day.timeline === "string" ? day.timeline.split(/\n+/) : [];
    return { day: Number(day.day ?? index + 1) || index + 1, title: text(day.title), description: text(day.description), events: structured.length ? structured : timeline.map(event).filter((e): e is DiscoveryEvent => !!e) };
  }).filter(day => day.title || day.description || day.events.length);
}
