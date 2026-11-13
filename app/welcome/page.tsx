import { joinAction, switchUserAction } from "@/app/actions";
import { EmojiPicker } from "@/components/EmojiPicker";
import { Avatar } from "@/components/ui";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Welcome({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next = "/", error } = await searchParams;
  const users = await prisma.user.findMany({ orderBy: { createdAt: "asc" }, take: 12 });
  return (
    <div className="pt-6">
      <div className="text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-yes text-3xl font-black text-black shadow-[0_0_60px_-10px_#00f08a]">
          {APP.name[0]}
        </div>
        <h1 className="mt-5 text-4xl font-black tracking-tight">{APP.name}</h1>
        <p className="mt-2 text-sm text-mute">{APP.description}</p>
      </div>

      <form action={joinAction} className="mt-8 space-y-4 rounded-2xl border border-line bg-panel p-4">
        <input type="hidden" name="next" value={next} />
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Username</span>
          <input
            name="username"
            required
            minLength={2}
            maxLength={20}
            autoComplete="off"
            placeholder="e.g. Rishi"
            className="mt-1.5 w-full rounded-xl border border-line bg-black/40 px-4 py-3 text-lg font-semibold outline-none focus:border-yes"
          />
        </label>
        {error === "name" && <p className="text-xs text-no">Username needs at least 2 characters.</p>}
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Pick your avatar</span>
          <EmojiPicker name="emoji" />
        </div>
        <button className="w-full rounded-xl bg-yes py-3.5 text-sm font-black uppercase tracking-wider text-black">Let's go</button>
        <p className="text-center text-[11px] text-mute">No password. Your identity lives in a cookie on this device.</p>
      </form>

      {users.length > 0 && (
        <div className="mt-6">
          <p className="mb-2 text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Or continue as</p>
          <div className="flex flex-wrap justify-center gap-2">
            {users.map((u) => (
              <form key={u.id} action={switchUserAction}>
                <input type="hidden" name="id" value={u.id} />
                <input type="hidden" name="next" value={next} />
                <button className="flex items-center gap-2 rounded-full border border-line bg-panel py-1 pl-1 pr-3 text-sm font-semibold hover:border-mute/50">
                  <Avatar emoji={u.emoji} size="sm" /> {u.username}
                </button>
              </form>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
