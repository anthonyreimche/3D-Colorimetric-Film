// 3D Colorimetric Film, a Safelight extension. GPL-3.0-or-later. See LICENSE.

// Preferences ▸ Extensions ▸ 3D Colorimetric Film.

import type { SettingsContribution } from "./safelight";
import { TRANSFORM_NAME } from "./transform";

export const SLIDER_LABELS = "sliderLabels";

/** Core's Slider gives its label a fixed 80 px column; the short names fit it at
 *  Larger text too, and the full names may wrap there. */
export type SliderLabels = "short" | "full";

// Core titles a section without one by the extension's id.
export const FILM_SETTINGS: SettingsContribution = {
  title: TRANSFORM_NAME,
  order: 100,
  keywords: ["sliders", "labels", "display transform", "tone mapper"],
  fields: [
    {
      key: SLIDER_LABELS,
      label: "Slider labels",
      hint: "The full names may wrap onto two lines.",
      type: "select",
      default: "short",
      options: [
        { value: "short", label: "Short (Peak, Shoulder)" },
        { value: "full", label: "Full (Peak luminance, Shoulder power)" },
      ],
    },
  ],
};
