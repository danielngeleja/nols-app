/** Only show a status breakdown when the API returned every listing. */
export function propertySummary(response: { total?: number; items?: { status?: string }[] }) {
  if (response.total == null || !Number.isFinite(Number(response.total)) || Number(response.total) < 0) return null;
  const total = Number(response.total);
  const items = Array.isArray(response.items) ? response.items : [];
  if (items.length !== total) return { total, caption: "View all listings" };
  const approved = items.filter(item => item.status?.toUpperCase() === "APPROVED").length;
  const remaining = total - approved;
  return { total, caption: `${approved} approved · ${remaining} other` };
}
