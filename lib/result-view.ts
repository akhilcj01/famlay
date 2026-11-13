/**
 * The viewer's own result on a bet ("You called it" / "Tough one" / "Push" on /b/[slug]).
 * Decided only from the viewer's own picks and their own nets: never from the vote, the proposal,
 * or anyone else's picks. You "called it" when the bet is settled, at least one of your picks won,
 * and either none of them lost or you came out ahead overall (a 1W–1L wash is not a call).
 */
export type MyPick = { id: string; result: string };

export function myBetResult(status: string, picks: MyPick[], netOf: (pickId: string) => number) {
  const count = (r: string) => picks.filter((p) => p.result === r).length;
  const wins = count("WIN");
  const losses = count("LOSS");
  const pushes = count("PUSH");
  const net = picks.reduce((s, p) => s + netOf(p.id), 0);
  const won = status === "SETTLED" && wins > 0 && (losses === 0 ? net >= -0.004 : net > 0.004);
  const record = [`${wins}W`, `${losses}L`, ...(pushes ? [`${pushes}P`] : [])].join(" · ");
  return { won, net, wins, losses, pushes, record };
}
