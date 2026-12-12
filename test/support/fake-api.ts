// A stand-in Safelight API over real React and zustand: the develop store
// holds params and a bag and records commits, dropping one that changes
// nothing as the core does; the pipeline store holds the Preferences default;
// the ui kit and the Slider are plain DOM so Testing Library can find controls
// by their labels. The param scope renews with the bag as the core's does, and
// maskScope stands in for the Masking panel's scope over a mask's own bag. The
// Slider reproduces the core Slider's reset, value field and commit points but
// not its pointer drag or animation-frame coalescing (a mouse-up stands in for
// the end of a drag). useDelayedFlag has no delay. Slider and Toggle carry their `title` on their own root,
// and Row and Stack name their layout, as the core's flex row and column differ.

import * as React from "react";
import { create } from "zustand";
import type {
  ActiveIdState,
  AppStore,
  BadgeProps,
  ButtonProps,
  DevelopParams,
  DevelopState,
  FieldProps,
  FloatCaptureOptions,
  FloatFrame,
  LoadingDotsProps,
  NoticeOptions,
  PanelContribution,
  ParamScope,
  PipelineContribution,
  RowProps,
  SafelightAPI,
  SectionProps,
  SegmentedControlProps,
  SelectProps,
  SettingsContribution,
  SliderProps,
  StackProps,
  ToggleProps,
  UITokens,
} from "../../src/safelight";

const e = React.createElement;

const BUILT_IN_TRANSFORM = "core.pipeline";

const MaskContext = React.createContext<ParamScope | null>(null);

// A transform's params keep their defaults in the core's param registry, by qualified key.
function registeredDefault(pipelines: readonly PipelineContribution[], key: string): unknown {
  for (const c of pipelines) for (const u of c.params ?? []) if (`${c.id}.${u.key}` === key) return u.default;
  return undefined;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const definedKeys = (r: Record<string, unknown>): string[] => Object.keys(r).filter((k) => r[k] !== undefined);

// The core's sameEdit (src/catalog/edit-equality.ts) over the plain values a test stores: arrays and records by
// content, a key set to undefined as absent.
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = definedKeys(a);
  return keys.length === definedKeys(b).length && keys.every((k) => same(a[k], b[k]));
}

/** The develop store with the masks' own bags by mask id: the core keeps each in its photo's params.masks, so a
 *  mask's edit is part of the photo's. */
export interface FakeDevelopState
  extends Pick<DevelopState, "photoId" | "params" | "paramBag" | "setParam" | "setDynParams" | "commitEdit"> {
  maskBags: Record<string, Record<string, unknown>>;
  /** Adds a mask that was there before any edit, as the masks the Masking panel opens are: part of the last
   *  step's look too. */
  addMask(id: string, bag: Record<string, unknown>): void;
}

const lookOf = (s: FakeDevelopState) => ({ params: s.params, paramBag: s.paramBag, maskBags: s.maskBags });

type FakeUi = Pick<SafelightAPI["ui"], "Button" | "Select" | "SegmentedControl" | "Toggle" | "Row" | "Stack" | "Section" | "Field" | "Badge" | "LoadingDots" | "useDelayedFlag" | "notify"> & {
  tokens: Pick<UITokens, "surface0" | "surface2" | "border" | "textPrimary" | "textSecondary" | "textMuted" | "accent">;
};

/** The members of SafelightAPI this fake implements, typed against the real thing. */
type FakeMembers = Pick<SafelightAPI, "version" | "extensionId" | "react" | "registerPipeline" | "registerPanel" | "registerSettings" | "i18n"> & {
  settings: Pick<SafelightAPI["settings"], "get" | "set" | "onChange">;
  components: Pick<SafelightAPI["components"], "Slider">;
  ui: FakeUi;
  stores: { useDevelopStore: AppStore<FakeDevelopState>; usePipelineStore: AppStore<ActiveIdState> };
  develop: Pick<SafelightAPI["develop"], "useParamScope" | "captureFloatFrame">;
  pipelines: Pick<SafelightAPI["pipelines"], "effectiveId" | "paramKeys">;
};

const ui: Omit<FakeUi, "notify"> = {
  Button: ({ variant: _v, size: _s, active, full: _f, children, ...rest }: ButtonProps) =>
    e("button", { type: "button", "aria-pressed": active, ...rest }, children),
  Select: ({ value, onChange, options, ariaLabel, placeholder, disabled, title }: SelectProps) =>
    e(
      "select",
      { value, title, "aria-label": ariaLabel, disabled, onChange: (ev: React.ChangeEvent<HTMLSelectElement>) => onChange(ev.target.value) },
      e("option", { value: "" }, placeholder ?? ""),
      ...(options ?? []).map((o) => e("option", { key: o.value, value: o.value }, o.label)),
    ),
  SegmentedControl: ({ value, onChange, options }: SegmentedControlProps) =>
    e(
      "div",
      { role: "group" },
      ...options.map((o) =>
        e("button", { key: o.value, type: "button", title: o.title, "aria-pressed": o.value === value, onClick: () => onChange(o.value) }, o.label),
      ),
    ),
  Toggle: ({ checked, onChange, label, ariaLabel, title }: ToggleProps) =>
    e(
      "label",
      { title },
      e("input", {
        type: "checkbox",
        checked,
        "aria-label": ariaLabel ?? (typeof label === "string" ? label : undefined),
        onChange: (ev: React.ChangeEvent<HTMLInputElement>) => onChange(ev.target.checked),
      }),
      label,
    ),
  Row: ({ children }: RowProps) => e("div", { "data-layout": "row" }, children),
  Stack: ({ children }: StackProps) => e("div", { "data-layout": "stack" }, children),
  // Held open or folded by `open` when given, as the core's is; the body unmounts while folded.
  Section: function Section({ title, right, children, collapsible, defaultOpen = true, open: held, onOpenChange }: SectionProps) {
    const [own, setOwn] = React.useState(defaultOpen);
    const open = !collapsible || (held ?? own);
    const header = collapsible
      ? e(
          "button",
          {
            type: "button",
            "aria-expanded": open,
            onClick: () => {
              if (held === undefined) setOwn(!open);
              onOpenChange?.(!open);
            },
          },
          title,
        )
      : e("h3", null, title);
    return e("section", { "aria-label": typeof title === "string" ? title : undefined }, header, right, open ? children : null);
  },
  Field: ({ label, title, children }: FieldProps) =>
    e("div", { role: "group", title, "aria-label": typeof label === "string" ? label : undefined }, e("span", null, label), children),
  Badge: ({ children }: BadgeProps) => e("span", null, children),
  LoadingDots: ({ label }: LoadingDotsProps) => e("span", null, `${label ?? ""}...`),
  // No delay, so a test sees the wait indicator as soon as the wait starts.
  useDelayedFlag: (active: boolean) => active,
  tokens: {
    surface0: "var(--color-surface-0)",
    surface2: "var(--color-surface-2)",
    border: "var(--color-border)",
    textPrimary: "var(--color-text-primary)",
    textSecondary: "var(--color-text-secondary)",
    textMuted: "var(--color-text-muted)",
    accent: "var(--color-accent)",
  },
};

// Keys that move a focused range input's value (the core's VALUE_KEYS): a key-up
// commits after these only, not after undo or redo.
const VALUE_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

// The core Slider's contract (src/ui/components/Slider.tsx): its own defaults for
// the span and the reset, a double-click resetting and committing, a key-up
// committing after a value key, and a value field that passes a typed finite
// number on past the span and commits when it loses focus.
const Slider = ({ label, value, onChange, onCommit, min = -100, max = 100, step = 1, defaultValue = 0, title, disabled }: SliderProps) =>
  e(
    "div",
    { title },
    e("span", null, label),
    e("input", {
      type: "range",
      "aria-label": label,
      disabled,
      value,
      min,
      max,
      step,
      onChange: (ev: React.ChangeEvent<HTMLInputElement>) => onChange(Number(ev.target.value)),
      onMouseUp: onCommit,
      onKeyUp: (ev: React.KeyboardEvent<HTMLInputElement>) => {
        if (VALUE_KEYS.has(ev.key)) onCommit?.();
      },
      onDoubleClick: () => {
        onChange(defaultValue);
        onCommit?.();
      },
    }),
    e("input", {
      type: "text",
      "aria-label": `${label} value`,
      disabled,
      value: value > 0 ? `+${value}` : String(value),
      onChange: (ev: React.ChangeEvent<HTMLInputElement>) => {
        const raw = ev.target.value;
        if (raw === "" || raw === "-" || raw === ".") return;
        const n = Number(raw);
        if (Number.isFinite(n)) onChange(n);
      },
      onBlur: () => onCommit?.(),
    }),
  );

export interface Rig {
  api: SafelightAPI;
  develop: AppStore<FakeDevelopState>;
  /** The labels of the commits that recorded a step, oldest first. */
  commits: string[];
  captures: FloatCaptureOptions[];
  /** What ui.notify was handed, a plain message as an info notice. */
  notices: NoticeOptions[];
  /** The notices not yet closed through their handles. */
  liveNotices(): NoticeOptions[];
  /** What captureFloatFrame resolves from now on. */
  setFrame(frame: RigOptions["frame"]): void;
  registeredSettings: SettingsContribution[];
  pipelines: PipelineContribution[];
  panels: PanelContribution[];
  settings: Map<string, unknown>;
  /** Every key the extension asked api.i18n for, in any language. */
  asked: Set<string>;
}

export interface RigOptions {
  bag?: Record<string, unknown>;
  displayTransform?: string | null;
  processVersion?: number;
  exposure?: number;
  /** What captureFloatFrame resolves, or a promise the test settles when the capture should land;
   *  `"fails"` makes it reject. */
  frame?: FloatFrame | null | Promise<FloatFrame | null> | "fails";
  /** The Preferences default a photo without a pick follows, at the start. */
  defaultTransform?: string;
  /** The interface language, and its messages by English key; English when left out. */
  language?: string;
  messages?: Record<string, string>;
}

/** Fills `{name}` placeholders the way core does; plural forms aren't needed here. */
const fill = (text: string, values?: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{(\w+)\}/g, (token, name: string) => (values?.[name] === undefined ? token : String(values[name])));

export function fakeApi(o: RigOptions = {}): Rig {
  const asked = new Set<string>();
  const language = o.language ?? "en";
  const t = (key: string, values?: Readonly<Record<string, string | number>>): string => {
    asked.add(key);
    return fill(o.messages?.[key] ?? key, values);
  };
  const commits: string[] = [];
  const captures: FloatCaptureOptions[] = [];
  const notices: NoticeOptions[] = [];
  const closed = new Set<NoticeOptions>();
  const registeredSettings: SettingsContribution[] = [];
  const settingsListeners = new Set<(key: string, value: unknown) => void>();
  const pipelines: PipelineContribution[] = [];
  const panels: PanelContribution[] = [];
  const settings = new Map<string, unknown>();
  // The core's params are opaque to the extension; this object stands in.
  const params = {
    displayTransform: o.displayTransform ?? null,
    processVersion: o.processVersion ?? 2,
    exposure: o.exposure ?? 0,
  } as unknown as DevelopParams;
  const develop = create<FakeDevelopState>()((set, get) => ({
    photoId: "p1",
    params,
    paramBag: o.bag ?? {},
    maskBags: {},
    setParam: (key, value) => set((s) => ({ params: { ...s.params, [key]: value } })),
    setDynParams: (patch) => set((s) => ({ paramBag: { ...s.paramBag, ...patch } })),
    addMask: (id, bag) => {
      set((s) => ({ maskBags: { ...s.maskBags, [id]: bag } }));
      committed = { ...committed, maskBags: { ...committed.maskBags, [id]: bag } };
    },
    commitEdit: async (label) => {
      const now = lookOf(get());
      if (!get().photoId || same(now, committed)) return;
      committed = now;
      commits.push(label);
    },
  }));
  // The look of the last step: the photo opens on one, as the core seeds its history with it.
  let committed = lookOf(develop.getState());
  const usePipelineStore = create<ActiveIdState>()(() => ({ activeId: o.defaultTransform ?? BUILT_IN_TRANSFORM }));
  const registered = (id: string): boolean => id === BUILT_IN_TRANSFORM || pipelines.some((c) => c.id === id);
  const makeScope = (): ParamScope => ({
    maskId: null,
    getParam: (key) => develop.getState().paramBag[key] ?? registeredDefault(pipelines, key),
    getParams: () => develop.getState().paramBag,
    setParams: (patch) => develop.getState().setDynParams(patch),
    commit: (label) => void develop.getState().commitEdit(label),
  });
  let frame = o.frame;
  const members: FakeMembers = {
    version: 1,
    extensionId: "colorimetric-film",
    react: React,
    registerPipeline: (c) => void pipelines.push(c),
    registerPanel: (c) => void panels.push(c),
    registerSettings: (c) => void registeredSettings.push(c),
    i18n: {
      t,
      useT: () => t,
      language: () => language,
      useLanguage: () => language,
      onChange: () => () => {},
    },
    settings: {
      get: <T,>(key: string, fallback: T): T => (settings.has(key) ? (settings.get(key) as T) : fallback),
      set: (key, value) => {
        settings.set(key, value);
        for (const l of settingsListeners) l(key, value);
      },
      onChange: (cb) => {
        settingsListeners.add(cb);
        return () => void settingsListeners.delete(cb);
      },
    },
    components: { Slider },
    ui: {
      ...ui,
      notify: (notice) => {
        const shown: NoticeOptions = typeof notice === "string" ? { message: notice, tone: "info" } : notice;
        notices.push(shown);
        return { update: () => {}, close: () => void closed.add(shown) };
      },
    },
    stores: { useDevelopStore: develop, usePipelineStore },
    develop: {
      // Subscribed to the bag and renewed with it, as the core's scope is, so a write re-renders the component;
      // inside a maskScope provider, the mask's scope instead.
      useParamScope: () => {
        const mask = React.useContext(MaskContext);
        const bag = develop((s) => s.paramBag);
        const photo = React.useMemo(makeScope, [bag]);
        return mask ?? photo;
      },
      captureFloatFrame: async (_params, opts) => {
        captures.push(opts ?? {});
        if (frame === "fails") throw new Error("the capture failed");
        return frame ?? null;
      },
    },
    pipelines: {
      // The pick while it is registered, else the default while it is, else the built-in.
      effectiveId: (pick) => {
        const fallback = usePipelineStore.getState().activeId;
        if (pick && registered(pick)) return pick;
        return registered(fallback) ? fallback : BUILT_IN_TRANSFORM;
      },
      // The declared keys of a registered transform, as the core lists them: none for an id it doesn't know.
      paramKeys: (id) => (pipelines.find((c) => c.id === id)?.params ?? []).map((u) => `${id}.${u.key}`),
    },
  };
  // The extension reaches only the members above; the rest of the API stays out of the fake.
  const api = members as unknown as SafelightAPI;
  return {
    api,
    develop,
    commits,
    captures,
    notices,
    liveNotices: () => notices.filter((n) => !closed.has(n)),
    setFrame: (next) => {
      frame = next;
    },
    registeredSettings,
    pipelines,
    panels,
    settings,
    asked,
  };
}

/** The Masking panel's scope over one mask's bag (src/modules/develop/mask-scope.tsx):
 *  a component under `Provider` reads and writes that bag, renewed as it changes, and
 *  commits through the develop store; the photo's bag is left as it is. */
export interface MaskRig {
  Provider: React.ComponentType<{ children?: React.ReactNode }>;
  bag(): Record<string, unknown>;
}

export function maskScope(rig: Rig, initial: Record<string, unknown> = {}): MaskRig {
  const id = "m1";
  rig.develop.getState().addMask(id, initial);
  const bag = (): Record<string, unknown> => rig.develop.getState().maskBags[id] ?? {};
  const Provider = ({ children }: { children?: React.ReactNode }) => {
    const held = rig.develop((s) => s.maskBags[id]);
    const scope = React.useMemo<ParamScope>(
      () => ({
        maskId: id,
        getParam: (key) => bag()[key] ?? registeredDefault(rig.pipelines, key),
        getParams: bag,
        setParams: (patch) => rig.develop.setState((s) => ({ maskBags: { ...s.maskBags, [id]: { ...bag(), ...patch } } })),
        commit: (label) => void rig.develop.getState().commitEdit(label),
      }),
      [held],
    );
    return e(MaskContext.Provider, { value: scope }, children);
  };
  return { Provider, bag };
}

/** A FloatFrame of w×h pixels from an RGB function, alpha 1. */
export function frameOf(w: number, h: number, rgb: (x: number, y: number) => [number, number, number]): FloatFrame {
  const data = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...rgb(x, y), 1], (y * w + x) * 4);
  return { data, width: w, height: h, space: { encoding: "linear", primaries: "rec2020" }, point: "scene" };
}
