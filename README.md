# 3D Colorimetric Film

A Safelight extension that adds **3D Colorimetric Film**, a display transform
(tone mapper) with all of its sliders, and a panel in Develop to edit it. It
needs Safelight 3.2.11 or later.

It works in CIE XYZ. Luminance goes through a single-stage tone scale (the
ACES 2.0 one, set by a peak luminance), then a contrast curve around a pivot
with its own toe and shoulder and a mid-tones power. Chromaticity rides along
with the new luminance and rolls off toward the spectral locus, the way film
dyes limit saturation, so bright colours drift to white rather than clip.
Highlights can bleach and rotate in hue as they compress, and a detail
recovery puts back the local contrast the tone scale smoothed in them.

Pick it per photo from the display transform menu in Develop's bottom bar,
or as the default in Preferences ▸ Rendering. The panel shows its settings
while the open photo uses it, and a button to switch to it otherwise.

## The panel

- **Curve:** scene exposure from −6 to +4 EV against display output: the tone
  scale alone (faint), with the contrast curve, and with the mid-tones
  (solid), with mid-grey, −3 EV and +2 EV marked on the curve and the
  pivot's level.
- **Tone:** the Contrast rendering (Contrasty, Neutral or Soft) with the
  Auto adjust button beside it, Input exposure, Peak luminance, Contrast,
  Contrast pivot, Shoulder power, Toe power, Mid-tones.
- **Colour:** Colour look (ten looks and Monochrome) with its opacity,
  Vibrance, Chromatic boost, chroma contrast on the CIE X and Z axes, and
  Abney rotation. While the **Lock X and Z** toggle is on, one Chroma contrast
  drives both axes and the X/Z balance splits the strength between them: the
  favoured axis keeps the whole strength, the other is reduced in proportion,
  and the Chroma contrast slider shows that whole strength whichever way the
  balance leans. The balance waits until there is a chroma contrast to split;
  taken to 0 and raised again, the strength splits as before, and undo and
  redo bring back the balance of the step they land on. With the lock off,
  each axis has its own contrast and pivot. The pivots are hidden while
  locked, as in the original: they keep what was set with the lock off, and
  a change made while locked puts the Z pivot on the X pivot. **Reset chroma
  contrast** puts both axes back to their defaults in one step, and the
  balance back to symmetric. The
  monochrome look hides Vibrance, Chromatic boost and Abney rotation: the X
  and Z sliders become warm and cool colour filters, a Green filter takes
  Abney rotation's place, and the reset becomes **Reset filters**.
- **Advanced** (folded until opened): Highlight roll-off, Detail recovery,
  the roll-off's threshold, Gamut knee, Gamut steepness, and the Display
  target whose primaries colours are pulled into (with Rec. 2020 nothing is
  pulled in).

The sliders show short names that fit the panel's label column (Peak,
Shoulder, Boost…); each one's tooltip and history step carry the full name.
Preferences ▸ Extensions ▸ 3D Colorimetric Film ▸ Slider labels shows the
full names instead, which may wrap onto two lines.

Auto adjust's button shows that it is measuring until the measurement lands,
and takes no second click meanwhile. A setting that ends where it started
makes no history step.

Auto adjust measures the scene the transform receives, over what the view
shows, and sets exposure, peak luminance and the pivot from it, then contrast,
toe and shoulder in the chosen rendering. Exposure, peak and pivot come out
the same in all three renderings.

## Languages

From 1.1.0, on Safelight 3.2.11 or newer, the panel, the display transform's name and Preferences ▸ 3D Colorimetric Film follow Safelight's language: English, French, German, Simplified Chinese and Traditional Chinese. The translations are in `locales/`, keyed by the English text. Undo's step names stay in English, because they are saved with the edit, and the display targets keep their standard names.

## Differences from the original module

- **Detail recovery guides its filter with luminance.** The original
  separates the detail with a guided filter that the pixel's colour guides
  (a 3×3 solve over 13 filtered planes); it filters the luminance, so here
  the luminance guides itself, which fits the GPU's four-channel passes. It
  runs as the transform's pre-pass, over the image as it enters the
  transform. On two photos at the default 20% the result stayed within a
  mean ΔE2000 of 0.03–0.05 of the original's (99th percentile 0.31–0.37;
  the recovery itself moves pixels by a mean of 0.10–0.17), and at 100%
  within 0.08–0.15 (99th percentile 0.9–1.2). The filter's radius is the
  original's at full size, max(4, 8 × diagonal / 8848) pixels, scaled to
  the resolution Safelight works at, so Develop, thumbnails and exports
  agree; the original's own preview uses that many pixels of the smaller
  preview instead.
- **Detail recovery switches itself off where the pre-pass can't be
  trusted.** Safelight tells the shader whether the pre-pass result is the
  filter of the image this transform receives (`slTransformPassValid`). On
  a GPU without float render targets the passes run at 8 bits on the
  unedited source, and if a pass fails or the prepass units run out its
  result is stale or missing; in those cases the recovery is skipped and
  the render is the transform without it, so every edit ahead of the
  transform still shows. The original has no such case.
- **Auto adjust measures the whole view.** The original can also anchor
  exposure on a grey point picked on the image; Safelight has no picker for
  extensions, so this uses the original's measurement without a pick.
- **The locked chroma slider is the shared strength.** The original binds it
  to the X axis, so with the balance favouring Z it shows the reduced X and
  sets Z from it, clamping Z at the top of its range and moving the balance.
  Here it is the strength the favoured axis keeps, the same in both
  directions, as the balance describes.
- **The crosshair adjustment** (hovering the image and scrolling to move the
  contrast sliders) is not ported.
- **Chroma contrast is computed exactly.** The original normalizes its
  chroma sigmoid by subtracting two nearly equal 32-bit floats. At a chroma
  contrast of 0% (the default) the sigmoid's gain is held at 0.0001, the
  difference keeps about two significant digits, and bright saturated pixels
  pick up a few percent of noise in a channel. This extension evaluates the
  same function in a form that doesn't cancel, so it renders what the
  original renders at any gain from about 0.1 up, and the noise-free value
  below that.
- **Hues 342° to 359°.** The original's per-hue gamut table is declared with
  360 entries but lists 342, so the last 18 degrees read 0 and the gamut knee
  collapses there. This extension keeps that, as it is what the original
  renders.

## How it's tested

- `npm test`: the TypeScript twin of the shader against the original's own C,
  compiled with gcc from `src/iop/3dcf.c` by `npm run reference` (which
  writes `test/reference/fixtures.json`): the derived context, the tone curve
  and 168 pixels over 94 settings, to 32-bit float precision. The detail
  recovery over a test scene against the original's process() with the
  grey-guided filter, to float precision, and with its colour-guided one,
  within a bound. Auto adjust against the original's on a test scene, the
  X/Z lock, and the panel.
- `npm run test:gpu`: the shader and the detail pre-pass on Safelight's real
  renderer (headless Chromium on SwiftShader) against the twin, over 17
  settings on process versions 2 and 3, and the detail recovery's fallback on a
  context without float render targets. It needs a SafeLight checkout beside this folder, or
  `SAFELIGHT_CORE`.

## Credits and licence

A port of the 3D Colorimetric Film module from Christian Bouhon's
[libre-dt-lab](https://github.com/Christian-Bouhon/libre-dt-lab)
(`src/iop/3dcf.c`, commit ccb00d1b9), © 2026 darktable developers and Libre
DT-lab Edition © 2026 Christian Bouhon. Its tone scale is the ACES 2.0
single-stage tone scale; its gamut roll-off was inspired by Andrea Volpato's
spektrafilm, and its chroma contrast by Ohnishi Yasuo's XYZ sigmoid curve
plug-in.

GPL-3.0-or-later. See [LICENSE](LICENSE).
