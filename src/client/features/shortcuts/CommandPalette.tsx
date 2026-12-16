import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Dialog } from "../../components/Dialog";
import { type Command, filterCommands } from "./commands";

/**
 * The command palette (S28): a dialog with a combobox over the command list. Arrow keys move, Enter runs,
 * Escape closes. Opening it with `initialQuery` (Alt+A uses "switch to") narrows it straight away.
 */
export function CommandPalette(props: {
  open: boolean;
  commands: Command[];
  initialQuery?: string;
  onRun: (command: Command) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionId = (i: number) => `${listId}-option-${i}`;
  const shown = useMemo(() => filterCommands(props.commands, query), [props.commands, query]);

  useEffect(() => {
    if (!props.open) return;
    setQuery(props.initialQuery ?? "");
    setActive(0);
    // After showModal() has moved focus into the dialog.
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [props.open, props.initialQuery]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    props.onClose();
    props.onRun(c);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (shown.length ? (i + 1) % shown.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (shown.length ? (i - 1 + shown.length) % shown.length : 0));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(Math.max(0, shown.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(shown[active]);
    }
  };

  return (
    <Dialog open={props.open} title="Commands" onClose={props.onClose}>
      <div className="flex flex-col gap-3">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Search commands"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={shown.length ? optionId(active) : undefined}
          className="input"
          placeholder="Type a command"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <div id={listId} role="listbox" aria-label="Commands" className="flex max-h-72 flex-col overflow-y-auto">
          {shown.map((c, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard users drive the list from the combobox
            <div
              key={c.id}
              id={optionId(i)}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              className="flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-3 py-2 aria-selected:bg-surface-2"
              onMouseMove={() => setActive(i)}
              onClick={() => run(c)}
            >
              <span>{c.label}</span>
              <span className="text-xs text-muted">{c.group}</span>
            </div>
          ))}
        </div>
        <p role="status" className="m-0 text-sm text-muted">
          {shown.length ? `${shown.length} command${shown.length === 1 ? "" : "s"}` : "No matching commands"}
        </p>
      </div>
    </Dialog>
  );
}
