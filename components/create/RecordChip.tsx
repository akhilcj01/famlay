import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import { laplace, type RecordChipProps } from "./types";

/** "AJ won 8 of last 10" and the (W+1)/(N+2) starting chance it implies. */
export function RecordChip({ record }: RecordChipProps) {
  return (
    <span className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface-2 pl-3 pr-1 text-[13px] text-ink">
      <ClockCounterClockwiseIcon size={15} className="text-ink-3" aria-hidden />
      <span className="num">
        {record.name} won {record.wins} of last {record.games}
        {record.opponent ? <span className="text-ink-3"> vs {record.opponent}</span> : null}
      </span>
      <span className="num inline-flex h-7 items-center rounded-full bg-surface-3 px-2.5 text-[12px] text-ink-2" title="Starting chance from the record, (W+1)/(N+2)">
        starts {Math.round(laplace(record) * 100)}%
      </span>
    </span>
  );
}
