"use client";

import { useCallback, useEffect, useState } from "react";
import { CreditCard, Landmark, Loader2, LockKeyhole, Smartphone } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import css from "./RefundTo.module.css";

type To = { method: string; number: string | null; reference: string | null };

/** The one place a refund may go: where the money came from. It cannot be changed here. */
export default function RefundTo({ url }: { url: string }) {
  const [to, setTo] = useState<To>(), [problem, setProblem] = useState("");
  const { keep } = useFinanceRetry();
  const load = useCallback(async () => {
    setProblem("");
    try { setTo((await apiClient.get<To>(url)).data); } catch (cause) {
      if (keep(cause, () => void load())) setProblem("Enter your finance code to see where the money goes.");
      else setProblem((cause as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "We could not load where the money goes.");
    }
  }, [url, keep]);
  useEffect(() => { void load(); }, [load]);
  const Icon = problem ? LockKeyhole : !to ? Loader2 : /card/i.test(to.method) ? CreditCard : /bank/i.test(to.method) ? Landmark : Smartphone;
  return (
    <div className={css.to} data-need={problem ? "" : undefined} role={problem ? "alert" : "status"}>
      <Icon className={!problem && !to ? css.spin : undefined} aria-hidden />
      {problem ? <span>{problem} <button type="button" onClick={() => void load()}>Try again</button></span>
        : !to ? <span>Looking for the payment</span>
          : <span><small>Send it only to</small><b>{to.number ?? to.method}</b>{to.number ? <small>{to.method}</small> : null}{to.reference ? <small>Their payment: {to.reference}</small> : null}</span>}
    </div>
  );
}
