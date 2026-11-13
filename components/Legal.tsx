import type { ReactNode } from "react";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <article className="pb-6">
      <h1 className="text-3xl font-medium tracking-tight">{title}</h1>
      <p className="mt-1 text-xs text-mute">Last updated {updated}</p>
      <div className="mt-3 rounded-xl border border-gold/40 bg-gold/10 p-3 text-xs font-medium leading-relaxed text-gold">
        Draft for launch. Have a lawyer review before going public.
      </div>
      <div className="mt-5 space-y-5 text-[14px] leading-relaxed text-ink/85 [&_h2]:mb-1.5 [&_h2]:text-base [&_h2]:font-medium [&_h2]:text-ink [&_li]:ml-4 [&_li]:list-disc [&_ul]:space-y-1">
        {children}
      </div>
    </article>
  );
}
