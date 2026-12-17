/** The answer when images are sent to a model that can't see them (S44). */
export const cantSee = (model: string) => ({
  error: "invalid_input" as const,
  message: `${model || "This model"} can't see images. Choose a model with vision, or send the text without the image.`,
});
