// The contribution as the core takes it: every param declared with its
// range, every uniform derived and finite at the ends of every range, and
// activate registering the transform and the panel.

import { describe, expect, it } from "vitest";
import { activate } from "../src/index";
import { DEFAULTS, MONOCHROME, PARAMS, type Params } from "../src/params";
import { MODE_STRIDE, UNIFORM_TYPES, deriveUniforms } from "../src/derive";
import { SSTS_G, SSTS_T1 } from "../src/context";
import { toMat3 } from "../src/colour/mat3";
import { HELPERS, glslFloat, glslMat3 } from "../src/glsl";
import { COLOR_LOOKS, GAMUT_FWD, GAMUT_INV, LUMA } from "../src/tables";
import { TRANSFORM_ID, colorimetricFilmTransform } from "../src/transform";
import { fakeApi } from "./support/fake-api";

const SIZES = { vec3: 3, vec4: 4, mat3: 9 } as const;

describe("the transform", () => {
  const t = colorimetricFilmTransform();

  it("declares every param with its range and skips the core's own tone", () => {
    expect(t.params?.map((u) => u.key)).toEqual(Object.keys(PARAMS));
    expect(t.skipBaseCurve).toBe(true);
    expect(t.skipToneShoulder).toBe(true);
    expect(t.derive?.uniforms.map((u) => u.key)).toEqual(Object.keys(UNIFORM_TYPES));
  });

  it("derives finite uniforms of the declared sizes at both ends of every param", () => {
    for (const [key, def] of Object.entries(PARAMS)) {
      for (const v of [def.min, def.max]) {
        const u = deriveUniforms({ ...DEFAULTS, [key]: v } as Params);
        for (const [name, type] of Object.entries(UNIFORM_TYPES)) {
          const value = u[name as keyof typeof u];
          expect(value, `${key}=${v} ${name}`).toHaveLength(SIZES[type]);
          expect(value.every(Number.isFinite), `${key}=${v} ${name}`).toBe(true);
        }
      }
    }
  });

  // The develop program's fragment uniforms share MAX_FRAGMENT_UNIFORM_VECTORS
  // (1024 rows on ANGLE) with every stage in it; past it the program fails to
  // link and the photo renders with the built-in transform. ANGLE gives each
  // uniform rows of its own, a float as much as a vec4.
  it("binds its derived uniforms in six vec4 rows, the per-target and per-look tables staying in the GLSL", () => {
    const rows = { float: 1, int: 1, vec2: 1, vec3: 1, vec4: 1, mat3: 3 } as const;
    const used = (t.derive?.uniforms ?? []).reduce((n, u) => n + rows[u.glslType as keyof typeof rows], 0);
    expect(used).toBeLessThanOrEqual(6);
    for (let look = 0; look < 10; look++) expect(HELPERS).toContain(glslMat3(toMat3(COLOR_LOOKS.slice(look * 9, look * 9 + 9))));
    for (let cs = 0; cs < 5; cs++) {
      expect(HELPERS).toContain(glslMat3(toMat3(GAMUT_FWD.slice(cs * 9, cs * 9 + 9))));
      expect(HELPERS).toContain(glslMat3(toMat3(GAMUT_INV.slice(cs * 9, cs * 9 + 9))));
      expect(HELPERS).toContain(`vec3(${LUMA[cs].map(glslFloat).join(", ")})`);
    }
  });

  it("reads in its GLSL only the uniforms it declares, each component within the type", () => {
    const sizes: Record<string, number> = { float: 1, vec2: 2, vec3: 3, vec4: 4 };
    const declared = new Map((t.derive?.uniforms ?? []).map((u) => [u.key, sizes[u.glslType] ?? 0]));
    const glsl = `${HELPERS}\n${t.glsl ?? ""}`;
    const reads = [...glsl.matchAll(/\b(tdcf[A-Z]\w*)\.([xyzw])\b/g)];
    expect(reads.length).toBeGreaterThan(0);
    for (const [, name, component] of reads) {
      expect(declared.has(name), name).toBe(true);
      expect("xyzw".indexOf(component), `${name}.${component}`).toBeLessThan(declared.get(name) ?? 0);
    }
  });

  it("carries the tone scale's fixed exponent and toe in the GLSL, not in a uniform", () => {
    expect(HELPERS).toContain(`const float TDCF_SSTS_G = ${glslFloat(SSTS_G)};`);
    expect(HELPERS).toContain(`const float TDCF_SSTS_T1 = ${glslFloat(SSTS_T1)};`);
    const u = deriveUniforms(DEFAULTS);
    expect(Object.values(u).flat()).not.toContain(SSTS_G);
  });

  it("packs the display target and the colour look, monochrome among them, into one index", () => {
    for (let cs = 0; cs < 5; cs++) {
      for (let look = 0; look <= MONOCHROME; look++) {
        const mode = deriveUniforms({ ...DEFAULTS, output_cs: cs, color_look: look }).tdcfGamut[3];
        expect(mode).toBe(cs + MODE_STRIDE * look);
        expect(mode % MODE_STRIDE).toBe(cs);
        expect(Math.floor(mode / MODE_STRIDE)).toBe(look);
      }
    }
    expect(HELPERS).toContain(`const int TDCF_MONOCHROME = ${MONOCHROME};`);
    expect(HELPERS).toContain(`const int TDCF_MODE_STRIDE = ${MODE_STRIDE};`);
  });

  it("reads a stored bag through the declared ranges", () => {
    const u = t.derive?.fn({ contrast: 99, color_look: 3.6, chroma_x_contrast: Number.NaN });
    expect(u).toEqual(deriveUniforms({ ...DEFAULTS, contrast: 4.25, color_look: 4 }));
  });

  it("activates with the transform and its panel", () => {
    const rig = fakeApi();
    activate(rig.api);
    expect(rig.pipelines.map((p) => p.id)).toEqual([TRANSFORM_ID]);
    expect(rig.panels.map((p) => p.id)).toEqual(["colorimetric-film.panel"]);
  });

  it("registers the slider label choice in Preferences, short by default", () => {
    const rig = fakeApi();
    activate(rig.api);
    const fields = rig.registeredSettings.flatMap((c) => c.fields);
    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({ key: "sliderLabels", type: "select", default: "short" });
  });

  it("titles its Preferences section with the extension's name, keeping hints out of the option labels", () => {
    const rig = fakeApi();
    activate(rig.api);
    expect(rig.registeredSettings.map((c) => c.title)).toEqual(["3D Colorimetric Film"]);
    const [labels] = rig.registeredSettings.flatMap((c) => c.fields);
    if (labels?.type !== "select") throw new Error("the slider labels are a menu");
    for (const o of labels.options) expect(o.label).not.toMatch(/wrap/);
    expect(labels.hint).toMatch(/wrap/);
  });
});

describe("the detail pre-pass", () => {
  const t = colorimetricFilmTransform();

  it("runs while the detail recovery isn't 0, binding the params its passes read", () => {
    expect(t.prepass?.dormantWhen).toEqual({ hl_detail_recovery: 0 });
    const keys = new Set((t.prepass?.passes ?? []).flatMap((p) => (p.uniforms ?? []).map((u) => u.key)));
    for (const key of keys) expect(Object.keys(PARAMS)).toContain(key);
    expect([...keys].sort()).toEqual(["hl_detail_recovery", "input_exposure", "output_cs"]);
  });

  it("draws four separable box passes", () => {
    expect(t.prepass?.passes).toHaveLength(4);
  });
});
