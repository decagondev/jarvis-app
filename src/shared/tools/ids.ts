// The built-in tools as plain data (S23), for validators and settings that mustn't import the tools themselves.
export const TOOL_IDS = ["get_current_time", "calculate", "convert_units", "set_timer"] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export const TOOL_LABELS: Record<ToolId, { label: string; description: string }> = {
  get_current_time: { label: "Date and time", description: "Tells the date and time where you are." },
  calculate: { label: "Calculator", description: "Works out arithmetic exactly instead of guessing." },
  convert_units: { label: "Unit conversion", description: "Length, weight, volume, temperature and speed." },
  set_timer: { label: "Timers", description: "Sets a timer on this device that chimes when it's done." },
};
