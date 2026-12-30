"use client";

import { ArrowRight, Cloud, Laptop, Plus } from "lucide-react";
import { listingStepOrder, restoreListingStep } from "./listingFlow";

type LocalDraft = {
  title?: string;
  type?: string;
  district?: string;
  timestamp?: string;
  currentStep?: number;
  flowVersion?: number;
  eventHireIncluded?: boolean;
  rentalMode?: string;
};

type ServerDraft = {
  id: number;
  title?: string;
  updatedAt?: string;
};

function formatTime(ts?: string) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "short", day: "numeric" }).format(d);
}

export function ResumeDraftScreen({
  localDraft,
  serverDrafts,
  stepTitles,
  onContinueLocal,
  onContinueServer,
  onStartNew,
  onDismiss,
}: {
  localDraft: LocalDraft | null;
  serverDrafts: ServerDraft[];
  stepTitles: readonly string[];
  onContinueLocal: () => void;
  onContinueServer: (id: number) => void;
  onStartNew: () => void;
  onDismiss: () => void;
}) {
  const hasAny = !!localDraft || serverDrafts.length > 0;
  if (!hasAny) return null;

  const localStep = restoreListingStep(localDraft?.currentStep, localDraft?.flowVersion);
  const localStepTitle = stepTitles[localStep] || "Basic details";
  const order = listingStepOrder(Boolean(localDraft?.eventHireIncluded && localDraft?.rentalMode !== "LONG_STAY"));
  const totalSteps = order.length;
  const localPosition = Math.max(0, order.indexOf(localStep));

  return (
    <div className="add-property-view">
      <section className="ap-resume">
        <header>
          <div>
            <h1>Continue your listing</h1>
            <p>Pick up where you left off, or start a new one.</p>
          </div>
          <button type="button" onClick={onDismiss} className="ap-btn">Skip</button>
        </header>

        <ul>
          {localDraft ? (
            <li>
              <span className="ap-resume-ico"><Laptop aria-hidden /></span>
              <div className="ap-resume-copy">
                <strong>{localDraft.title?.trim() || "Untitled property"}</strong>
                <span>On this device{localDraft.timestamp ? `, saved ${formatTime(localDraft.timestamp)}` : ""}</span>
              </div>
              <div className="ap-resume-steps">
                <span className="ap-resume-dots" aria-hidden>{order.map((step, i) => <i key={step} data-on={i <= localPosition || undefined} />)}</span>
                <span>Step {localPosition + 1} of {totalSteps}, {localStepTitle}</span>
              </div>
              <button type="button" onClick={onContinueLocal} className="ap-btn is-primary">Continue<ArrowRight className="h-4 w-4" aria-hidden /></button>
            </li>
          ) : null}
          {serverDrafts.map((d) => (
            <li key={d.id}>
              <span className="ap-resume-ico"><Cloud aria-hidden /></span>
              <div className="ap-resume-copy">
                <strong>{d.title?.trim() || "Untitled property"}</strong>
                <span>Saved draft{d.updatedAt ? `, ${formatTime(d.updatedAt)}` : ""}</span>
              </div>
              <button type="button" onClick={() => onContinueServer(d.id)} className="ap-btn">Continue<ArrowRight className="h-4 w-4" aria-hidden /></button>
            </li>
          ))}
        </ul>

        <footer>
          <button type="button" onClick={onStartNew} className="ap-btn"><Plus className="h-4 w-4" aria-hidden />New listing</button>
          <span>Drafts stay on this device for 7 days.</span>
        </footer>
      </section>
    </div>
  );
}
