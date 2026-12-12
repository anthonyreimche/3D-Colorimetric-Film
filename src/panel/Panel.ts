// 3D Colorimetric Film, a Safelight extension. GPL-3.0-or-later. See LICENSE.

// The panel: the transform's settings while the open photo renders with it,
// laid out as upstream lays them out (controls.ts), or a way to switch to it.

import type { ReactElement, ReactNode } from "react";
import { AUTO_MODES, autoAdjust, captureScene, type AutoMode } from "../autotune";
import { COLOR_LOOK_NAMES, DEFAULTS, DISPLAY_TARGETS, MONOCHROME, PARAMS, type Params } from "../params";
import { qualify, readParams, unqualify, withinRange } from "../param-table";
import { api, h } from "../runtime";
import type { NoticeHandle, SliderProps } from "../safelight";
import { SLIDER_LABELS, type SliderLabels } from "../settings";
import { TRANSFORM_ID, TRANSFORM_NAME } from "../transform";
import {
  ABNEY, CHROMATIC_BOOST, GAMUT, GREEN_FILTER, HIGHLIGHTS, LOOK_OPACITY, TONE, TOOLTIPS, VIBRANCE, chromaSliders, type SliderSpec,
} from "./controls";
import { CurveGraph } from "./Graph";
import { CHROMA_RESET, balanceEdit, balanceFromXZ, strengthEdit, strengthOf } from "./model";

export const PANEL_TITLE = TRANSFORM_NAME;
export const INACTIVE_HINT = "This photo uses another display transform. Switch to 3D Colorimetric Film to edit its settings here.";
export const OLDER_PROCESSING =
  "This photo uses the older processing, so Safelight's own highlight shoulder still runs before the transform. Use Update processing in Develop's status bar to give the transform the full range.";
export const AUTO_UNSUPPORTED = "Auto adjust needs a Safelight build that can measure the scene before the display transform.";
export const AUTO_NO_FRAME = "Nothing to measure: no photo is rendered yet, the frame is black, or this GPU has no float render targets.";

const LOCK_KEY = "chromaLocked";
const MODE_KEY = "autoMode";
const ADVANCED_KEY = "advancedOpen";
const RENDERING_LABEL = "Contrast rendering";

type Patch = Partial<Params>;

const decimals = (step: number): number => (String(step).split(".")[1] ?? "").length;

/** A value as its slider shows it, snapped to the step. Display only; the bag keeps full precision. */
const shown = (value: number, step: number): number => Number((Math.round(value / step) * step).toFixed(decimals(step)));

const display = (s: Pick<SliderSpec, "scale" | "offset">, v: number): number => v * s.scale + s.offset;
const stored = (s: Pick<SliderSpec, "scale" | "offset">, v: number): number => (v - s.offset) / s.scale;

/** The entries of a qualified patch that differ from `base`. A key the bag lacks reads as its default, so
 *  writing the default to it anyway would make a step, or a line in one, that changes nothing. */
const changes = (patch: Readonly<Record<string, unknown>>, base: Params): Record<string, unknown> => {
  const was = qualify(TRANSFORM_ID, base);
  return Object.fromEntries(Object.entries(patch).filter(([k, v]) => !Object.is(v, was[k])));
};

/** Below this neither axis has a strength to split, so the params hold no balance. */
const NO_STRENGTH = 1e-6;

const sameParams = (a: Params, b: Params): boolean => (Object.keys(PARAMS) as (keyof Params)[]).every((k) => a[k] === b[k]);

// The panel header's reset tells each open panel the params it left, so a balance held on them goes.
const balanceResets = new Set<(at: Params) => void>();

function choose(): void {
  const dev = api().stores.useDevelopStore.getState();
  dev.setParam("displayTransform", TRANSFORM_ID);
  void dev.commitEdit("Display transform");
}

/** Resets the open photo's settings to upstream's defaults (PanelContribution.onReset). */
export function resetActive(): void {
  const host = api();
  const dev = host.stores.useDevelopStore.getState();
  if (host.pipelines.effectiveId(dev.params.displayTransform) !== TRANSFORM_ID) return;
  const patch = changes(qualify(TRANSFORM_ID, DEFAULTS), readParams(PARAMS, unqualify(TRANSFORM_ID, dev.paramBag)));
  if (Object.keys(patch).length > 0) {
    dev.setDynParams(patch);
    void dev.commitEdit(`${TRANSFORM_NAME} reset`);
  }
  for (const forget of balanceResets) forget(DEFAULTS);
}

/** One of a button's labels laid in a shared grid cell: hidden, it still takes its room. */
const buttonFace = (on: boolean, content: ReactNode): ReactElement =>
  h("span", { "aria-hidden": on ? undefined : true, style: { gridArea: "1 / 1", visibility: on ? "visible" : "hidden" } }, content);

function Inactive(): ReactElement {
  const host = api();
  const ui = host.ui;
  const t = host.i18n.useT();
  return h(
    ui.Stack,
    { gap: 8, style: { padding: 12 } },
    h(ui.Row, { gap: 6, wrap: true }, h(ui.Button, { onClick: choose, title: t(INACTIVE_HINT) }, t("Use {name}", { name: t(TRANSFORM_NAME) }))),
  );
}

export function FilmPanel(): ReactElement {
  const host = api();
  const { useDevelopStore, usePipelineStore } = host.stores;
  const pick = useDevelopStore((s) => s.params.displayTransform);
  const processVersion = useDevelopStore((s) => s.params.processVersion);
  const photoId = useDevelopStore((s) => s.photoId);
  // A photo without a pick follows the Preferences default, so a change of it draws again.
  usePipelineStore((s) => s.activeId);
  if (host.pipelines.effectiveId(pick) !== TRANSFORM_ID) return h(Inactive, null);
  // Keyed per photo, so a new photo starts with no gesture.
  return h(Body, { key: photoId, processVersion });
}


function useSliderLabels(): SliderLabels {
  const host = api();
  const { useEffect, useState } = host.react;
  const read = (): SliderLabels => (host.settings.get<unknown>(SLIDER_LABELS, "short") === "full" ? "full" : "short");
  const [labels, setLabels] = useState(read);
  useEffect(
    () =>
      host.settings.onChange((key) => {
        if (key === SLIDER_LABELS) setLabels(read());
      }),
    [],
  );
  return labels;
}

function Body({ processVersion }: { processVersion: number | undefined }): ReactElement {
  const host = api();
  const { useEffect, useRef, useState } = host.react;
  const kit = host.ui;
  const dev = host.stores.useDevelopStore;
  const scope = host.develop.useParamScope();
  const labels = useSliderLabels();
  const t = host.i18n.useT();
  const [locked, setLocked] = useState<boolean>(() => host.settings.get(LOCK_KEY, true));
  const [mode, setMode] = useState<AutoMode>(() => host.settings.get<AutoMode>(MODE_KEY, 1));
  const [advanced, setAdvanced] = useState<boolean>(() => host.settings.get(ADVANCED_KEY, false));
  // Upstream's balance slider keeps its value while both axes are at 0, so raising the strength again splits
  // it as before; the params can't hold it there. A panel edit that leaves both at 0 holds the balance it
  // started from against the params it left, so undo and redo find it on that step and on no other.
  const held = useRef<{ at: Params; balance: number }[]>([]);
  const [, redraw] = useState(0);
  const forgetBalance = (at: Params) => {
    held.current = held.current.filter((e) => !sameParams(e.at, at));
    redraw((n) => n + 1);
  };
  useEffect(() => {
    balanceResets.add(forgetBalance);
    return () => void balanceResets.delete(forgetBalance);
  }, []);
  // A gesture's start: its params, the bag as it stored them, and the bag keys the gesture's writes have set.
  const started = useRef<{ from: Params; stored: Readonly<Record<string, unknown>>; keys: Set<string> } | null>(null);
  // Auto adjust's warning, taken down when it runs again or the panel goes; a warning otherwise stays.
  const autoNotice = useRef<NoticeHandle | null>(null);
  useEffect(() => () => autoNotice.current?.close(), []);
  // A measurement can take minutes while the renderer builds programs; the ref holds off a second click
  // before the disabled button has drawn.
  const measuringNow = useRef(false);
  const [measuring, setMeasuring] = useState(false);
  const showMeasuring = kit.useDelayedFlag(measuring);

  const read = (): Params => readParams(PARAMS, unqualify(TRANSFORM_ID, scope.getParams()));
  const p = read();
  const mono = p.color_look === MONOCHROME;
  const strength = strengthOf(p);
  const balanceOf = (q: Params): number => {
    if (strengthOf(q) > NO_STRENGTH) return balanceFromXZ(q.chroma_x_contrast, q.chroma_z_contrast);
    for (let i = held.current.length - 1; i >= 0; i--) if (sameParams(held.current[i].at, q)) return held.current[i].balance;
    return 0;
  };
  const balance = balanceOf(p);
  /** After a panel edit from `from`: the balance it started from held on the params it left, or, for a
   *  reset, none held there. */
  const settle = (from: Params, keepBalance: boolean) => {
    const now = read();
    const kept = keepBalance && strengthOf(now) <= NO_STRENGTH ? balanceOf(from) : 0;
    forgetBalance(now);
    if (kept !== 0) held.current.push({ at: now, balance: kept });
  };

  /** A menu, button or toggle: written and committed at once. */
  const write = (patch: Patch, label: string, keepBalance = true) => {
    const from = read();
    const next = changes(qualify(TRANSFORM_ID, withinRange(PARAMS, patch)), from);
    if (Object.keys(next).length > 0) {
      scope.setParams(next);
      scope.commit(label);
    }
    settle(from, keepBalance);
  };
  const start = () => (started.current ??= { from: read(), stored: scope.getParams(), keys: new Set<string>() });
  // A slider gesture couples from the params it started from, so the frames of a drag or the keystrokes
  // of a typed number land where one jump to the last value would; a key an earlier write set goes back
  // to what the start stored unless this write sets it too.
  const lay = (patch: Record<string, unknown>) => {
    const { from, stored: was, keys } = start();
    const next = changes(patch, from);
    for (const k of Object.keys(next)) keys.add(k);
    const laid: Record<string, unknown> = {};
    for (const k of keys) laid[k] = k in next ? next[k] : was[k];
    scope.setParams(laid);
  };
  const commit = (label: string) => {
    const from = started.current?.from;
    started.current = null;
    scope.commit(label);
    if (from) settle(from, true);
  };

  /** Core's Slider names its fields after the label it shows, so a short one sits in a group with the full name.
   *  `note`, a sentence of its own, ends the tooltip. */
  const labelled = (spec: Pick<SliderSpec, "label" | "short" | "tooltip" | "unit">, key: string, props: Omit<SliderProps, "label" | "title">, note?: string) => {
    const short = labels === "short" ? spec.short : undefined;
    const label = t(spec.label);
    const inUnit = t(spec.unit === "EV" ? "{tooltip} (In EV.)" : "{tooltip} (In %.)", { tooltip: t(spec.tooltip) });
    const tip = note ? t("{tooltip} {note}", { tooltip: inUnit, note: t(note) }) : inUnit;
    const slider = h(host.components.Slider, { key, ...props, label: short ? t(short) : label, title: short ? t("{label}: {tooltip}", { label, tooltip: tip }) : tip });
    return short ? h("div", { key, role: "group", "aria-label": label }, slider) : slider;
  };

  /** A slider over its param's range, showing `value` and writing what `edit` makes of a stored value. */
  const slider = (s: SliderSpec, value = p[s.key] as number, edit = (v: number, _from: Params): Patch => ({ [s.key]: v })): ReactNode => {
    const def = PARAMS[s.key];
    const a = display(s, def.min);
    const b = display(s, def.max);
    return labelled(s, s.key, {
      value: shown(display(s, value), s.step),
      min: Math.min(a, b),
      max: Math.max(a, b),
      step: s.step,
      defaultValue: display(s, def.default),
      onChange: (v: number) => {
        const from = start().from;
        lay(qualify(TRANSFORM_ID, withinRange(PARAMS, edit(stored(s, v), from))));
      },
      onCommit: () => commit(s.label),
    });
  };
  // Locked, the strength slider shows and sets the shared strength, held to the axes' range before the split.
  const { min: strengthMin, max: strengthMax } = PARAMS.chroma_x_contrast;
  const strengthSlider = (s: SliderSpec): ReactNode =>
    slider(s, strength, (v, from) => strengthEdit(from, Math.min(Math.max(v, strengthMin), strengthMax), balanceOf(from)));

  const dropAutoNotice = () => {
    autoNotice.current?.close();
    autoNotice.current = null;
  };
  const runAuto = async () => {
    if (measuringNow.current) return;
    measuringNow.current = true;
    setMeasuring(true);
    try {
      await measure();
    } finally {
      measuringNow.current = false;
      setMeasuring(false);
    }
  };
  const measure = async () => {
    dropAutoNotice();
    const photo = dev.getState().photoId;
    let frame: Awaited<ReturnType<typeof captureScene>>;
    try {
      frame = await captureScene(host);
    } catch {
      frame = "no frame";
    }
    // A capture belongs to the photo and the transform it started on.
    const now = dev.getState();
    if (now.photoId !== photo || host.pipelines.effectiveId(now.params.displayTransform) !== TRANSFORM_ID) return;
    const result = frame === "unsupported" || frame === "no frame" ? null : autoAdjust(frame.data, frame.width * frame.height, mode);
    if (!result) {
      autoNotice.current = host.ui.notify({ message: host.i18n.t(frame === "unsupported" ? AUTO_UNSUPPORTED : AUTO_NO_FRAME), tone: "warning" });
      return;
    }
    write(result, "Auto adjust");
  };

  const chroma = chromaSliders(mono, locked);
  const lookActive = p.color_look >= 1 && p.color_look <= 10;

  // With no strength on either axis there is nothing to split, and a move the params can't hold would be
  // no undo step.
  const idle = strength <= NO_STRENGTH;
  const balanceSlider = labelled(
    chroma.balance,
    "balance",
    {
      value: shown(balance * 100, 1),
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      disabled: idle,
      onChange: (v: number) => lay(qualify(TRANSFORM_ID, withinRange(PARAMS, balanceEdit(start().from, Math.min(Math.max(v / 100, -1), 1))))),
      onCommit: () => commit(chroma.balance.label),
    },
    idle ? chroma.balance.idle : undefined,
  );
  const resetChroma = h(
    kit.Button,
    {
      key: "reset-chroma",
      size: "sm",
      variant: "ghost",
      title: t(mono ? TOOLTIPS.resetFilters : TOOLTIPS.reset),
      onClick: () => write(CHROMA_RESET, chroma.reset, false),
    },
    t(chroma.reset),
  );

  const tone = h(
    kit.Section,
    { title: t("Tone") },
    h(
      kit.Stack,
      { gap: 4 },
      h(
        kit.Row,
        { gap: 6 },
        h(kit.Select, {
          ariaLabel: t(RENDERING_LABEL),
          title: t(TOOLTIPS.mode),
          value: String(mode),
          options: AUTO_MODES.map((label, i) => ({ value: String(i), label: t(label) })),
          onChange: (v: string) => {
            const m = Number(v) as AutoMode;
            host.settings.set(MODE_KEY, m);
            setMode(m);
          },
        }),
        // The menu takes the row's width, so the button holds its own rather than wrapping; both labels share
        // one grid cell, so it keeps the wider one's width while they swap and the menu beside it stays put.
        h(
          kit.Button,
          {
            size: "sm",
            title: t(TOOLTIPS.auto),
            style: { whiteSpace: "nowrap" },
            disabled: measuring,
            "aria-busy": measuring || undefined,
            onClick: () => void runAuto(),
          },
          h(
            "span",
            { style: { display: "inline-grid", justifyItems: "center" } },
            buttonFace(!showMeasuring, t("Auto adjust")),
            buttonFace(showMeasuring, h(kit.LoadingDots, { label: t("Measuring") })),
          ),
        ),
      ),
      h(kit.Stack, { gap: 2 }, ...TONE.map((s) => slider(s))),
    ),
  );

  const colour = h(
    kit.Section,
    { title: t("Colour") },
    h(
      kit.Stack,
      { gap: 4 },
      h(kit.Select, {
        ariaLabel: t(PARAMS.color_look.label),
        title: t(TOOLTIPS.look),
        value: String(p.color_look),
        options: COLOR_LOOK_NAMES.map((label, i) => ({ value: String(i), label: t(label) })),
        onChange: (v: string) => write({ color_look: Number(v) }, PARAMS.color_look.label),
      }),
      h(
        kit.Stack,
        { gap: 2 },
        lookActive ? slider(LOOK_OPACITY) : null,
        mono ? null : slider(VIBRANCE),
        mono ? null : slider(CHROMATIC_BOOST),
        locked ? strengthSlider(chroma.x) : slider(chroma.x),
      ),
      h(
        kit.Row,
        null,
        h(kit.Toggle, {
          checked: locked,
          label: t("Lock X and Z"),
          title: t(TOOLTIPS.lock),
          onChange: (v: boolean) => {
            host.settings.set(LOCK_KEY, v);
            setLocked(v);
          },
        }),
      ),
      h(
        kit.Stack,
        { gap: 2 },
        locked ? balanceSlider : slider(chroma.xPivot),
        locked ? null : slider(chroma.z),
        locked ? null : slider(chroma.zPivot),
      ),
      resetChroma,
      h(kit.Stack, { gap: 2 }, mono ? slider(GREEN_FILTER) : slider(ABNEY)),
    ),
  );

  const advancedSection = h(
    kit.Section,
    {
      title: t("Advanced"),
      collapsible: true,
      open: advanced,
      onOpenChange: (open: boolean) => {
        host.settings.set(ADVANCED_KEY, open);
        setAdvanced(open);
      },
    },
    h(
      kit.Stack,
      { gap: 4 },
      h(kit.Stack, { gap: 2 }, ...HIGHLIGHTS.map((s) => slider(s))),
      h(kit.Stack, { gap: 2 }, ...GAMUT.map((s) => slider(s))),
      h(kit.Select, {
        ariaLabel: t(PARAMS.output_cs.label),
        title: t(TOOLTIPS.target),
        value: String(p.output_cs),
        options: DISPLAY_TARGETS.map((label, i) => ({ value: String(i), label })),
        onChange: (v: string) => write({ output_cs: Number(v) }, PARAMS.output_cs.label),
      }),
    ),
  );

  // Core panels lay their content out inside a 12 px inset (px-3 py-3).
  return h(
    kit.Stack,
    { gap: 10, style: { padding: 12 } },
    (processVersion ?? 1) < 2
      ? h("span", { key: "older", title: t(OLDER_PROCESSING), style: { alignSelf: "flex-start" } }, h(kit.Badge, null, t("Older processing")))
      : null,
    h(CurveGraph, { p }),
    tone,
    colour,
    advancedSection,
  );
}
