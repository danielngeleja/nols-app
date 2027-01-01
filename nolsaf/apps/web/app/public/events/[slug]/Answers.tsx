"use client";

import { useState } from "react";
import { BedDouble, ChevronDown, Flag, MapPin, Moon, RotateCcw, Ticket, type LucideIcon } from "lucide-react";
import { eventAnswers, type Asked } from "@/lib/eventSeo";
import type { EventPage } from "@/lib/eventStays";
import css from "./answers.module.css";

const ICON: Record<Asked, LucideIcon> = { BED: BedDouble, PLACE: MapPin, NIGHTS: Moon, ENTRY: Ticket, CHANGE: RotateCcw, WHO: Flag };

/** Short answers to what people search for. Wide, the answer stands beside its question; on a phone it opens under it. */
export default function Answers({ page }: { page: EventPage }) {
  const [open, setOpen] = useState(0), answers = eventAnswers(page);
  return (
    <section className={css.box} aria-labelledby="good-to-know">
      <h2 id="good-to-know">Good to know</h2>
      <ol>
        {answers.map(({ about, ask, say }, i) => {
          const Icon = ICON[about], on = i === open;
          return (
            <li key={ask} data-on={on || undefined}>
              <button type="button" aria-expanded={on} aria-controls={`answer-${i}`} onClick={() => setOpen(i)}><i aria-hidden><Icon /></i><span>{ask}</span><ChevronDown aria-hidden /></button>
              <div id={`answer-${i}`} style={{ gridRow: `1 / span ${answers.length}` }}><b aria-hidden>{ask}</b><p>{say}</p></div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
