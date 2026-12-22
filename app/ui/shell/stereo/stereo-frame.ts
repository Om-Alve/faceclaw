/**
 * The measure every Stereo view (dashboard-settings.ts InterfaceStyle) is laid
 * out by. The views are drawn for a 640x480 lens and centred on the wearer's
 * window band, so the Display mode setting moves them as it moves windows; a
 * shorter or narrower lens (RayNeo iO's 540x220) scales them down.
 */
import { screenHeight, screenWidth } from "../../../graphics/screen-size";
import { minWindowHeight, minWindowTop } from "../geometry";

/** The lens the designs' distances are for. */
const DESIGN_WIDTH = 640;
/** The least height the designs fit at full size: the wheel's, with two items each side of the selected one. */
const DESIGN_MIN_HEIGHT = 368;

export type StereoFrame = {
  width: number;
  height: number;
  /** The row the views are centred on. */
  centerY: number;
  /** Lens pixels per design pixel, at most 1. */
  scale: number;
};

export function stereoFrame(): StereoFrame {
  const width = screenWidth(), height = screenHeight();
  return {
    width,
    height,
    centerY: Math.round(minWindowTop() + minWindowHeight() / 2),
    scale: Math.min(1, width / DESIGN_WIDTH, height / DESIGN_MIN_HEIGHT),
  };
}

/** A design x, scaled about the lens's centre line. */
export function frameX(frame: StereoFrame, designX: number): number {
  return Math.round(frame.width / 2 + (designX - DESIGN_WIDTH / 2) * (frame.width / DESIGN_WIDTH));
}

/** A design distance in lens pixels. */
export function framePx(frame: StereoFrame, designPx: number): number {
  return Math.round(designPx * frame.scale);
}
