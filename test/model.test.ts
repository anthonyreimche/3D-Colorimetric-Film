// The X/Z lock: the balance read from the two strengths, and one shared
// strength split by the balance, the favoured axis keeping all of it.

import { describe, expect, it } from "vitest";
import { DEFAULTS, type Params } from "../src/params";
import { CHROMA_RESET, balanceEdit, balanceFromXZ, strengthEdit, strengthOf } from "../src/panel/model";

const p = (over: Partial<Params>): Params => ({ ...DEFAULTS, ...over });

describe("balance", () => {
  it.each([
    [4, 4, 0],
    [4, 2, 0.5],
    [2, 4, -0.5],
    [4, 0, 1],
    [0, 4, -1],
    [0, 0, 0],
  ])("X %d, Z %d reads %d", (x, z, b) => expect(balanceFromXZ(x, z)).toBeCloseTo(b, 12));

  it("round-trips through the split for every balance, both directions alike", () => {
    for (const b of [-1, -0.5, -0.2, 0, 0.3, 1]) {
      const { chroma_x_contrast: x = 0, chroma_z_contrast: z = 0 } = strengthEdit(p({}), 3, b);
      expect(balanceFromXZ(x, z)).toBeCloseTo(b, 12);
      expect(Math.max(x, z)).toBeCloseTo(3, 12);
    }
  });
});

describe("locked edits", () => {
  it("give the shared strength to the favoured axis and reduce the other in proportion", () => {
    expect(strengthEdit(p({}), 6, 0.5)).toEqual({ chroma_x_contrast: 6, chroma_z_contrast: 3, chroma_z_pivot: 50 });
    expect(strengthEdit(p({}), 6, -0.5)).toEqual({ chroma_x_contrast: 3, chroma_z_contrast: 6, chroma_z_pivot: 50 });
  });

  it("keep a one-axis balance on that axis alone", () => {
    expect(strengthEdit(p({}), 7, -1)).toEqual({ chroma_x_contrast: 0, chroma_z_contrast: 7, chroma_z_pivot: 50 });
    expect(strengthEdit(p({}), 7, 1)).toEqual({ chroma_x_contrast: 7, chroma_z_contrast: 0, chroma_z_pivot: 50 });
  });

  it("put the Z pivot on the X pivot", () => {
    expect(strengthEdit(p({ chroma_x_pivot: 40, chroma_z_pivot: 60 }), 2, 0).chroma_z_pivot).toBe(40);
  });

  it("read the shared strength as the larger axis", () => {
    expect(strengthOf(p({ chroma_x_contrast: 3, chroma_z_contrast: 6 }))).toBe(6);
    expect(strengthOf(p({ chroma_x_contrast: 7, chroma_z_contrast: 0 }))).toBe(7);
  });

  it("splits the larger strength by the balance", () => {
    expect(balanceEdit(p({ chroma_x_contrast: 4, chroma_z_contrast: 2, chroma_x_pivot: 60 }), -0.25)).toEqual({
      chroma_x_contrast: 3,
      chroma_z_contrast: 4,
      chroma_z_pivot: 60,
    });
  });

  it("resets both axes to the defaults", () => {
    expect(CHROMA_RESET).toEqual({ chroma_x_contrast: 0, chroma_z_contrast: 0, chroma_x_pivot: 50, chroma_z_pivot: 50 });
  });
});
