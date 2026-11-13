import { redirect } from "next/navigation";
import { CREATE_MOCK_KEYS, type CreateMockKey } from "@/components/create/mock";
import { getCurrentUser } from "@/lib/auth";
import { CreatePreview } from "./CreatePreview";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create card preview", robots: { index: false } };

/** Design preview of the create card (DIRECTION §D9). Signed-in only, like /new; mock data, no fetches, no stakes. */
export default async function Preview({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const user = await getCurrentUser();
  const { state } = await searchParams;
  if (!user) redirect(`/welcome?next=${encodeURIComponent(`/new/preview${state ? `?state=${state}` : ""}`)}`);
  const only = CREATE_MOCK_KEYS.includes(state as CreateMockKey) ? (state as CreateMockKey) : null;
  return <CreatePreview keys={only ? [only] : CREATE_MOCK_KEYS} />;
}
