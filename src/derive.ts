// 3D Colorimetric Film, a Safelight extension. GPL-3.0-or-later. See LICENSE.
//
// The uniforms glsl.ts reads, from the context of src/context.ts. The core
// runs this on the main thread wherever a photo's bag goes to a renderer.

import { computeContext, displayTarget } from "./context";
import { MONOCHROME, type Params } from "./params";
import type { GlslType } from "./safelight";

// The develop program's uniforms share 1024 vec4 rows with every stage in it,
// so the per-target and per-look matrices are const tables in glsl.ts, picked
// by the indices here, and what the GLSL can work out from these (the tone
// scale's fixed exponent and toe, the curve's on flags, the chroma responses
// at neutral) it works out there.
export const UNIFORM_TYPES = {
  tdcfTone: "vec4",
  tdcfCurve: "vec4",
  tdcfHl: "vec4",
  tdcfGamut: "vec4",
  tdcfChroma: "vec4",
  tdcfLookMix: "vec4",
} as const satisfies Readonly<Record<string, GlslType>>;

export type Uniforms = Record<keyof typeof UNIFORM_TYPES, number[]>;

/** The display target (0-4) and the colour look (0-11) share one index:
 *  target + MODE_STRIDE × look. */
export const MODE_STRIDE = 8;

/** Packing: tdcfTone (exposure factor, contrast, pivot, mid-tones power),
 *  tdcfCurve (toe, shoulder, tone scale s2 and m2), tdcfHl (roll-off,
 *  threshold, Abney rotation, vibrance), tdcfGamut (knee, steepness, chromatic
 *  boost, display target and colour look as MODE_STRIDE packs them),
 *  tdcfChroma (X gain, X shift, Z gain, Z shift), tdcfLookMix (opacity,
 *  monochrome X and Z filter gains, detail recovery). */
export function deriveUniforms(p: Params): Uniforms {
  const ctx = computeContext(p);
  const look = p.color_look >= 0 && p.color_look <= MONOCHROME ? p.color_look : 0;
  return {
    tdcfTone: [ctx.exposureFactor, ctx.contrast, ctx.contrastPivot, ctx.gammaPower],
    tdcfCurve: [ctx.toePower, ctx.shoulderPower, ctx.ssts.s2, ctx.ssts.m2],
    tdcfHl: [ctx.hlDesat, ctx.hlDesatThreshold, ctx.hlRotation, ctx.vibrance],
    tdcfGamut: [ctx.gamutKnee, ctx.gamutSteepness, ctx.chromaticBoost, displayTarget(p) + MODE_STRIDE * look],
    tdcfChroma: [ctx.chromaX.gain, ctx.chromaX.shift, ctx.chromaZ.gain, ctx.chromaZ.shift],
    tdcfLookMix: [p.look_opacity, ctx.monoXGain, ctx.monoZGain, Math.max(p.hl_detail_recovery, 0)],
  };
}
