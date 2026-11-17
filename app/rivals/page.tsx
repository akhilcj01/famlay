import { redirect } from "next/navigation";

/** Folded into the Friends tab; old links still land. */
export default async function Rivals({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  redirect(error && /^[a-z]{1,12}$/.test(error) ? `/friends?error=${error}` : "/friends");
}
