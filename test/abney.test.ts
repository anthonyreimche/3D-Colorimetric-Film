// Abney rotation's reach, and its tooltip's account of it. The weight is
// upstream's, the tone scale's compression min(yTm / yScene, 1): the shoulder
// compresses the highlights, and the contrast toe pushes the deepest shadows
// below scene-linear too, so they rotate as well. Mid-tones, where the curve
// lifts the scene, don't.

import { describe, expect, it } from "vitest";
import type { Vec3 } from "../src/colour/mat3";
import { computeContext } from "../src/context";
import { ABNEY } from "../src/panel/controls";
import { DEFAULTS, type Params } from "../src/params";
import { pipelineEval } from "../src/twin";

const evalAt = (rgb: Vec3, over: Partial<Params>): Vec3 => pipelineEval(rgb, computeContext({ ...DEFAULTS, ...over }));

const moved = (rgb: Vec3): number => {
  const off = evalAt(rgb, { hl_hue_shift: 0 });
  const on = evalAt(rgb, { hl_hue_shift: 1 });
  const scale = Math.max(...off.map(Math.abs), 1e-12);
  return Math.max(...on.map((v, c) => Math.abs(v - off[c]))) / scale;
};

const tint = (level: number): Vec3 => [level * 1.4, level, level * 0.6];

describe("Abney rotation", () => {
  it("rotates the deepest shadows and the highlights, and leaves the mid-tones", () => {
    expect(moved(tint(0.004))).toBeGreaterThan(0.01);
    expect(moved(tint(4))).toBeGreaterThan(0.01);
    expect(moved(tint(0.18))).toBeLessThan(1e-12);
  });

  it("says in its tooltip that the deepest shadows rotate too", () => {
    expect(ABNEY.tooltip).not.toMatch(/shadows stay untouched/);
    expect(ABNEY.tooltip).toMatch(/shadows/);
    expect(ABNEY.tooltip).toMatch(/[Mm]id-tones stay untouched/);
  });

  // A rotation of R-Y and B-Y about the grey axis, so where a colour goes
  // depends on where it starts: no one colour is "the" direction.
  it("turns warm shadows toward magenta at positive values and toward olive at negative ones", () => {
    const warm = tint(0.004);
    const off = evalAt(warm, { hl_hue_shift: 0 });
    const plus = evalAt(warm, { hl_hue_shift: 1 }).map((v, c) => v - off[c]);
    const minus = evalAt(warm, { hl_hue_shift: -1 }).map((v, c) => v - off[c]);
    expect(plus[0]).toBeGreaterThan(0);
    expect(plus[1]).toBeLessThan(0);
    expect(plus[2]).toBeGreaterThan(0);
    expect(minus[0]).toBeLessThan(0);
    expect(minus[1]).toBeGreaterThan(0);
  });

  it("turns greens toward yellow at positive values and blues toward magenta at negative ones", () => {
    const green: Vec3 = [0.002, 0.004, 0.0015];
    const blue: Vec3 = [0.002, 0.003, 0.006];
    const greenOff = evalAt(green, { hl_hue_shift: 0 });
    const greenPlus = evalAt(green, { hl_hue_shift: 1 }).map((v, c) => v - greenOff[c]);
    expect(greenPlus[0]).toBeGreaterThan(0);
    expect(greenPlus[2]).toBeLessThan(0);
    const blueOff = evalAt(blue, { hl_hue_shift: 0 });
    const blueMinus = evalAt(blue, { hl_hue_shift: -1 }).map((v, c) => v - blueOff[c]);
    expect(blueMinus[0]).toBeGreaterThan(0);
    expect(blueMinus[1]).toBeLessThan(0);
  });

  it("gives in its tooltip the directions the rotation takes, not one colour for each sign", () => {
    expect(ABNEY.tooltip).not.toMatch(/toward cool|toward warm|salmon/);
    expect(ABNEY.tooltip).not.toMatch(/46°/);
    expect(ABNEY.tooltip).toMatch(/[Pp]ositive values turn warm tones toward magenta and greens toward yellow/);
    expect(ABNEY.tooltip).toMatch(/negative values turn warm tones toward olive and blues toward magenta/);
  });
});
