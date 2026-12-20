import Link from "next/link";
import { ArrowRight, type LucideIcon } from "lucide-react";

export default function OwnerLongStayHeader({ title, description, Icon, link }: {
  title: string;
  description?: string;
  Icon: LucideIcon;
  link: { href: string; label: string };
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-solid border-[#d8e6e2] bg-white px-5 py-4 sm:px-6 sm:py-5">
      <div className="flex min-w-0 items-start gap-3">
        <Icon aria-hidden className="mt-0.5 size-6 shrink-0 text-[#02665e]" />
        <div className="min-w-0">
          <h1 className="m-0 text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">{title}</h1>
          {description && <p className="mb-0 mt-1 max-w-2xl text-sm leading-5 text-slate-600">{description}</p>}
        </div>
      </div>
      <Link href={link.href} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-solid border-[#c8ddd6] bg-[#f3faf7] px-3.5 text-sm font-semibold text-[#075b50] no-underline hover:border-[#8bb7ab] hover:bg-[#e8f5ef] hover:text-[#075b50] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e]">
        {link.label}<ArrowRight className="size-4" aria-hidden />
      </Link>
    </header>
  );
}
