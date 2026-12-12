// Activity identifiers match the web booking workspace; saved ticks are shared across clients.
export type ActivityPlanSource = { packageSnapshot?: any; metadata?: any; plannedActivities?: string | null; description?: string | null };
type ActivityPeriod = "Morning" | "Afternoon" | "Evening" | "Anytime";
type ActivityEntry = { id: string; label: string; period: ActivityPeriod; timeLabel?: string };
type ActivityDayGroup = { day: number; label: string; title?: string; description?: string; items: ActivityEntry[] };

function slugifyActivityLabel(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function detectActivityPeriod(label: string): ActivityPeriod {
  const s = label.toUpperCase();
  if (s.includes("MORNING") || s.includes("BREAKFAST") || s.includes("SUNRISE")) return "Morning";
  if (s.includes("AFTERNOON") || s.includes("LUNCH") || s.includes("NOON")) return "Afternoon";
  if (s.includes("EVENING") || s.includes("DINNER") || s.includes("SUNSET") || s.includes("NIGHT") || s.includes("CAMPFIRE")) return "Evening";
  return "Anytime";
}

function parseTimedActivity(line: string): { timeLabel?: string; label: string } | null {
  const cleaned = String(line || "").trim();
  if (!cleaned) return null;

  const range = cleaned.match(/^([01]?\d:[0-5]\d)\s*[-–]\s*([01]?\d:[0-5]\d)\s*[:\-]?\s*(.+)$/i);
  if (range) {
    const timeLabel = `${range[1]} - ${range[2]}`;
    const label = String(range[3] || "").trim();
    if (!label) return null;
    return { timeLabel, label };
  }

  const startOnly = cleaned.match(/^([01]?\d|2[0-3]):([0-5]\d)\s*[:\-]?\s*(.+)$/i);
  if (startOnly) {
    const label = String(startOnly[3] || "").trim();
    if (!label) return null;
    return { timeLabel: `${startOnly[1]}:${startOnly[2]}`, label };
  }

  return null;
}

function parseStructuredActivity(value: unknown): { timeLabel?: string; label: string } | null {
  if (typeof value === "string") {
    const timed = parseTimedActivity(value);
    if (timed) return timed;
    const label = value.trim();
    return label ? { label } : null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const row = value as Record<string, unknown>;
  const start = String(row.time || row.startTime || row.from || "").trim();
  const end = String(row.endTime || row.to || "").trim();
  const label = String(row.label || row.activity || row.name || row.title || row.description || "").trim();
  if (!label) return null;

  return {
    label,
    timeLabel: start && end ? `${start} - ${end}` : (start || undefined),
  };
}

function structuredPlanFromBooking(booking: ActivityPlanSource): ActivityDayGroup[] {
  const pkg = (booking.packageSnapshot as any) || null;
  const md = (booking.metadata as any) || null;

  const candidates: unknown[] = [
    md?.agreedPlan?.itinerary,
    md?.confirmedPlan?.itinerary,
    md?.servicePlan?.itinerary,
    md?.agentPlan?.itinerary,
    md?.itinerary,
    pkg?.itinerary,
    pkg?.package?.itinerary,
    pkg?.selectedPackage?.itinerary,
    pkg?.details?.itinerary,
    pkg?.dayByDay?.itinerary,
    pkg?.timeline,
  ];

  const itinerary = candidates.find((v) => Array.isArray(v) && v.length > 0);
  if (!Array.isArray(itinerary) || itinerary.length === 0) return [];

  const groups: ActivityDayGroup[] = itinerary
    .map((dayRaw, index) => {
      if (!dayRaw || typeof dayRaw !== "object" || Array.isArray(dayRaw)) return null;
      const day = dayRaw as Record<string, unknown>;
      const dayNum = Number(day.day);
      const resolvedDay = Number.isFinite(dayNum) && dayNum > 0 ? dayNum : (index + 1);

      const itemsRaw: unknown[] = [
        ...(Array.isArray(day.timeline) ? day.timeline : []),
        ...(Array.isArray(day.events) ? day.events : []),
        ...(Array.isArray(day.activities) ? day.activities : []),
      ];

      const items = itemsRaw
        .map((it, itemIndex) => {
          const parsed = parseStructuredActivity(it);
          if (!parsed) return null;
          return {
            id: `d${resolvedDay}-${itemIndex + 1}-${slugifyActivityLabel(parsed.timeLabel ? `${parsed.timeLabel}-${parsed.label}` : parsed.label) || "activity"}`,
            label: parsed.label,
            period: detectActivityPeriod(parsed.label),
            timeLabel: parsed.timeLabel,
          } as ActivityEntry;
        })
        .filter(Boolean) as ActivityEntry[];

      if (items.length === 0) return null;
      return {
        day: resolvedDay,
        label: `Day ${resolvedDay}`,
        title: String(day.title || day.name || "").trim() || undefined,
        description: String(day.description || day.notes || "").trim() || undefined,
        items,
      } as ActivityDayGroup;
    })
    .filter((g): g is ActivityDayGroup => !!g)
    .sort((a, b) => a.day - b.day);

  return groups;
}

export function buildOperatorActivityPlan(booking: ActivityPlanSource): ActivityDayGroup[] {
  const structured = structuredPlanFromBooking(booking);
  if (structured.length > 0) return structured;

  const groups = new Map<number, { title?: string; descriptionLines: string[]; items: Array<{ timeLabel?: string; label: string }> }>();
  const activitySource = booking.plannedActivities || booking.description || "";

  if (activitySource) {
    const rawLines = activitySource
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    let currentDay = 1;
    for (const rawLine of rawLines) {
      const line = rawLine.replace(/^[\-*•]+\s*/, "").trim();
      if (!line) continue;

      const dayMatch = line.match(/^DAY\s*(\d+)\s*:?(.*)$/i);
      if (dayMatch) {
        const parsedDay = Number(dayMatch[1]);
        if (Number.isFinite(parsedDay) && parsedDay > 0) currentDay = parsedDay;
        const rest = String(dayMatch[2] || "").trim();
        const bucket = groups.get(currentDay) || { title: "", descriptionLines: [], items: [] };
        if (rest) {
          const timed = parseTimedActivity(rest);
          if (timed) {
            bucket.items.push(timed);
          } else if (!bucket.title) {
            bucket.title = rest;
          } else {
            bucket.descriptionLines.push(rest);
          }
        }
        groups.set(currentDay, bucket);
        continue;
      }

      const bucket = groups.get(currentDay) || { title: "", descriptionLines: [], items: [] };
      const timed = parseTimedActivity(line);
      if (timed) {
        bucket.items.push(timed);
        groups.set(currentDay, bucket);
        continue;
      }

      const lineSplits = line
        .split(/[;,|]/)
        .map((x) => x.trim())
        .filter((x) => x.length > 2 && x.length < 180);

      if (lineSplits.length > 1) {
        lineSplits.forEach((segment) => {
          const segTimed = parseTimedActivity(segment);
          if (segTimed) bucket.items.push(segTimed);
          else bucket.items.push({ label: segment });
        });
      } else if (lineSplits.length === 1) {
        const single = lineSplits[0];
        if (!bucket.title && single.length <= 90 && !bucket.items.length) {
          bucket.title = single;
        } else if (!bucket.items.length && single.length > 60) {
          bucket.descriptionLines.push(single);
        } else {
          bucket.items.push({ label: single });
        }
      }

      groups.set(currentDay, bucket);
    }
  }

  return Array.from(groups.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([day, group]) => ({
      day,
      label: `Day ${day}`,
      title: group.title ? group.title : undefined,
      description: group.descriptionLines.length > 0 ? group.descriptionLines.join(" ") : undefined,
      items: group.items.map((item, index) => ({
        id: `d${day}-${index + 1}-${slugifyActivityLabel(item.timeLabel ? `${item.timeLabel}-${item.label}` : item.label) || "activity"}`,
        label: item.label,
        period: detectActivityPeriod(item.label),
        timeLabel: item.timeLabel,
      })),
    }))
    .filter((g) => g.items.length > 0);
}
