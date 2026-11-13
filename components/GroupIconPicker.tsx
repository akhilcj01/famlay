import { DEFAULT_GROUP_ICON, GROUP_ICONS, groupIconKey } from "@/lib/group-icons";
import { GROUP_ICON_COMPONENTS } from "./GroupMark";

/**
 * Group mark picker (D8): the 16 curated Phosphor icons as a native radio group, so it works in a
 * plain server form with no JS. 44px targets. Selected: 1.5px ink outline on surface-3 and the
 * glyph swaps to fill weight (CSS only, via peer-checked). Keyboard: arrows move within the group.
 */
export function GroupIconPicker({ name = "iconKey", initial = DEFAULT_GROUP_ICON, legend = "Icon" }: { name?: string; initial?: string | null; legend?: string }) {
  const selected = groupIconKey(initial);
  return (
    <fieldset>
      <legend className="text-label text-ink-2">{legend}</legend>
      <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-8">
        {GROUP_ICONS.map(({ key, label }) => {
          const Glyph = GROUP_ICON_COMPONENTS[key];
          return (
            <label
              key={key}
              title={label}
              className="press relative grid h-11 cursor-pointer place-items-center rounded-[10px] border border-line bg-surface-2 text-ink-2 hover:border-line-strong has-[:checked]:border-transparent has-[:checked]:bg-surface-3 has-[:checked]:text-ink has-[:checked]:shadow-[inset_0_0_0_1.5px_var(--color-ink)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus"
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
