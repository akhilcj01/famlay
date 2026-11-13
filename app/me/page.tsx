import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

export default async function Me() {
  const u = await getCurrentUser();
  redirect(u ? `/u/${encodeURIComponent(u.username)}` : "/welcome?next=/me");
}
