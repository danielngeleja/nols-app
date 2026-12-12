/** Group only naming patterns that exist in the saved layout; never invent unit numbers. */
export function roomDirectory<T extends { name: string; code: string }>(rooms: T[]) {
  const groups = new Map<string, { title: string; rooms: { room: T; label: string; identifier: string | null; showCode: boolean }[] }>();
  const comparable = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const room of rooms) {
    const match = room.name.trim().match(/^(.*?)[\s_-]+(\d+)$/);
    const title = match?.[1]?.trim() || "Rooms";
    const identifier = match?.[2] || null;
    const label = identifier ? `${/apartment|studio|villa|home|bungalow/i.test(title) ? "Unit" : "Room"} ${identifier}` : room.name;
    const group = groups.get(title) || { title, rooms: [] };
    group.rooms.push({ room, label, identifier, showCode: Boolean(room.code) && comparable(room.code) !== comparable(room.name) });
    groups.set(title, group);
  }
  return [...groups.values()];
}
