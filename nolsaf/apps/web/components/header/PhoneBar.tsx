"use client";

// The phone header outside the account area: the mark, language and currency, and the menu,
// on one slim bar that keeps its size at the top of the page and after scrolling.

import type { Ref } from "react";
import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import GlobalPicker from "@/components/GlobalPicker";
import css from "./phone-bar.module.css";

export default function PhoneBar({ box, open, onMenu }: { box: Ref<HTMLElement>; open: boolean; onMenu: () => void }) {
  return (
    <header ref={box} className={css.holder}>
      <div className={css.bar}>
        <Link href="/public" className={css.mark} aria-label="NoLSAF Home"><BrandMark size={25} light="slow" /></Link>
        <GlobalPicker variant="dark" />
        <button type="button" className={css.menu} onClick={onMenu} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open}>
          <span aria-hidden><i /><i /><i /></span>
        </button>
      </div>
    </header>
  );
}
