import { describe, expect, it } from "vitest";
import { wav } from "../../test-utils/wav";
import { joinWav } from "./wav";

const dataOf = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(String.fromCharCode(...bytes.subarray(36, 40))).toBe("data");
  expect(view.getUint32(4, true)).toBe(bytes.length - 8);
  expect(view.getUint32(40, true)).toBe(bytes.length - 44);
  return [...bytes.subarray(44)];
};

describe("joinWav (S43)", () => {
  it("joins the samples of several WAVs under one header with the right sizes", () => {
    const out = joinWav([wav([1, 2]), wav([3, 4, 5, 6])]);
    expect(dataOf(out)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new DataView(out.buffer).getUint32(24, true)).toBe(24000);
  });

  it("skips chunks before the samples and reads streamed WAVs whose sizes are unknown", () => {
    expect(dataOf(joinWav([wav([1, 2], { extra: true }), wav([3, 4], { streamed: true })]))).toEqual([1, 2, 3, 4]);
  });

  it("hands back a single WAV unchanged", () => {
    const one = wav([9, 8]);
    expect(joinWav([one])).toBe(one);
  });

  it("refuses audio that isn't a WAV", () => {
    expect(() => joinWav([wav([1]), new Uint8Array([0xff, 0xfb, 1, 2])])).toThrow(/WAV/);
    expect(() => joinWav([wav([1]), wav([2]).subarray(0, 30)])).toThrow(/WAV/);
    // Samples before any format: nothing to say how to play them.
    const noFormat = wav([3]);
    noFormat.set(
      [..."xfmt"].map((c) => c.charCodeAt(0)),
      12,
    );
    expect(() => joinWav([wav([1]), noFormat])).toThrow(/WAV/);
  });
});
