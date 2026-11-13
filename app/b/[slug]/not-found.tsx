import Link from "next/link";

export default function BetNotFound() {
  return (
    <div className="pt-16">
      <h1 className="title-lg">This line doesn&apos;t exist or was voided.</h1>
      <p className="mt-2 text-[15px] leading-[1.5] text-ink-2">Check the link, or post a line of your own.</p>
      <div className="mt-6 flex gap-2">
        <Link href="/new" className="press flex h-12 items-center rounded-full bg-ink px-6 text-[15px] font-medium text-bg">
          Post a line
        </Link>
        <Link href="/" className="press flex h-12 items-center rounded-full border border-line bg-surface-2 px-6 text-[15px] font-medium text-ink hover:bg-surface-3">
          Home
        </Link>
      </div>
    </div>
  );
}
