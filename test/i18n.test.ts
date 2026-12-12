// @vitest-environment jsdom
// 3D Colorimetric Film in the interface's language (Safelight 3.2.11, #326). Its
// text is keyed by the English: the panel reads it through api.i18n, and what it
// registers (the panel's title, the display transform, Preferences ▸ 3D
// Colorimetric Film) Safelight translates under the same keys. Every locale file
// translates every key the extension shows.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { activate } from "../src/index";
import { FilmPanel } from "../src/panel/Panel";
import { SLIDER_LABELS } from "../src/settings";
import { TRANSFORM_ID } from "../src/transform";
import manifest from "../safelight.json";
import { fakeApi, frameOf, type Rig, type RigOptions } from "./support/fake-api";

const LOCALES = import.meta.glob<Record<string, string>>("../locales/*.json", { eager: true, import: "default" });
const codeOf = (path: string) => path.replace(/^.*\/|\.json$/g, "");
const locale = (code: string): Record<string, string> => {
  const table = Object.entries(LOCALES).find(([path]) => codeOf(path) === code)?.[1];
  if (!table) throw new Error(`no locales/${code}.json`);
  return table;
};
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

afterEach(cleanup);

const COLOUR = 0;
const LOOK = 1;
const MONOCHROME = 11;

function activated(o: RigOptions = {}): Rig {
  const rig = fakeApi({ displayTransform: TRANSFORM_ID, ...o });
  activate(rig.api);
  return rig;
}

const panel = () => render(React.createElement(FilmPanel));

/** Clicks Auto adjust on a frame it can't use, so its warning is asked for. */
async function autoWarning(frame: RigOptions["frame"]): Promise<Set<string>> {
  const rig = activated({ frame });
  panel();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Auto adjust" })));
  cleanup();
  return rig.asked;
}

/** Every key the extension shows: what it registers, and what its panel asks for in every state it has. */
async function shownKeys(): Promise<Set<string>> {
  const keys = new Set<string>([manifest.name]);
  const rig = activated({ processVersion: 1 });
  for (const p of rig.panels) keys.add(p.title);
  for (const c of rig.pipelines) {
    keys.add(c.name);
    if (c.description) keys.add(c.description);
  }
  for (const s of rig.registeredSettings) {
    if (s.title) keys.add(s.title);
    for (const f of s.fields) {
      keys.add(f.label);
      if (f.hint) keys.add(f.hint);
      if (f.type === "select") for (const o of f.options) keys.add(o.label);
    }
  }
  rig.api.settings.set("advancedOpen", true);
  for (const labels of ["short", "full"]) {
    rig.api.settings.set(SLIDER_LABELS, labels);
    for (const locked of [true, false]) {
      rig.api.settings.set("chromaLocked", locked);
      for (const look of [COLOUR, LOOK, MONOCHROME]) {
        rig.develop.getState().setDynParams({ [`${TRANSFORM_ID}.color_look`]: look });
        panel();
        cleanup();
      }
    }
  }
  rig.develop.getState().setParam("displayTransform", "rendering.aces");
  panel();
  cleanup();
  const black = frameOf(4, 4, () => [0, 0, 0]);
  const elsewhere = { ...frameOf(4, 4, () => [0.18, 0.18, 0.18]), point: "output" as const };
  for (const asked of [rig.asked, await autoWarning(black), await autoWarning(elsewhere)]) for (const k of asked) keys.add(k);
  return keys;
}

describe("3D Colorimetric Film in other languages", () => {
  it("declares the languages it ships, and needs the Safelight that reads them", () => {
    const files = Object.keys(LOCALES).map(codeOf).sort();
    expect([...manifest.languages.available].sort()).toEqual(files);
    expect(manifest.minAppVersion).toBe("3.2.11");
  });

  it("translates every key it shows, in every language, with the same placeholders", async () => {
    const keys = [...(await shownKeys())].sort();
    for (const code of manifest.languages.available) {
      const table = locale(code);
      expect(keys.filter((k) => !(k in table)), `${code} is missing`).toEqual([]);
      expect(Object.keys(table).filter((k) => !keys.includes(k)), `${code} has unused`).toEqual([]);
      for (const k of keys) expect(placeholders(table[k]), `${code} ${k}`).toEqual(placeholders(k));
    }
  });

  it("shows the panel in the language in use, and keeps Undo's step names in English", () => {
    const fr = locale("fr");
    const rig = activated({ language: "fr", messages: fr });
    panel();
    expect(screen.getByRole("heading", { name: fr.Tone })).toBeTruthy();
    expect(screen.getByRole("button", { name: fr["Auto adjust"] })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Auto adjust" })).toBeNull();
    const contrast = screen.getByRole("textbox", { name: `${fr.Contrast} value` });
    expect(contrast.parentElement?.title).toBe(fr["{tooltip} (In %.)"].replace("{tooltip}", fr[
      "S-curve contrast around the pivot. -100% is the least contrast, 0% neutral, +100% the most. Negative values soften, positive values sharpen."
    ]));
    fireEvent.change(contrast, { target: { value: "50" } });
    fireEvent.blur(contrast);
    expect(rig.commits).toEqual(["Contrast"]);
  });

  it("offers the switch in the language in use", () => {
    const de = locale("de");
    activated({ language: "de", messages: de, displayTransform: "rendering.aces" });
    panel();
    const name = de["Use {name}"].replace("{name}", de[manifest.name]);
    expect(screen.getByRole("button", { name })).toBeTruthy();
  });
});
