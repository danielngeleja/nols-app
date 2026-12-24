import { ChevronDown } from "lucide-react";
import { eventAnswers } from "@/lib/eventSeo";
import type { EventPage } from "@/lib/eventStays";
import css from "./answers.module.css";

/** Short answers to what people search for. Opening one closes the other. */
export default function Answers({ page }: { page: EventPage }) {
  return (
    <section className={css.box} aria-labelledby="good-to-know">
      <h2 id="good-to-know">Good to know</h2>
      <div>{eventAnswers(page).map(({ ask, say }, i) => <details key={ask} name="good-to-know" open={i === 0}><summary>{ask}<ChevronDown aria-hidden /></summary><p>{say}</p></details>)}</div>
    </section>
  );
}
