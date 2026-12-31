/** Word by word: "NoLSAF VILLA" becomes "NoLSAF Villa", "DAR-ES-SALAAM" becomes "Dar es Salaam". Mixed-case words and short codes stay as typed. */
export function titleCase(s: string, joinHyphens = false) {
      const small = new Set(["es", "wa", "ya", "na", "la", "of", "and", "the"]);
      const codes = new Set(["CBD", "VIP", "BNB", "B&B", "UN", "TZ", "II", "III", "IV"]);
      const text = joinHyphens ? String(s || "").replace(/(\p{L})-(?=\p{L})/gu, "$1 ") : String(s || "");
      const allCaps = text === text.toUpperCase();
      let index = 0;
      return text
        .split(/(\s+)/)
        .map((w) => {
          if (!/\p{L}/u.test(w)) return w;
          const first = index++ === 0;
          const lower = w.toLowerCase();
          const cap = lower.charAt(0).toUpperCase() + lower.slice(1);
          if (small.has(lower)) return first ? cap : lower;
          if (w !== w.toUpperCase()) return w; // mixed case is deliberate (NoLSAF)
          if (codes.has(w)) return w; // CBD, VIP stay
          return w.length <= 3 && !allCaps ? w : cap; // VILLA -> Villa, DAR -> Dar
        })
        .join("");
    }
