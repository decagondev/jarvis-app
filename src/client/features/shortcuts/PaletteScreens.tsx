import { useMemo } from "react";
import { CommandPalette } from "./CommandPalette";
import { buildCommands, type Command } from "./commands";

export { ShortcutsDialog } from "./ShortcutsDialog";

/** The command palette with its commands, loaded the first time it opens (S46 moved it out of the shell). */
export function Palette(props: {
  open: boolean;
  initialQuery?: string;
  assistants: { id: string; name: string }[];
  activeId?: string;
  onRun: (command: Command) => void;
  onClose: () => void;
}) {
  const { assistants, activeId } = props;
  const commands = useMemo(() => buildCommands({ assistants, activeId }), [assistants, activeId]);
  return (
    <CommandPalette
      open={props.open}
      initialQuery={props.initialQuery}
      commands={commands}
      onRun={props.onRun}
      onClose={props.onClose}
    />
  );
}
