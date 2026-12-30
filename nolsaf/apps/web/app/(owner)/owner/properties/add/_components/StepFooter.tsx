"use client";

import { createContext, useContext } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

/** The names of the steps on either side, so the buttons say where they go. */
export const StepNamesContext = createContext<{ prev?: string; next?: string }>({});

export function StepFooter({
  onPrev,
  onNext,
  prevDisabled,
  nextDisabled,
  prevLabel,
  nextLabel,
}: {
  onPrev: () => void;
  onNext: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  prevLabel?: string;
  nextLabel?: string;
}) {
  const names = useContext(StepNamesContext);
  return (
    <div className="ap-step-foot">
      {!prevDisabled ? (
        <button type="button" onClick={onPrev} className="ap-btn">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {prevLabel ?? names.prev ?? "Previous"}
        </button>
      ) : null}
      <button type="button" onClick={onNext} disabled={!!nextDisabled} className="ap-btn is-primary">
        {nextLabel ?? (names.next ? `Continue to ${names.next}` : "Continue")}
        <ArrowRight className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
