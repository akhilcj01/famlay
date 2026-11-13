"use client";

import { useState } from "react";
import { CategoryPills } from "@/components/create/CategoryPills";
import { CreateCard } from "@/components/create/CreateCard";
import { CREATE_CATEGORIES } from "@/components/create/icons";
import { CREATE_MOCKS, type CreateMock, type CreateMockKey } from "@/components/create/mock";
import type { CreateCategoryId } from "@/components/create/types";

/** One mock, locally interactive (slider, line toggles, stake) so the motion and states can be felt. */
function Live({ mock }: { mock: CreateMock }) {
  const [draft, setDraft] = useState(mock.draft);
  return (
    <CreateCard
      draft={draft}
      status={mock.status}
      transcript={mock.transcript}
      mic={mock.mic}
      onEditSlot={() => {}}
      onChanceChange={(p) =>
        setDraft((d) => (d.chance && d.sides ? { ...d, chance: { source: "user", bySide: [{ side: d.sides[0].id, pct: p }, { side: d.sides[1].id, pct: 100 - p }] } } : d))
      }
      onToggleLine={(id) => setDraft((d) => ({ ...d, lines: d.lines?.map((l) => (l.id === id ? { ...l, selected: !l.selected } : l)) }))}
      onAddLine={() => {}}
      onStakeChange={(stake) => setDraft((d) => ({ ...d, stake }))}
      onFollowUpAnswer={() => setDraft((d) => ({ ...d, followUp: null }))}
      onSubmit={() => {}}
    />
  );
}

export function CreatePreview({ keys }: { keys: CreateMockKey[] }) {
  const [cat, setCat] = useState<CreateCategoryId | null>("pickup_basketball");
  return (
    <div className="pb-28">
      <h1 className="title-lg">Create card</h1>
      <p className="mt-1 text-[13px] text-ink-3">Design preview, mock data. Add ?state={Object.keys(CREATE_MOCKS).join("|")} for one state.</p>
      {keys.length > 1 && (
        <div className="mt-6">
          <p className="mb-2 text-[12px] text-ink-3">Category pills</p>
          <CategoryPills categories={CREATE_CATEGORIES} selected={cat} onSelect={setCat} />
        </div>
      )}
      <div className="mt-6 space-y-10">
        {keys.map((k) => (
          <section key={k} aria-label={CREATE_MOCKS[k].label}>
            <p className="mb-2 text-[12px] text-ink-3">{CREATE_MOCKS[k].label}</p>
            <Live mock={CREATE_MOCKS[k]} />
          </section>
        ))}
      </div>
    </div>
  );
}
