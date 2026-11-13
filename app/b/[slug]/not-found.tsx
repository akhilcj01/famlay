import Link from "next/link";

export default function BetNotFound() {
  return (
    <div className="pt-16">
      <h1 className="title-lg">This line doesn&apos;t exist or was voided.</h1>
      <p className="mt-2 text-body text-ink-2">Check the link, or post a line of your own.</p>
      <div className="mt-6 flex gap-2">
        <Link href="/new" className="press flex h-[52px] items-center rounded-[10px] bg-ink px-6 text-body font-semibold text-bg">
          Post a line
        </Link>
        <Link href="/" className="press flex h-[52px] items-center rounded-[10px] border border-line-strong px-6 text-body font-semibold">
          Home
        </Link>
      </div>
    </div>
  );
}
