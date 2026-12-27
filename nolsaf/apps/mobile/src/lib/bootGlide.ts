import type { View } from "react-native";

export type GlideTarget = { x: number; y: number; width: number };

/**
 * Where the opening logo lands: the first screen offers its own logo, and the
 * boot screen asks for its place when the app is ready. With no logo in view,
 * as on the lock screen, the boot screen simply fades.
 */
let logo: View | null = null;
let hidden = false;

export const offerBootLogo = (view: View | null) => { logo = view; };
export const hideBootLogo = (value: boolean) => { hidden = value; };

export function bootLogoPlace(): Promise<GlideTarget | null> {
  const view = logo;
  if (!view || hidden) return Promise.resolve(null);
  return new Promise((done) => {
    const limit = setTimeout(() => done(null), 200);
    view.measureInWindow((x, y, width, height) => {
      clearTimeout(limit);
      done(width > 0 && y >= 0 ? { x: x + width / 2, y: y + height / 2, width } : null);
    });
  });
}
