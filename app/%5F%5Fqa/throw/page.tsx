import { notFound } from "next/navigation";

/**
 * GET /__qa/throw: throws a server error so QA can see the 500 page (app/error.tsx). The folder is
 * `%5F%5Fqa` because `_`-prefixed folders are private in the App Router. Dev/test only: a production
 * build always answers 404.
 */
export const dynamic = "force-dynamic";
export const metadata = { title: "QA throw", robots: { index: false, follow: false } };

export default function QaThrow() {
  if (process.env.NODE_ENV === "production") notFound();
  throw new Error("QA: deliberate server error from /__qa/throw");
}
