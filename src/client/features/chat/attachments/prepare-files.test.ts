// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { MAX_IMAGE_PICK_BYTES, MAX_TEXT_BYTES } from "../../../../shared/attachments/attachments";
import { prepareFiles } from "./prepare-files";

const file = (name: string, type: string, body: string | Uint8Array = "x", size?: number) => {
  const f = new File([body as BlobPart], name, { type });
  if (size !== undefined) Object.defineProperty(f, "size", { value: size });
  return f;
};
const downscale = vi.fn(async (f: File) => ({ mime: "image/jpeg" as const, data: btoa(f.name) }));

describe("preparing picked files (S44)", () => {
  it("downscales images and reads text files, keeping their names", async () => {
    const { added, errors } = await prepareFiles(
      [file("shot.png", "image/png"), file("main.py", "", "print(1)"), file("data.csv", "text/csv", "a,b")],
      0,
      { downscale, preview: () => "blob:preview" },
    );
    expect(errors).toEqual([]);
    expect(added.map((a) => a.input)).toEqual([
      { kind: "image", name: "shot.png", mime: "image/jpeg", data: btoa("shot.png") },
      { kind: "text", name: "main.py", text: "print(1)" },
      { kind: "text", name: "data.csv", text: "a,b" },
    ]);
    expect(added[0].preview).toBe("blob:preview");
    expect(added[1].preview).toBeUndefined();
    expect(new Set(added.map((a) => a.key)).size).toBe(3);
  });

  it("says why a file can't be attached, and keeps the rest", async () => {
    const { added, errors } = await prepareFiles(
      [
        file("big.png", "image/png", "x", MAX_IMAGE_PICK_BYTES + 1),
        file("big.md", "text/markdown", "x", MAX_TEXT_BYTES + 1),
        file("movie.mp4", "video/mp4"),
        file("bin.txt", "text/plain", "a\u0000b"),
        file("ok.md", "text/markdown", "# Hi"),
      ],
      0,
      { downscale, preview: () => "" },
    );
    expect(added.map((a) => a.input.name)).toEqual(["ok.md"]);
    expect(errors).toEqual([
      "big.png is larger than 5 MB.",
      "big.md is larger than 200 KB.",
      "movie.mp4 can't be attached. Attach a PNG, JPEG or WebP image, or a text file such as code, Markdown, CSV or JSON.",
      "bin.txt isn't a text file.",
    ]);
  });

  it("stops at four attachments, counting those already in the box", async () => {
    const { added, errors } = await prepareFiles(
      [file("a.md", "text/markdown"), file("b.md", "text/markdown"), file("c.md", "text/markdown")],
      2,
      { downscale, preview: () => "" },
    );
    expect(added.map((a) => a.input.name)).toEqual(["a.md", "b.md"]);
    expect(errors).toEqual(["Attach at most 4 files to one message."]);
  });

  it("reports an image the browser can't read", async () => {
    const broken = vi.fn(async () => {
      throw new Error("decode");
    });
    const { added, errors } = await prepareFiles([file("x.webp", "image/webp")], 0, {
      downscale: broken,
      preview: () => "",
    });
    expect(added).toEqual([]);
    expect(errors).toEqual(["x.webp couldn't be read as an image."]);
  });
});
