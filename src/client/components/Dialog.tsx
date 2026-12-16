import { type ReactNode, useEffect, useId, useRef } from "react";

/**
 * Modal dialog on the native <dialog> element: the browser provides focus trapping, Escape to close,
 * the inert background and focus return, so there is no hand-rolled focus management to get wrong.
 */
export function Dialog(props: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (props.open && !el.open) el.showModal?.() ?? el.setAttribute("open", "");
    if (!props.open && el.open) el.close?.() ?? el.removeAttribute("open");
  }, [props.open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={props.onClose}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-0 text-ink shadow-jv backdrop:bg-overlay"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="m-0 text-lg font-semibold">
          {props.title}
        </h2>
        <div>{props.children}</div>
        <div className="flex justify-end gap-2">
          {props.footer}
          <button type="button" className="btn-ghost" onClick={props.onClose}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
