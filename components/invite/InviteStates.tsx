import { ArrowRightIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Monogram } from "@/components/market/Monogram";

/**
 * Invite states with no market tile (DIRECTION §4.12 A, states 5 and 7). Server components.
 * `data-invite-landing` hides the bottom nav and the header's Join (pre-auth page).
 */

/** State 7: bad, rotated or missing token, or an unknown slug. Same output for all, so nothing leaks. */
export function InviteClosed({ signedIn }: { signedIn: boolean }) {
  return (
    <div data-invite-landing={signedIn ? undefined : ""} className="pt-6 lg:-mx-14 lg:w-[560px]" aria-live="polite">
      <h1 className="title-lg">This link is closed.</h1>
      <p className="mt-2 text-[15px] leading-[1.5] text-ink-2">Ask whoever sent it for a fresh link, or start your own.</p>
      <Link
        href={signedIn ? "/" : "/welcome?mode=signup&next=%2F"}
        className="press mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-6 text-[15px] font-medium text-bg"
      >
        Start a line
        <ArrowRightIcon size={18} aria-hidden />
      </Link>
      <p className="mt-6 text-[12px] text-ink-3">For fun and IOU tracking only. No real-money gambling.</p>
    </div>
  );
}

/** State 5: the bet locked (settled / voided) before this visitor got in. Never places a pick. */
export function InviteLocked({
  title,
  takers,
  makeHref,
  resultHref,
  signedIn,
}: {
  title: string;
  /** share-safe: username + side only, no amounts */
  takers: { id: string; username: string; side: string }[];
  makeHref: string;
  resultHref: string | null;
  signedIn: boolean;
}) {
  const shown = takers.slice(0, 4);
  const more = takers.length - shown.length;
  return (
    <div data-invite-landing={signedIn ? undefined : ""} className="pt-2 lg:-mx-14 lg:w-[560px]">
      <div className="pt-4">
        <p className="line-clamp-2 text-[13px] leading-5 text-ink-3">{title}</p>
        <div aria-live="polite">
          <h1 className="mt-2 title-lg">This bet locked before you joined.</h1>
          {takers.length ? (
            <ul className="mt-5 divide-y divide-line border-t border-line">
              {shown.map((t) => (
                <li key={t.id} className="flex items-center gap-2.5 py-3 text-[15px] text-ink-2">
                  <Monogram id={t.id} name={t.username} size={24} />
                  <span>
                    {t.username} took {t.side}.
                  </span>
                </li>
              ))}
              {more > 0 && <li className="py-3 text-[13px] text-ink-3">{more === 1 ? "1 more is in." : `${more} more are in.`}</li>}
            </ul>
          ) : (
            <p className="mt-2 text-[15px] text-ink-2">Nobody picked a side.</p>
          )}
        </div>
      </div>
      <Link href={makeHref} className="press mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-6 text-[15px] font-medium text-bg">
        Make your own line
        <ArrowRightIcon size={18} aria-hidden />
      </Link>
      {resultHref && (
        <Link href={resultHref} className="ml-4 inline-flex h-11 items-center text-[13px] text-ink-2 underline-offset-4 hover:text-ink hover:underline">
          See the result
        </Link>
      )}
      <p className="mt-6 text-[12px] text-ink-3">For fun and IOU tracking only. No real-money gambling.</p>
    </div>
  );
}
