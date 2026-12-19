import React from "react";
import ToggleSwitch from "src/components/atoms/ToggleSwitch";
import { loadToolSettings, TOOL_GROUPS, ToolGroup } from "src/features/tools/toolSettings";

// "What they can do" (#272): the tools switched on in Settings › Tools,
// each of which this character may use or not. Off here keeps a tool from
// them only; on here can't turn on one that's off in Settings.
const ToolsSection: React.FC<{ name: string; value: ToolGroup[] | undefined; onChange: (off: ToolGroup[] | undefined) => void }> = ({ name, value, onChange }) => {
  const settings = loadToolSettings();
  const off = new Set(value || []);
  const set = (group: ToolGroup, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(group);
    else next.add(group);
    onChange(next.size > 0 ? TOOL_GROUPS.map((g) => g.id).filter((g) => next.has(g)) : undefined);
  };
  return (
    <section aria-label="What they can do" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-foreground">What {name || "they"} can do</h3>
      <p className="text-xs text-muted-foreground">
        {settings.on ? "Tools switched on in Settings › Tools. Switch one off for this character only." : "Tools are off in Settings › Tools, so none are used. These choices apply once they're on."}
      </p>
      {TOOL_GROUPS.map((g) => (
        <ToggleSwitch
          key={g.id}
          checked={!off.has(g.id)}
          onChange={(on) => set(g.id, on)}
          label={
            <span className="text-sm">
              {g.title}
              {!settings.groups[g.id] && <span className="text-xs text-subtle"> (off in Settings)</span>}
            </span>
          }
        />
      ))}
    </section>
  );
};

export default ToolsSection;
