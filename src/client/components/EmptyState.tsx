import type { ReactNode } from "react";

export function EmptyState(props: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line px-6 py-10 text-center">
      <h3 className="m-0 text-base font-semibold">{props.title}</h3>
      {props.children && <div className="max-w-prose text-sm text-muted">{props.children}</div>}
      {props.action}
    </div>
  );
}
