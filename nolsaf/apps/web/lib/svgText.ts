import { Fragment, isValidElement, type ReactNode } from "react";

const KEBAB = /^(stroke|stop|fill|clip|font|text)[A-Z]/;
const safe = (value: unknown) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** A still drawing as SVG text, so the picture maker can use the page's own. Only for parts without hooks; classes and styles are left out. */
export function svgText(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(svgText).join("");
  if (typeof node === "string" || typeof node === "number") return safe(node);
  if (!isValidElement<Record<string, unknown>>(node)) return "";
  const { children, ...props } = node.props, type: unknown = node.type;
  if (typeof type === "function") return svgText((type as (props: unknown) => ReactNode)(node.props));
  const inside = svgText(children as ReactNode);
  if (type === Fragment) return inside;
  const said = Object.entries(props).filter(([key, value]) => key !== "className" && key !== "style" && value != null && value !== false)
    .map(([key, value]) => ` ${KEBAB.test(key) ? key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`) : key}="${safe(value)}"`).join("");
  return `<${String(type)}${said}>${inside}</${String(type)}>`;
}
