"use client";

/**
 * Where, when, who: three joined steps that write the question for you. A tap
 * fills its step and the next one opens, so three taps are a full search.
 */
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { datesDraft, finderMessage, whenChoices, type TripPick } from "@/lib/twigaFinder";

type Step = keyof TripPick;
const NAMES: Record<Step, [string, string]> = { where: ["Where", "Anywhere"], when: ["When", "Any date"], who: ["Guests", "Any"] };

export default function TripFinder({ places, thisStay, pick, onPick, onAsk, onDraft }: {
  places: Array<{ name: string; count: number | null }>;
  thisStay: boolean;
  pick: TripPick;
  onPick: (pick: TripPick) => void;
  onAsk: (question: string) => void;
  onDraft: (text: string) => void;
}) {
  const steps: Step[] = thisStay ? ["when", "who"] : ["where", "when", "who"];
  const [step, setStep] = useState<Step>(steps[0]);
  const at = steps.indexOf(step);
  const choose = (value: string | number) => {
    // A second tap clears the choice and stays on the step.
    const cleared = pick[step] === value;
    onPick({ ...pick, [step]: cleared ? null : value });
    if (!cleared && steps[at + 1]) setStep(steps[at + 1]);
  };
  const options: Array<{ value: string | number; count?: number | null }> =
    step === "where" ? places.map(({ name, count }) => ({ value: name, count })) : step === "when" ? whenChoices().map((value) => ({ value })) : [1, 2, 3, 4, 5, 6].map((value) => ({ value }));
  const shown = options.length + (step === "when" ? 1 : 0);

  return (
    <div className="twg-finder">
      <div className="twg-steps" style={{ "--at": at, "--of": steps.length } as React.CSSProperties}>
        {steps.map((name) => (
          <button key={name} type="button" aria-expanded={name === step} aria-controls="twg-options" onClick={() => setStep(name)}
            className={`twg-step${name === step ? " is-on" : ""}${pick[name] != null ? " is-set" : ""}`}>
            <small>{NAMES[name][0]}</small>
            <b key={String(pick[name])}>{pick[name] ?? NAMES[name][1]}</b>
          </button>
        ))}
        <i aria-hidden />
      </div>

      <div className="twg-options" id="twg-options" style={{ "--cols": shown > 4 ? 3 : 2 } as React.CSSProperties} key={step} role="group" aria-label={NAMES[step][0]}>
        {options.map(({ value, count }, i) => (
          <button key={value} type="button" aria-pressed={pick[step] === value} className="twg-option" style={{ animationDelay: `${i * 35}ms` }} onClick={() => choose(value)}>
            {value}{count ? <span aria-label={`${count} stays`}>{count}</span> : null}
          </button>
        ))}
        {step === "when" && (
          <button type="button" className="twg-option is-other" style={{ animationDelay: `${options.length * 35}ms` }} onClick={() => onDraft(datesDraft(pick, thisStay))}>Other dates</button>
        )}
      </div>

      <button type="button" className="twg-go" onClick={() => onAsk(finderMessage(pick, thisStay))}>
        {thisStay ? "Check this stay" : "Find stays"}<ArrowRight aria-hidden />
      </button>
    </div>
  );
}
