import { confirmBooksAgeAction } from "@/app/actions";
import { GAMBLING_HELP } from "@/lib/age";

/** Sportsbook prices and advice are for 21 and over: checked from the date of birth, or confirmed once without one. */
export function BooksGate({ title, access }: { title: string; access: "no" | "ask" | string }) {
  return (
    <div>
      <h1 className="title-lg">{title}</h1>
      {access === "no" ? (
        <p className="mt-6 max-w-[60ch] border-y border-line py-5 text-[15px] leading-[1.5] text-ink-2">Sportsbook prices, parlays and price advice are for people 21 and over. Friend bets work the same as always.</p>
      ) : (
        <form action={confirmBooksAgeAction} className="mt-6 border-y border-line py-5">
          <p className="max-w-[60ch] text-[15px] leading-[1.5] text-ink-2">This part shows what sportsbooks are posting, suggests parlays and says which prices are good. It is for people 21 and over, and it never places a bet for you.</p>
          <button className="press mt-4 h-11 rounded-full bg-ink px-5 text-[15px] font-medium text-bg">I am 21 or older</button>
          <p className="mt-3 text-[13px] text-ink-3">{GAMBLING_HELP}</p>
        </form>
      )}
    </div>
  );
}
