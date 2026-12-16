import { useState } from "react";
import { useToast } from "../../components/Toast";
import { pickSpeechToText } from "../../voice/ports";
import { useVoiceEngines } from "../../voice/VoiceEnginesContext";
import { useSaveSettings, useSettings } from "../settings/useSettings";

/** Voice settings: what this browser can do for voice input, and whether spoken messages send at once. */
export function VoiceSettings() {
  const choice = pickSpeechToText(useVoiceEngines());
  const settings = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const [pending, setPending] = useState<boolean | null>(null);
  const autoSend = pending ?? settings.data?.voiceAutoSend ?? true;

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="voice-input-heading" className="flex flex-col gap-3">
        <h2 id="voice-input-heading" className="m-0 text-base font-semibold">
          Voice input
        </h2>
        {choice.engine ? (
          <p className="m-0">
            Using {choice.engine.label}. Hold the microphone button next to the message box, or hold the Space bar when
            you're not typing, and let go when you've finished. Escape cancels.
          </p>
        ) : (
          <p className="m-0">
            <strong>Voice input isn't available here.</strong> {choice.reason}
          </p>
        )}
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={autoSend}
            onChange={(e) => {
              const next = e.target.checked;
              setPending(next);
              save.mutate(
                { voiceAutoSend: next },
                {
                  onError: () => toast.show("That setting could not be saved. Try again.", "error"),
                  onSettled: () => setPending(null),
                },
              );
            }}
          />
          <span>
            Send what I say as soon as I let go
            <span className="block text-sm text-muted">
              Turn this off to check and edit the transcript in the message box first.
            </span>
          </span>
        </label>
      </section>
      <section aria-labelledby="voice-output-heading" className="flex flex-col gap-1">
        <h2 id="voice-output-heading" className="m-0 text-base font-semibold">
          Spoken replies
        </h2>
        <p className="m-0 text-muted">Jarvis doesn't speak its replies yet. Voices arrive with the next updates.</p>
      </section>
    </div>
  );
}
