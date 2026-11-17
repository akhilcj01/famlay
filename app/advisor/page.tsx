import Link from "next/link";
import { redirect } from "next/navigation";
import { AskBox } from "@/components/advisor/AskBox";
import { AdvisorRecord } from "@/components/advisor/Record";
import { BooksGate } from "@/components/lines/BooksGate";
import { GAMBLING_HELP } from "@/lib/age";
import { booksAccessOf, getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Advisor" };

/**
 * The advisor on its own: ask about any game, a parlay, or what is worth a look, typed or spoken.
 * It answers from the score, injuries, records and posted prices, and never places a bet.
 */
export default async function Advisor() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/advisor");
  const access = await booksAccessOf(user.id);
  if (access !== "yes") return <BooksGate title="Advisor" access={access} />;
  return (
    <div>
      <h1 className="title-lg">Advisor</h1>
      <p className="mt-1 max-w-[60ch] text-[13px] leading-[1.45] text-ink-2">
        Ask about a game, a parlay, or what is worth a look. It works from the score, injuries, records and the prices on the{" "}
        <Link href="/lines" className="text-ink underline underline-offset-2">
          Lines
        </Link>{" "}
        tab.
      </p>
      <section className="mt-5" aria-label="Ask the advisor">
        <AskBox examples={["Ask about any game, or for a parlay", "What should I bet tonight?", "Give me a safe 3 leg parlay", "Thursday night football, what's the move?", "Do the Lakers win their next game?"]} />
      </section>
      <p className="mt-4 text-[13px] text-ink-3">{GAMBLING_HELP}</p>
      <AdvisorRecord />
    </div>
  );
}
