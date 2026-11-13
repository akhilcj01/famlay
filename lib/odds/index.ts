import { customOdds, h2hOdds, shootingOdds, videoGameOdds } from "./models";
import type { BetInput, OddsResult, Research } from "./types";

export * from "./american";
export * from "./distributions";
export * from "./h2h";
export * from "./models";
export * from "./teams";
export * from "./types";
export * from "./live";

/** Pure math entry point. Works with zero API keys; research (if any) refines the inputs. */
export function generateLines(input: BetInput, opts: { vig?: number; research?: Research | null } = {}): OddsResult {
  const vig = opts.vig ?? 0;
  switch (input.template) {
    case "VIDEO_GAME":
      return videoGameOdds(input, vig, opts.research);
    case "SHOOTING":
      return shootingOdds(input, vig, opts.research);
    case "H2H":
      return h2hOdds(input, vig);
    case "CUSTOM":
      return customOdds(input, vig, opts.research);
    case "ANY":
      throw new Error("Natural-language bets are priced by lib/nl, not generateLines");
  }
}

/** Human title for a bet from its inputs. */
export function defaultTitle(input: BetInput): string {
  switch (input.template) {
    case "VIDEO_GAME":
      return `${input.playerA} vs ${input.playerB} · ${input.game}`;
    case "SHOOTING":
      return `${input.playerA} vs ${input.playerB} · ${input.shotsEach} ${input.shotType} each`;
    case "H2H":
      return `${input.playerA} vs ${input.playerB} · ${input.activity}`;
    case "CUSTOM":
      return input.question || "Custom bet";
    case "ANY":
      return input.prompt.slice(0, 120) || "Custom bet";
  }
}
