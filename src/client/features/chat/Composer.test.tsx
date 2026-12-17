// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test-utils/render";
import { Composer } from "./Composer";

vi.mock("./attachments/prepare-files", async (real) => {
  const mod = await real<typeof import("./attachments/prepare-files")>();
  return {
    ...mod,
    prepareFiles: (files: File[], already: number) =>
      mod.prepareFiles(files, already, {
        downscale: async (f) => ({ mime: "image/jpeg", data: btoa(f.name) }),
        preview: () => "blob:preview",
      }),
  };
});

afterEach(cleanup);

const pickImage = () => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("no file input");
  Object.defineProperty(input, "files", { value: [new File(["x"], "shot.png", { type: "image/png" })] });
  fireEvent.change(input);
};

describe("the composer with images (S44)", () => {
  it("says before sending that the model can't see images, and won't send until the image is removed", async () => {
    const onSend = vi.fn();
    renderWithProviders(
      <Composer
        streaming={false}
        onSend={onSend}
        onStop={() => {}}
        vision={{ kind: "groq", model: "llama-3.3-70b" }}
      />,
    );
    pickImage();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "llama-3.3-70b can't see images. Choose a model with vision, or remove the image.",
    );
    fireEvent.change(screen.getByLabelText("Message Jarvis"), { target: { value: "What's this?" } });
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(screen.getByLabelText("Message Jarvis"), { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove shot.png" }));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledWith("What's this?", "typed");
  });

  it("sends an image to a model that can see, with its preview, asking about it when nothing is typed", async () => {
    const onSend = vi.fn();
    renderWithProviders(
      <Composer streaming={false} onSend={onSend} onStop={() => {}} vision={{ kind: "openai", model: "gpt-4o" }} />,
    );
    pickImage();
    await screen.findByText("shot.png");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith("What's in this image?", "typed", [
        {
          key: expect.any(String),
          input: { kind: "image", name: "shot.png", mime: "image/jpeg", data: btoa("shot.png") },
          preview: "blob:preview",
        },
      ]),
    );
  });
});
