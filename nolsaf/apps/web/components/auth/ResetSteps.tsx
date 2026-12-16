import { Check } from "lucide-react";

const STEPS = [
  { n: 1, label: "Account" },
  { n: 2, label: "Verify" },
  { n: 3, label: "New password" },
] as const;

/**
 * Password reset progress, shared by the forgot-password screen (steps 1 and
 * 2) and /account/reset-password (step 3). `current` 4 means all done.
 */
export default function ResetSteps({ current, className = "" }: { current: 1 | 2 | 3 | 4; className?: string }) {
  return (
    <ol className={`m-0 flex w-full max-w-[20rem] list-none items-start p-0 ${className}`} aria-label="Password reset steps">
      {STEPS.map((s, i) => {
        const done = s.n < current;
        const active = s.n === current;
        return (
          <li key={s.n} className="flex flex-1 items-start last:flex-none" aria-current={active ? "step" : undefined}>
            <div className="flex w-14 flex-none flex-col items-center gap-1.5">
              <span
                className={`grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold transition-colors ${
                  done
                    ? "bg-emerald-600 text-white"
                    : active
                      ? "bg-[#02665e] text-white shadow-[0_0_0_4px_rgba(2,102,94,0.12)]"
                      : "bg-slate-100 text-slate-400"
                }`}
              >
                {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /> : s.n}
              </span>
              <span className={`whitespace-nowrap text-[11px] font-semibold ${done ? "text-emerald-700" : active ? "text-[#02665e]" : "text-slate-400"}`}>
                {s.label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <span className={`-mx-3 mt-3 h-0.5 flex-1 rounded-full ${done ? "bg-emerald-500" : "bg-slate-200"}`} aria-hidden />
            )}
          </li>
        );
      })}
    </ol>
  );
}
