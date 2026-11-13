"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { DUR, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/util";
import { BetSection } from "./BetSection";
import { CATEGORY_ICONS, CREATE_CATEGORIES } from "./icons";
import { ChanceSlider } from "./ChanceSlider";
import { FollowUpPrompt } from "./FollowUpPrompt";
import { LinePills } from "./LinePills";
import { CreateMicButton } from "./MicButton";
import { ModifierPills } from "./ModifierPills";
import { RecordChip } from "./RecordChip";
import { SidesPills } from "./SidesPills";
import { StakePill } from "./StakePill";
import type { CreateCardProps, SlotStatus } from "./types";

/**
 * The unified create card: mic + transcript on top, then The bet / Who / Chances / Lines / Stake.
 * Purely presentational: `draft` and `status` come from the parent; each section settles in as its slot fills.
 */
export function CreateCard({
  draft,
  status,
  transcript,
  mic,
  onTranscriptChange,
  onEditSlot,
  sidesActions,
  onChanceChange,
  odds,
  onToggleLine,
  onAddLine,
  onFollowUpAnswer,
  onStakeChange,
  onSubmit,
  submitLabel = "Post the bet",
  busy,
}: CreateCardProps) {
  const reduce = useReducedMotion();
  const st = (k: keyof typeof status): SlotStatus => status[k] ?? "empty";
  const sides = draft.sides ?? [];
  const sideLabel = (id: string) => sides.find((s) => s.id === id)?.label ?? id;
  const cat = CREATE_CATEGORIES.find((c) => c.id === draft.category);
  const CatGlyph = cat ? CATEGORY_ICONS[cat.icon] : null;
  const edit = (k: "bet" | "who" | "chances" | "lines" | "stake") => (onEditSlot ? () => onEditSlot(k) : undefined);
  const ready = st("bet") === "filled" && st("who") === "filled";

  return (
    <div className="glass rounded-[14px] p-4">
      {/* Voice head */}
      <div className="flex items-center gap-4">
        {mic && <CreateMicButton {...mic} size={mic.size ?? 56} />}
        <div className="min-w-0 flex-1 self-start pt-1">
          {onTranscriptChange ? (
            <textarea
              value={transcript ?? ""}
              onChange={(e) => onTranscriptChange(e.target.value)}
              rows={2}
              aria-label="Your bet, in your words"
              placeholder="What's the line today?"
              className="block w-full resize-none bg-transparent text-[15px] leading-snug text-ink outline-none placeholder:text-ink-3"
            />
          ) : (
            <p className={cn("text-[15px] leading-snug", transcript ? "text-ink" : "text-ink-3")}>{transcript || "What's the line today?"}</p>
          )}
        </div>
      </div>

      <div className="mt-4 divide-y divide-line border-t border-line pt-4">
        <BetSection label="The bet" status={st("bet")} onEdit={edit("bet")}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[17px] font-medium leading-snug tracking-[-0.01em] text-ink">{draft.title}</p>
              {draft.game && <p className="mt-0.5 text-[13px] text-ink-2">{draft.game}</p>}
            </div>
            {cat && CatGlyph && (
              <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 text-[12px] text-ink-2">
                <CatGlyph size={13} aria-hidden />
                {cat.label}
              </span>
            )}
          </div>
        </BetSection>

        <BetSection label="Who" status={st("who")} onEdit={edit("who")}>
          <SidesPills sides={sides} {...sidesActions} />
          {(draft.record || (draft.modifiers?.length ?? 0) > 0) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {draft.record && <RecordChip record={draft.record} sideLabel={sideLabel} />}
              <ModifierPills modifiers={draft.modifiers ?? []} sideLabel={sideLabel} />
            </div>
          )}
        </BetSection>

        <BetSection label="Chances" status={st("chances")} onEdit={edit("chances")}>
          {draft.chance && sides.length >= 2 && <ChanceSlider sides={sides.map((s) => ({ id: s.id, label: s.label }))} chance={draft.chance} onChange={onChanceChange} odds={odds} />}
        </BetSection>

        <AnimatePresence initial={false}>
          {draft.followUp && (
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: DUR[3], ease: EASE_OUT }}
              className="py-4"
            >
              <FollowUpPrompt followUp={draft.followUp} onAnswer={onFollowUpAnswer} onMic={mic?.onPress} busy={busy} />
            </motion.div>
          )}
        </AnimatePresence>

        <BetSection label="Lines" status={st("lines")} onEdit={edit("lines")}>
          <LinePills lines={draft.lines ?? []} onToggle={onToggleLine} onAdd={onAddLine} />
        </BetSection>

        {st("stake") !== "empty" && (
          <BetSection label="Stake" status={st("stake")}>
            <StakePill stake={draft.stake} onChange={onStakeChange} />
          </BetSection>
        )}
      </div>

      {onSubmit && (
        <button
          type="button"
          onClick={onSubmit}
          disabled={!ready || busy}
          aria-busy={busy || undefined}
          className="press mt-5 h-12 w-full rounded-[10px] bg-ink text-[15px] font-medium text-bg disabled:opacity-30"
        >
          {submitLabel}
        </button>
      )}
    </div>
  );
}
