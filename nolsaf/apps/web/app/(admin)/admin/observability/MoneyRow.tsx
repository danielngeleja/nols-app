import { Coins } from "lucide-react";
import { jobSays, moneySays, PARTS, type Job, type PartKey } from "./model";
import css from "./platform.module.css";

/** Every job that settles or sends money, always in sight: one dot each, beside its part. */
export default function MoneyRow({ jobs, onPick }: { jobs: Job[] | null; onPick: (part: PartKey) => void }) {
  const { broken, words } = moneySays(jobs);
  return (
    <section className={css.money} data-bad={broken || undefined} aria-label="Money jobs">
      <p><Coins aria-hidden /><span>{words}</span></p>
      {jobs && PARTS.map(({ key, label }) => {
        const mine = jobs.filter((job) => job.part === key);
        return mine.length > 0 && (
          <button key={key} type="button" onClick={() => onPick(key)} title={mine.map((job) => `${job.label}: ${jobSays(job)}`).join("\n")}>
            {label}<span aria-hidden>{mine.map((job) => <i key={job.key} data-state={job.state} />)}</span>
          </button>
        );
      })}
    </section>
  );
}
