import { useId } from "react";
import { useOptionalToast } from "../../components/Toast";
import { Link } from "../../lib/router";
import { useConversations } from "../conversations/useConversations";
import { useAssistants, useSwitchAssistant } from "./useAssistants";

/**
 * The quick switch on the main screen (S22): which assistant new conversations and the voice use. A conversation
 * keeps the assistant it was started with, which is named here when it differs.
 */
export function AssistantSwitcher({ conversationId = null }: { conversationId?: string | null }) {
  const list = useAssistants();
  const conversations = useConversations("");
  const switchTo = useSwitchAssistant();
  const toast = useOptionalToast();
  const id = useId();
  if (!list.data) return null;
  const { assistants, activeId } = list.data;
  const recordedId = conversationId ? conversations.data?.find((c) => c.id === conversationId)?.assistantId : null;
  const recorded = recordedId && recordedId !== activeId ? assistants.find((a) => a.id === recordedId) : undefined;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 px-4 pt-3 text-sm sm:px-6">
      <label htmlFor={id} className="text-muted">
        Assistant
      </label>
      <select
        id={id}
        className="input w-auto py-1"
        value={activeId}
        onChange={(e) =>
          switchTo(e.target.value, { onError: () => toast?.show("Couldn't switch. Try again.", "error") })
        }
      >
        {assistants.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <Link to="/settings/assistants" className="text-muted">
        Manage
      </Link>
      {recorded && <span className="text-muted">This conversation uses {recorded.name}.</span>}
    </div>
  );
}
