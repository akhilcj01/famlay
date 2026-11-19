import { ChartLineUpIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AskBox } from "@/components/advisor/AskBox";
import { BooksGate } from "@/components/lines/BooksGate";
import { GAMBLING_HELP } from "@/lib/age";
import { booksAccessOf, getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Fam" };

/**
 * The advisor on its own: ask about any game, a parlay, or what is worth a look, typed or spoken.
 * It answers from the score, injuries, records and posted prices, and never places a bet.
 */
export default async function Advisor() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/advisor");
  const access = await booksAccessOf(user.id);
  if (access !== "yes") return <BooksGate title="Fam" access={access} />;
  // A chat: the conversation scrolls, the message bar stays at the bottom of the screen (AskBox `pinned`),
  // and the page carries no footer, so nothing floats in the middle when the conversation is short.
  return (
    <div data-fam-chat className="pb-[calc(156px+env(safe-area-inset-bottom))] lg:pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="title-lg">Fam</h1>
        <Link href="/props/record" className="press -mr-2 flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] text-ink-2 hover:bg-surface-2 hover:text-ink">
          <ChartLineUpIcon size={16} aria-hidden />
          Track record
        </Link>
      </div>
      <p className="mt-1 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">
        Games, players, parlays and what is worth a look, from the score, injuries, records and the prices on{" "}
        <Link href="/lines" className="text-ink-2 underline underline-offset-2 hover:text-ink">
          Lines
        </Link>
        . {GAMBLING_HELP}
      </p>
      <section className="mt-6" aria-label="Ask Fam">
        <AskBox pinned examples={["Ask Fam anything", "What should I bet tonight?", "Give me a safe 3 leg parlay", "Thursday night football, what's the move?", "Does Dame get 20 plus points?"]} />
      </section>
    </div>
  );
}
