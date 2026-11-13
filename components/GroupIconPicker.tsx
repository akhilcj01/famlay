import { DEFAULT_GROUP_ICON, GROUP_ICONS, groupIconKey } from "@/lib/group-icons";
import { cn } from "@/lib/util";
import { GROUP_ICON_COMPONENTS } from "./GroupMark";

/**
 * Group mark picker (D8): the 16 curated Phosphor icons as a native radio group, so it works in a
 * plain server form with no JS. One horizontally scrolling row of 44px circles. Selected: ink fill
 * with a dark glyph in fill weight (CSS only, via :checked). Keyboard: arrows move within the group.
 */
export function GroupIconPicker({ name = "iconKey", initial = DEFAULT_GROUP_ICON, legend = "Icon", className }: { name?: string; initial?: string | null; legend?: string; className?: string }) {
  const selected = groupIconKey(initial);
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="text-[13px] text-ink-3">{legend}</legend>
      <div className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 py-1 lg:mx-0 lg:flex-wrap lg:px-0">
        {GROUP_ICONS.map(({ key, label }) => {
          const Glyph = GROUP_ICON_COMPONENTS[key];
          return (
            <label
              key={key}
              title={label}
              className="press relative grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full border border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-bg has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus"
            >
              <input type="radio" name={name} value={key} defaultChecked={key === selected} className="peer sr-only" aria-label={label} />
              <Glyph size={20} weight="regular" className="peer-checked:hidden" aria-hidden />
              <Glyph size={20} weight="fill" className="hidden peer-checked:block" aria-hidden />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
