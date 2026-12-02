// @vitest-environment jsdom
// The panel: the switch when the photo uses another transform, sliders in
// upstream's display units writing live and committing on release, the X/Z
// lock, what the monochrome look hides and relabels, auto adjust and reset.

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { computeContext } from "../src/context";
import { DEFAULTS, DISPLAY_TARGETS, PARAMS } from "../src/params";
import { AUTO_NO_FRAME, AUTO_UNSUPPORTED, FilmPanel, INACTIVE_HINT, OLDER_PROCESSING, resetActive } from "../src/panel/Panel";
import { ABNEY, CHROMATIC_BOOST, GAMUT, GREEN_FILTER, HIGHLIGHTS, LOOK_OPACITY, TONE, TOOLTIPS, VIBRANCE, chromaSliders } from "../src/panel/controls";
import { SLIDER_LABELS } from "../src/settings";
import { qualify, readParams, unqualify } from "../src/param-table";
import { initRuntime } from "../src/runtime";
import { TRANSFORM_ID, colorimetricFilmTransform } from "../src/transform";
import { fakeApi, frameOf, type Rig, type RigOptions } from "./support/fake-api";

let rig: Rig;

function mount(o: RigOptions = {}) {
  rig = fakeApi({ displayTransform: TRANSFORM_ID, ...o });
  rig.api.registerPipeline(colorimetricFilmTransform());
  initRuntime(rig.api);
  return render(React.createElement(FilmPanel));
}

const params = () => readParams(PARAMS, unqualify(TRANSFORM_ID, rig.develop.getState().paramBag));
// A slider by its full name: the group a short label sits in names it, else its own value field.
const findField = (label: string): HTMLInputElement | null => {
  const group = screen.queryByRole("group", { name: label });
  const box = group ? within(group).queryByRole("textbox") : screen.queryByRole("textbox", { name: `${label} value` });
  return box as HTMLInputElement | null;
};
const field = (label: string): HTMLInputElement => {
  const box = findField(label);
  if (!box) throw new Error(`no slider ${label}`);
  return box;
};
const type = (label: string, text: string) => {
  fireEvent.change(field(label), { target: { value: text } });
  fireEvent.blur(field(label));
};
const queryField = (label: string) => findField(label);
const qualifiedKeys = (...keys: string[]) => keys.map((k) => `${TRANSFORM_ID}.${k}`).sort();
const sliderLabels = () => Array.from(document.querySelectorAll("input[type=range]")).map((r) => r.getAttribute("aria-label") ?? "");
const openAdvanced = () => fireEvent.click(screen.getByRole("button", { name: "Advanced" }));

afterEach(cleanup);

describe("a photo on another transform", () => {
  it("offers the switch, one undo step", () => {
    mount({ displayTransform: "rendering.aces" });
    expect(screen.getByTitle(INACTIVE_HINT)).toBe(screen.getByRole("button", { name: "Use 3D Colorimetric Film" }));
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use 3D Colorimetric Film" }));
    expect(rig.develop.getState().params.displayTransform).toBe(TRANSFORM_ID);
    expect(rig.commits).toEqual(["Display transform"]);
  });
});

describe("sliders", () => {
  it("show upstream's display units at the defaults", () => {
    mount();
    expect(field("Contrast").value).toBe("0");
    expect(field("Contrast pivot").value).toBe("0");
    expect(field("Toe power").value).toBe("0");
    expect(field("Input exposure").value).toBe("0");
    expect(field("Peak luminance").value).toBe("0");
  });

  it("store the param a display value stands for, one commit per gesture", () => {
    mount();
    type("Contrast", "50");
    expect(params().contrast).toBeCloseTo(3.25, 12);
    type("Contrast pivot", "-20");
    expect(params().contrast_pivot).toBeCloseTo(0.3, 12);
    type("Shoulder power", "100");
    expect(params().shoulder_power).toBeCloseTo(2, 12);
    expect(rig.commits).toEqual(["Contrast", "Contrast pivot", "Shoulder power"]);
  });

  it("hold a typed value to the param's range", () => {
    mount();
    type("Input exposure", "5");
    expect(params().input_exposure).toBe(2);
  });

  it("show a typed value snapped to the step, keeping the stored value whole", () => {
    mount();
    type("Contrast", "12.34");
    expect(field("Contrast").value).toBe("+12");
    expect(params().contrast).toBeCloseTo((12.34 + 112.5) / 50, 12);
    type("Input exposure", "0.094");
    expect(field("Input exposure").value).toBe("+0.1");
    expect(params().input_exposure).toBeCloseTo(0.094, 12);
  });

  it("carry their tooltips with the unit themselves", () => {
    mount();
    const row = field("Contrast").parentElement as HTMLElement;
    expect(row.title).toMatch(/ \(In %\.\)$/);
    expect(row.parentElement?.title).toBe("");
    expect(field("Input exposure").parentElement?.title).toMatch(/ \(In EV\.\)$/);
    expect(field("Input exposure").parentElement?.title.match(/EV/g)).toHaveLength(1);
    expect(field("X/Z balance").parentElement?.title).toMatch(/^X\/Z balance: How the balance splits the chroma contrast.* \(In %\.\) Set a chroma contrast first\.$/);
  });

  it("describe the toe and shoulder over the range they reach", () => {
    for (const s of TONE.filter((t) => t.key === "toe_power" || t.key === "shoulder_power")) {
      expect(s.tooltip).not.toMatch(/-100%/);
      expect(s.tooltip).toMatch(/-75%/);
      expect(s.tooltip).toMatch(/\+200%/);
    }
  });

  it("use labels that fit core's label column by default, the full name naming the slider and its step", () => {
    mount({ bag: qualify(TRANSFORM_ID, { color_look: 3 }) });
    openAdvanced();
    const fits = (labels: string[]) => {
      for (const l of labels) expect(l.length, l).toBeLessThanOrEqual(10);
    };
    fits(sliderLabels());
    fireEvent.click(screen.getByRole("checkbox", { name: "Lock X and Z" }));
    fits(sliderLabels());
    fireEvent.change(screen.getByRole("combobox", { name: "Colour look" }), { target: { value: "11" } });
    fits(sliderLabels());
    fireEvent.click(screen.getByRole("checkbox", { name: "Lock X and Z" }));
    fits(sliderLabels());
    rig.commits.length = 0;
    type("Peak luminance", "20");
    expect(rig.commits).toEqual(["Peak luminance"]);
    expect(field("Peak luminance").parentElement?.title).toMatch(/^Peak luminance: /);
  });

  it("show the full names when Preferences asks for them", () => {
    mount();
    expect(sliderLabels()).not.toContain("Peak luminance");
    act(() => rig.api.settings.set(SLIDER_LABELS, "full"));
    expect(sliderLabels()).toContain("Peak luminance");
    expect(sliderLabels()).toContain("Shoulder power");
  });

  it("mark a version 1 photo as on the older processing, explained in a tooltip", () => {
    mount({ processVersion: 1 });
    expect(screen.getByTitle(OLDER_PROCESSING).textContent).toBe("Older processing");
    expect(screen.queryByText(OLDER_PROCESSING)).toBeNull();
  });
});

describe("the X/Z lock", () => {
  it("starts locked: one strength drives both axes, with a balance", () => {
    mount();
    expect(queryField("Z contrast")).toBeNull();
    type("Chroma contrast", "40");
    expect(params().chroma_x_contrast).toBeCloseTo(4, 12);
    expect(params().chroma_z_contrast).toBeCloseTo(4, 12);
    type("X/Z balance", "50");
    expect(params().chroma_x_contrast).toBeCloseTo(4, 12);
    expect(params().chroma_z_contrast).toBeCloseTo(2, 12);
    type("Chroma contrast", "60");
    expect(params().chroma_z_contrast).toBeCloseTo(3, 12);
  });

  it("unlocked, shows each axis and its pivot on its own", () => {
    mount();
    fireEvent.click(screen.getByRole("checkbox", { name: "Lock X and Z" }));
    expect(queryField("X/Z balance")).toBeNull();
    type("Z contrast", "25");
    type("X pivot", "-10");
    expect(params()).toMatchObject({ chroma_x_contrast: 0, chroma_z_contrast: 2.5, chroma_x_pivot: 40, chroma_z_pivot: 50 });
    expect(rig.settings.get("chromaLocked")).toBe(false);
  });

  it("hides the pivots while locked, as upstream does, and says so rather than naming a pivot it doesn't show", () => {
    mount();
    for (const name of ["Chroma pivot", "X chroma pivot", "Z chroma pivot"]) expect(queryField(name)).toBeNull();
    expect(TOOLTIPS.lock).not.toMatch(/follows/);
    expect(TOOLTIPS.lock).toMatch(/lock off/);
    expect(chromaSliders(false, true).xPivot).toEqual(chromaSliders(false, false).xPivot);
    expect(chromaSliders(true, true).xPivot).toEqual(chromaSliders(true, false).xPivot);
  });

  it("explains the lock in the toggle's own tooltip", () => {
    mount();
    const toggle = screen.getByRole("checkbox", { name: "Lock X and Z" }).closest("label") as HTMLLabelElement;
    expect(toggle.title).toBe(TOOLTIPS.lock);
    expect(toggle.parentElement?.title).toBe("");
  });

  it("keeps the lock toggle its own width, in a row rather than stretched across the column", () => {
    mount();
    const toggle = screen.getByRole("checkbox", { name: "Lock X and Z" }).closest("label") as HTMLLabelElement;
    expect(toggle.parentElement?.dataset.layout).toBe("row");
  });

  it("holds the balance still while there is no chroma contrast to split, so every move it makes is an undo step", () => {
    mount();
    expect(field("X/Z balance").disabled).toBe(true);
    type("Chroma contrast", "40");
    expect(field("X/Z balance").disabled).toBe(false);
    type("X/Z balance", "50");
    expect(rig.commits).toEqual(["Chroma contrast", "X/Z balance"]);
  });

  it("shows the shared strength while the balance favours Z, as it does while it favours X", () => {
    mount();
    type("Chroma contrast", "60");
    type("X/Z balance", "-50");
    expect(params()).toMatchObject({ chroma_x_contrast: 3, chroma_z_contrast: 6 });
    expect(field("Chroma contrast").value).toBe("+60");
    type("Chroma contrast", "70");
    expect(params().chroma_x_contrast).toBeCloseTo(3.5, 12);
    expect(params().chroma_z_contrast).toBeCloseTo(7, 12);
    expect(field("X/Z balance").value).toBe("-50");
  });

  it("keeps the strength still while the balance moves", () => {
    mount({ bag: qualify(TRANSFORM_ID, { chroma_x_contrast: 7, chroma_z_contrast: 10 }) });
    expect(field("Chroma contrast").value).toBe("+100");
    type("X/Z balance", "50");
    expect(params()).toMatchObject({ chroma_x_contrast: 10, chroma_z_contrast: 5 });
    expect(field("Chroma contrast").value).toBe("+100");
  });

  it("keeps Z only at a balance of -100, the strength shown and set on Z", () => {
    mount();
    type("Chroma contrast", "70");
    type("X/Z balance", "-100");
    expect(params()).toMatchObject({ chroma_x_contrast: 0, chroma_z_contrast: 7 });
    expect(field("Chroma contrast").value).toBe("+70");
    type("Chroma contrast", "30");
    expect(params()).toMatchObject({ chroma_x_contrast: 0, chroma_z_contrast: 3 });
    expect(field("X/Z balance").value).toBe("-100");
  });

  it("holds a typed strength to the range before splitting it", () => {
    mount();
    type("Chroma contrast", "40");
    type("X/Z balance", "-50");
    type("Chroma contrast", "150");
    expect(params()).toMatchObject({ chroma_x_contrast: 5, chroma_z_contrast: 10 });
    expect(field("X/Z balance").value).toBe("-50");
  });

  it("describes the locked chroma contrast as driving both axes", () => {
    expect(chromaSliders(false, true).x.tooltip).toMatch(/X and Z/);
    expect(chromaSliders(false, false).x.tooltip).not.toMatch(/X and Z/);
  });

  it("resets both axes in one step", () => {
    mount({ bag: qualify(TRANSFORM_ID, { chroma_x_contrast: 3, chroma_z_contrast: 1, chroma_x_pivot: 40, chroma_z_pivot: 60 }) });
    fireEvent.click(screen.getByRole("button", { name: "Reset chroma contrast" }));
    expect(params()).toMatchObject({ chroma_x_contrast: 0, chroma_z_contrast: 0, chroma_x_pivot: 50, chroma_z_pivot: 50 });
    expect(rig.commits).toEqual(["Reset chroma contrast"]);
  });
});

describe("looks", () => {
  it("show the look opacity for a colour look only", () => {
    mount();
    expect(queryField("Look opacity")).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Colour look" }), { target: { value: "5" } });
    expect(params().color_look).toBe(5);
    expect(queryField("Look opacity")).toBeTruthy();
  });

  it("monochrome hides the colour-only sliders and names the filters", () => {
    mount({ bag: qualify(TRANSFORM_ID, { color_look: 11 }) });
    for (const gone of ["Vibrance", "Chromatic boost", "Abney rotation", "Look opacity"]) expect(queryField(gone)).toBeNull();
    expect(queryField("Green filter")).toBeTruthy();
    expect(queryField("Filter strength")).toBeTruthy();
    expect(queryField("Warm/cool balance")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Lock X and Z" }));
    expect(queryField("Warm (red) filter")).toBeTruthy();
    expect(queryField("Cool (blue) filter")).toBeTruthy();
  });

  it("monochrome names the reset after the filters it resets", () => {
    mount({ bag: qualify(TRANSFORM_ID, { color_look: 11, chroma_x_contrast: 3 }) });
    expect(screen.queryByRole("button", { name: "Reset chroma contrast" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(params().chroma_x_contrast).toBe(0);
    expect(rig.commits).toEqual(["Reset filters"]);
  });
});

describe("auto adjust", () => {
  // A lit wedge from -6 to +6 EV around grey, in linear Rec.2020.
  const wedge = () => frameOf(64, 4, (x) => {
    const v = 0.18 * 2 ** (-6 + (12 * x) / 63);
    return [v, v, v];
  });

  it("measures the scene in Rec.2020 and writes the tone settings in one step", async () => {
    mount({ frame: wedge() });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Auto adjust" })));
    expect(rig.captures).toEqual([{ point: "scene", space: { encoding: "linear", primaries: "rec2020" } }]);
    expect(rig.commits).toEqual(["Auto adjust"]);
    expect(params().contrast).not.toBe(DEFAULTS.contrast);
    expect(params().vibrance).toBe(DEFAULTS.vibrance);
  });

  it("explains a black frame and leaves the settings", async () => {
    mount({ frame: frameOf(4, 4, () => [0, 0, 0]) });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Auto adjust" })));
    expect(rig.notices).toEqual([{ message: AUTO_NO_FRAME, tone: "warning" }]);
    expect(screen.queryByText(AUTO_NO_FRAME)).toBeNull();
    expect(rig.commits).toEqual([]);
  });

  it("is on while nothing is being measured, explained in its tooltip", () => {
    mount();
    const button = screen.getByRole("button", { name: "Auto adjust" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.title).toBe(TOOLTIPS.auto);
  });

  it("shows that it is measuring and takes no second click until the measurement lands", async () => {
    let land: (f: ReturnType<typeof wedge>) => void = () => {};
    mount({ frame: new Promise((resolve) => (land = resolve)) });
    const button = () => screen.getByTitle(TOOLTIPS.auto) as HTMLButtonElement;
    await act(async () => fireEvent.click(button()));
    expect(button().disabled).toBe(true);
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("button", { name: /Measuring/ })).toBe(button());
    await act(async () => fireEvent.click(button()));
    expect(rig.captures).toHaveLength(1);
    await act(async () => land(wedge()));
    expect(button().disabled).toBe(false);
    expect(screen.getByRole("button", { name: "Auto adjust" })).toBe(button());
    expect(rig.commits).toEqual(["Auto adjust"]);
  });

  it("holds its width while measuring: both labels stay laid out, only the one in effect shown", async () => {
    let land: (f: ReturnType<typeof wedge>) => void = () => {};
    mount({ frame: new Promise((resolve) => (land = resolve)) });
    const button = () => screen.getByTitle(TOOLTIPS.auto) as HTMLButtonElement;
    // The button's labels, in one cell of its content: what each says and whether it is the one shown.
    const faces = () =>
      Array.from(button().firstElementChild?.children ?? [], (f) => {
        const el = f as HTMLElement;
        return [el.textContent, el.style.visibility !== "hidden" && el.getAttribute("aria-hidden") !== "true"];
      });
    expect(faces()).toEqual([["Auto adjust", true], ["Measuring...", false]]);
    await act(async () => fireEvent.click(button()));
    expect(faces()).toEqual([["Auto adjust", false], ["Measuring...", true]]);
    await act(async () => land(wedge()));
    expect(faces()).toEqual([["Auto adjust", true], ["Measuring...", false]]);
  });

  it("keeps its button on one line beside the rendering menu", () => {
    mount();
    expect((screen.getByRole("button", { name: "Auto adjust" }) as HTMLButtonElement).style.whiteSpace).toBe("nowrap");
  });

  it("takes down its earlier warning when it runs again, and when it succeeds", async () => {
    mount({ frame: frameOf(4, 4, () => [0, 0, 0]) });
    const run = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Auto adjust" })));
    await run();
    await run();
    expect(rig.notices).toHaveLength(2);
    expect(rig.liveNotices()).toHaveLength(1);
    rig.setFrame(wedge());
    await run();
    expect(rig.liveNotices()).toEqual([]);
    expect(rig.commits).toEqual(["Auto adjust"]);
  });

  it("takes down its warning when the panel goes", async () => {
    const view = mount({ frame: frameOf(4, 4, () => [0, 0, 0]) });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Auto adjust" })));
    view.unmount();
    expect(rig.liveNotices()).toEqual([]);
  });

  it("explains a frame from another capture point and leaves the settings", async () => {
    mount({ frame: { ...wedge(), point: "output" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Auto adjust" })));
    expect(rig.notices).toEqual([{ message: AUTO_UNSUPPORTED, tone: "warning" }]);
    expect(rig.commits).toEqual([]);
  });

  it("remembers the rendering", () => {
    mount();
    fireEvent.change(screen.getByRole("combobox", { name: "Contrast rendering" }), { target: { value: "2" } });
    expect(rig.settings.get("autoMode")).toBe(2);
  });
});

describe("reset", () => {
  it("puts back upstream's defaults in one step", () => {
    mount({ bag: qualify(TRANSFORM_ID, { contrast: 4, color_look: 3 }) });
    act(() => resetActive());
    expect(params()).toEqual(DEFAULTS);
    expect(rig.commits).toEqual(["3D Colorimetric Film reset"]);
  });

  it("puts the X/Z balance back to symmetric, as the chroma reset does", () => {
    mount();
    type("Chroma contrast", "40");
    type("X/Z balance", "50");
    act(() => resetActive());
    expect(field("X/Z balance").value).toBe("0");
    type("Chroma contrast", "50");
    expect(params().chroma_x_contrast).toBeCloseTo(5, 12);
    expect(params().chroma_z_contrast).toBeCloseTo(5, 12);
  });

  // Undo and redo put back a step's bag; the balance held at no strength is no part of one.
  const restore = (bag: Record<string, unknown>) => act(() => rig.develop.setState({ paramBag: bag }));

  it("keeps the balance symmetric when a reset step is redone", () => {
    mount();
    type("Chroma contrast", "60");
    type("X/Z balance", "33");
    const before = rig.develop.getState().paramBag;
    act(() => resetActive());
    const after = rig.develop.getState().paramBag;
    restore(before);
    expect(field("X/Z balance").value).toBe("+33");
    restore(after);
    expect(field("X/Z balance").value).toBe("0");
    type("Chroma contrast", "50");
    expect(params().chroma_x_contrast).toBeCloseTo(5, 12);
    expect(params().chroma_z_contrast).toBeCloseTo(5, 12);
  });

  it("keeps the balance symmetric when a chroma reset step is redone", () => {
    mount();
    type("Chroma contrast", "60");
    type("X/Z balance", "33");
    const before = rig.develop.getState().paramBag;
    fireEvent.click(screen.getByRole("button", { name: "Reset chroma contrast" }));
    const after = rig.develop.getState().paramBag;
    restore(before);
    restore(after);
    expect(field("X/Z balance").value).toBe("0");
  });

  it("holds the balance through undo and redo of the step that took the strength to 0", () => {
    mount();
    type("Chroma contrast", "60");
    type("X/Z balance", "50");
    const before = rig.develop.getState().paramBag;
    type("Chroma contrast", "0");
    const after = rig.develop.getState().paramBag;
    restore(before);
    restore(after);
    expect(field("X/Z balance").value).toBe("+50");
    type("Chroma contrast", "40");
    expect(params()).toMatchObject({ chroma_x_contrast: 4, chroma_z_contrast: 2 });
  });

  it("makes no step on a photo already at the defaults", () => {
    mount();
    act(() => resetActive());
    expect(rig.commits).toEqual([]);
  });
});

describe("advanced", () => {
  it("folds as a kit section, remembered, with the detail recovery, the roll-off and the gamut", () => {
    mount();
    expect(queryField("Detail recovery")).toBeNull();
    expect(screen.queryByRole("button", { name: /Show advanced|Hide advanced/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Advanced" }).getAttribute("aria-expanded")).toBe("false");
    openAdvanced();
    expect(screen.getByRole("button", { name: "Advanced" }).getAttribute("aria-expanded")).toBe("true");
    expect(queryField("Roll-off threshold")).toBeTruthy();
    expect(field("Detail recovery").value).toBe("+20");
    type("Detail recovery", "0");
    expect(params().hl_detail_recovery).toBe(0);
    expect(rig.settings.get("advancedOpen")).toBe(true);
  });

  it("puts no headings over its sliders", () => {
    mount();
    openAdvanced();
    const section = screen.getByRole("region", { name: "Advanced" });
    expect(within(section).queryByRole("group", { name: "Highlights" })).toBeNull();
    expect(within(section).queryByRole("group", { name: "Gamut" })).toBeNull();
  });
});

describe("menus", () => {
  it("are named by their own label and tooltip, with no caption that reads as a section heading", () => {
    mount();
    openAdvanced();
    for (const [name, tip] of [
      ["Contrast rendering", TOOLTIPS.mode],
      ["Colour look", TOOLTIPS.look],
      ["Display target", TOOLTIPS.target],
    ]) {
      expect((screen.getByRole("combobox", { name }) as HTMLSelectElement).title).toBe(tip);
      expect(screen.queryByRole("group", { name })).toBeNull();
      expect(screen.queryByText(name)).toBeNull();
    }
  });

  it("name the one display target that pulls nothing in, ranking none of them by width", () => {
    const none = DISPLAY_TARGETS.filter((_, i) => !computeContext({ ...DEFAULTS, output_cs: i }).gamutEnable);
    expect(none).toEqual(["Rec. 2020"]);
    expect(TOOLTIPS.target).toMatch(/except Rec. 2020/);
    expect(TOOLTIPS.target).not.toMatch(/widest|narrowest/);
  });

  it("make no step when picking the value already shown on a photo that has no setting for it yet", () => {
    mount();
    openAdvanced();
    fireEvent.change(screen.getByRole("combobox", { name: "Colour look" }), { target: { value: "0" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Display target" }), { target: { value: "1" } });
    expect(rig.commits).toEqual([]);
    expect(rig.develop.getState().paramBag).toEqual({});
  });
});

describe("writes", () => {
  it("store only the params they change, so a step lists no unchanged ones", () => {
    mount();
    type("Chroma contrast", "40");
    expect(Object.keys(rig.develop.getState().paramBag).sort()).toEqual(
      qualifiedKeys("chroma_x_contrast", "chroma_z_contrast"),
    );
  });

  it("put a held balance back to symmetric on a chroma reset, even with nothing else to reset", () => {
    mount();
    type("Chroma contrast", "40");
    type("X/Z balance", "50");
    type("Chroma contrast", "0");
    expect(field("X/Z balance").value).toBe("+50");
    fireEvent.click(screen.getByRole("button", { name: "Reset chroma contrast" }));
    expect(field("X/Z balance").value).toBe("0");
  });

  it("make no step for a chroma reset that changes nothing", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Reset chroma contrast" }));
    expect(rig.commits).toEqual([]);
    expect(rig.develop.getState().paramBag).toEqual({});
  });
});

describe("history labels", () => {
  it("are the panel's own names for the params, in sentence case", () => {
    const sliders = [...TONE, LOOK_OPACITY, VIBRANCE, CHROMATIC_BOOST, ABNEY, GREEN_FILTER, ...HIGHLIGHTS, ...GAMUT];
    const { x, z, xPivot, zPivot } = chromaSliders(false, false);
    for (const s of [...sliders, x, z, xPivot, zPivot]) expect(PARAMS[s.key].label, s.key).toBe(s.label);
    expect(PARAMS.color_look.label).toBe("Colour look");
    expect(PARAMS.output_cs.label).toBe("Display target");
    for (const [key, d] of Object.entries(PARAMS)) expect(d.label[0], key).toBe(d.label[0].toUpperCase());
  });
});
