import { Dialog } from "../../components/Dialog";
import { shortcutList } from "./keys";

/** Every keyboard shortcut, from the same table the handlers use (S28). */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} title="Keyboard shortcuts" onClose={onClose}>
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Keyboard shortcuts</caption>
        <thead>
          <tr>
            <th scope="col" className="pb-2 text-left font-medium">
              Keys
            </th>
            <th scope="col" className="pb-2 text-left font-medium">
              Action
            </th>
          </tr>
        </thead>
        <tbody>
          {shortcutList().map((s) => (
            <tr key={s.label} className="border-t border-line">
              <td className="py-2 pr-4 whitespace-nowrap">
                {s.keys.map((k, i) => (
                  <span key={k}>
                    {i > 0 && " + "}
                    <kbd className="kbd">{k}</kbd>
                  </span>
                ))}
              </td>
              <td className="py-2">{s.label}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 mb-0 text-sm text-muted">
        Everything you can say, you can also type or click: voice is never the only way.
      </p>
    </Dialog>
  );
}
