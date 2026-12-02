// This file is part of darktable,
// Copyright (C) 2026 darktable developers.
// Libre DT-lab Edition (C) 2026, designed and developed by Christian Bouhon.
//
// darktable is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// darktable is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with darktable.  If not, see <http://www.gnu.org/licenses/>.
//
// The X/Z chroma lock as pure functions of the params. Transcribes
// libre-dt-lab src/iop/3dcf.c (ccb00d1b9) _chroma_balance_from_xz
// (L3175-3188), _chroma_balance_changed (L4074-4122) and _chroma_reset_clicked
// (L4129-4145). The locked strength slider departs from _chroma_x_changed
// (L4036-4053), which binds it to X and derives Z as X / (1 + b) for a negative
// balance: here it is the shared strength, which the favoured axis keeps in both
// directions, as the balance's tooltip says. The lock and the balance are view
// state, not params.

import type { Params } from "../params";

// darktable's CLAMPF (common/math.h): NaN goes to the low bound.
const clampf = (a: number, lo: number, hi: number): number => (a >= lo ? (a <= hi ? a : hi) : lo);

/** The split of a shared strength S between the axes: b >= 0 keeps X = S and
 *  Z = S (1 - b); b < 0 keeps Z = S and X = S (1 + b). This is its inverse. */
export function balanceFromXZ(x: number, z: number): number {
  if (x >= z) return x > 1e-6 ? clampf(1 - z / x, -1, 1) : 0;
  return z > 1e-6 ? clampf(x / z - 1, -1, 1) : 0;
}

/** The shared strength the locked slider shows: the favoured axis's. */
export const strengthOf = (p: Pick<Params, "chroma_x_contrast" | "chroma_z_contrast">): number =>
  Math.max(p.chroma_x_contrast, p.chroma_z_contrast);

type ChromaPatch = Partial<Pick<Params, "chroma_x_contrast" | "chroma_z_contrast" | "chroma_x_pivot" | "chroma_z_pivot">>;

/** While locked: the strength split by the balance, and the Z pivot on the X pivot. */
export function strengthEdit(from: Params, strength: number, balance: number): ChromaPatch {
  const b = clampf(balance, -1, 1);
  return {
    chroma_x_contrast: strength * Math.min(1, 1 + b),
    chroma_z_contrast: strength * Math.min(1, 1 - b),
    chroma_z_pivot: from.chroma_x_pivot,
  };
}

/** The balance slider: the shared strength split anew. */
export const balanceEdit = (from: Params, balance: number): ChromaPatch => strengthEdit(from, strengthOf(from), balance);

/** The reset button by the X pivot and the balance: both axes back to their defaults. */
export const CHROMA_RESET: Required<ChromaPatch> = {
  chroma_x_contrast: 0,
  chroma_z_contrast: 0,
  chroma_x_pivot: 50,
  chroma_z_pivot: 50,
};
