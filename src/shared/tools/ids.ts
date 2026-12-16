// The built-in tools as plain data (S23), for validators and settings that mustn't import the tools themselves.
export const TOOL_IDS = [
  "get_current_time",
  "calculate",
  "convert_units",
  "set_timer",
  "remember",
  "recall",
  "forget",
  "get_weather",
  "fetch_page",
  "web_search",
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export const TOOL_LABELS: Record<ToolId, { label: string; description: string }> = {
  get_current_time: { label: "Date and time", description: "Tells the date and time where you are." },
  calculate: { label: "Calculator", description: "Works out arithmetic exactly instead of guessing." },
  convert_units: { label: "Unit conversion", description: "Length, weight, volume, temperature and speed." },
  set_timer: { label: "Timers", description: "Sets a timer on this device that chimes when it's done." },
  remember: {
    label: "Remember",
    description: "Saves a fact you ask it to remember. Every save shows in the conversation.",
  },
  recall: { label: "Recall", description: "Searches what it remembers about you." },
  forget: { label: "Forget", description: "Deletes a memory when you ask it to." },
  get_weather: {
    label: "Weather",
    description: "Current weather and today's forecast, for a place or (if you share it) where you are.",
  },
  fetch_page: { label: "Read a web page", description: "Reads a public web page's text. Pages can't give it orders." },
  web_search: { label: "Web search", description: "Searches the web, when the server has a search key set up." },
};
