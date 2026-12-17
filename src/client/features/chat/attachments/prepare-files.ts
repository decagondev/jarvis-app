// Files picked, pasted or dropped into the composer (S44): checked, images downscaled in the browser, text read.
// Loaded on demand, the first time something is attached, so it adds nothing to the page until then.
import {
  type AttachmentInput,
  IMAGE_TYPES,
  type ImageType,
  isTextFileName,
  MAX_ATTACHMENTS,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_EDGE,
  MAX_IMAGE_PICK_BYTES,
  MAX_TEXT_BYTES,
} from "../../../../shared/attachments/attachments";

export { visionSupport } from "../../../../shared/attachments/vision";

export type PendingAttachment = { key: string; input: AttachmentInput; preview?: string };

type Deps = {
  downscale: (file: File) => Promise<{ mime: ImageType; data: string }>;
  preview: (file: File) => string;
};

let seq = 0;

const isImage = (f: File): f is File & { type: ImageType } => (IMAGE_TYPES as readonly string[]).includes(f.type);
const isText = (f: File) => isTextFileName(f.name) || f.type.startsWith("text/") || f.type === "application/json";

export async function prepareFiles(
  files: File[],
  already: number,
  deps: Deps = { downscale: downscaleImage, preview: (f) => URL.createObjectURL(f) },
): Promise<{ added: PendingAttachment[]; errors: string[] }> {
  const added: PendingAttachment[] = [];
  const errors: string[] = [];
  for (const f of files) {
    if (already + added.length >= MAX_ATTACHMENTS) {
      errors.push(`Attach at most ${MAX_ATTACHMENTS} files to one message.`);
      break;
    }
    const key = `a${++seq}`;
    if (isImage(f)) {
      if (f.size > MAX_IMAGE_PICK_BYTES) {
        errors.push(`${f.name} is larger than 5 MB.`);
        continue;
      }
      try {
        const { mime, data } = await deps.downscale(f);
        added.push({ key, input: { kind: "image", name: f.name, mime, data }, preview: deps.preview(f) });
      } catch {
        errors.push(`${f.name} couldn't be read as an image.`);
      }
    } else if (isText(f)) {
      if (f.size > MAX_TEXT_BYTES) {
        errors.push(`${f.name} is larger than 200 KB.`);
        continue;
      }
      const text = await f.text();
      if (text.includes("\u0000")) {
        errors.push(`${f.name} isn't a text file.`);
        continue;
      }
      added.push({ key, input: { kind: "text", name: f.name, text } });
    } else {
      errors.push(
        `${f.name} can't be attached. Attach a PNG, JPEG or WebP image, or a text file such as code, Markdown, CSV or JSON.`,
      );
    }
  }
  return { added, errors };
}

const toBase64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/**
 * An image no larger than {@link MAX_IMAGE_EDGE} on its long edge and {@link MAX_IMAGE_BYTES} in size. Small
 * enough images are sent as they are; others are redrawn as JPEG (on white, for transparent PNGs), lowering
 * the quality until they fit.
 */
export async function downscaleImage(file: File): Promise<{ mime: ImageType; data: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= MAX_IMAGE_BYTES) {
    bitmap.close();
    return { mime: file.type as ImageType, data: await toBase64(file) };
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (let quality = 0.85; quality >= 0.45; quality -= 0.1) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= MAX_IMAGE_BYTES) return { mime: "image/jpeg", data: await toBase64(blob) };
  }
  throw new Error("too large");
}
