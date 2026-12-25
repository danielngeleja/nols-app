/** The ring of twelve months, shared by the home page and the Long stays page. It fills a 160 by 160 square whose corner is at 15, 0. */
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const CENTRE = { x: 95, y: 80 };
const RADIUS = 65;

const point = (degrees: number) => {
  const angle = ((degrees - 90) * Math.PI) / 180;
  return [(CENTRE.x + RADIUS * Math.cos(angle)).toFixed(1), (CENTRE.y + RADIUS * Math.sin(angle)).toFixed(1)];
};

/** Each month's part of the ring and the middle of it, where its name stands. */
export const RING = MONTHS.map((name, i) => {
  const [x, y] = point(i * 30 + 15);
  return { name, x, y: Number(y) + 4, d: `M${point(i * 30 + 1.2).join(" ")} A${RADIUS} ${RADIUS} 0 0 1 ${point(i * 30 + 28.8).join(" ")}` };
});
