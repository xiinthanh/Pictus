// Where the toolbar sits and how it is saved in localStorage. Plain TypeScript
// with no Svelte or browser APIs, so the parsing and geometry run under vitest.

export type ToolbarDock = 'left' | 'right' | 'top' | 'bottom' | 'float';

export interface ToolbarPrefs {
  dock: ToolbarDock;
  /** Top-left corner while floating, in px from the top-left of the work area. */
  floatX: number;
  floatY: number;
  isCompact: boolean;
}

export interface AreaRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where a drag on the toolbar grip began, in window px. */
export interface ToolbarDragStart {
  x: number;
  y: number;
  /** Pointer position inside the toolbar, so the toolbar keeps its place under the pointer. */
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  /** The toolbar was a horizontal bar (top or bottom dock) when the drag began. */
  isHorizontal: boolean;
  /** Pointer position from the top of the grip button. */
  gripY: number;
  /** The pointer that pressed the grip; other fingers or pens must not move or drop the toolbar. */
  pointerId: number;
}

/** Where the pointer holds the toolbar during a drag and the toolbar's size, for the drop preview. */
export interface ToolbarGrab {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

export const TOOLBAR_PREFS_KEY = 'pictus.toolbar';
export const DEFAULT_TOOLBAR_PREFS: Readonly<ToolbarPrefs> = { dock: 'top', floatX: 16, floatY: 16, isCompact: false };

/** How close (px) the pointer must be to an edge of the work area to dock there. */
export const EDGE_ZONE_PX = 56;
/** How far (px) the pointer must move before a press on the grip becomes a drag, so a double-click is not a drag. */
export const DRAG_THRESHOLD_PX = 4;

// The floating toolbar is always vertical. These match the `nav` rules in Toolbar.svelte (width,
// compact width, and border + top padding above the grip); change both together.
export const FLOAT_WIDTH_PX = 92;
export const FLOAT_COMPACT_WIDTH_PX = 56;
export const FLOAT_GRIP_TOP_PX = 9;
/** Rough height of the vertical toolbar, for the drop preview before it has floated this session. */
export const FLOAT_PREVIEW_HEIGHT_PX = 420;

const DOCKS: readonly ToolbarDock[] = ['left', 'right', 'top', 'bottom', 'float'];

function isDock(v: unknown): v is ToolbarDock {
  return DOCKS.some((d) => d === v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A saved coordinate, or the fallback if it is not a finite number. Negative values become 0. */
function coordinate(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : fallback;
}

/** Saved prefs, with missing or invalid fields at their defaults. Throws on malformed JSON. */
export function parseToolbarPrefs(json: string | null): ToolbarPrefs {
  const parsed: unknown = JSON.parse(json ?? '{}');
  const saved = isRecord(parsed) ? parsed : {};
  return {
    dock: isDock(saved.dock) ? saved.dock : DEFAULT_TOOLBAR_PREFS.dock,
    // A large position is kept: it is clamped when shown, so it comes back when the window grows again.
    floatX: coordinate(saved.floatX, DEFAULT_TOOLBAR_PREFS.floatX),
    floatY: coordinate(saved.floatY, DEFAULT_TOOLBAR_PREFS.floatY),
    isCompact: saved.isCompact === true,
  };
}

/**
 * The edge the pointer is within EDGE_ZONE_PX of (the closest one in a corner), or 'float' in the
 * middle. While the pointer is still in the zone of `current`, that edge wins: the grip sits in a
 * corner, so a small slip would otherwise snap the toolbar to the neighbouring edge.
 */
export function dockAt(x: number, y: number, area: AreaRect, current?: ToolbarDock): ToolbarDock {
  // Distances are negative outside the area, so a pointer outside snaps to the edge it left by.
  const distances: [ToolbarDock, number][] = [
    ['left', x - area.left],
    ['right', area.left + area.width - x],
    ['top', y - area.top],
    ['bottom', area.top + area.height - y],
  ];
  const kept = distances.find(([edge, distance]) => edge === current && distance <= EDGE_ZONE_PX);
  if (kept) return kept[0];
  const [edge, distance] = distances.reduce((best, d) => (d[1] < best[1] ? d : best));
  return distance <= EDGE_ZONE_PX ? edge : 'float';
}

/** Moves the top-left corner of a w×h box so the box stays inside an areaW×areaH area; a box too big sits at 0. */
export function clampToArea(
  x: number,
  y: number,
  size: { w: number; h: number },
  area: { w: number; h: number },
): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(x, area.w - size.w)),
    y: Math.max(0, Math.min(y, area.h - size.h)),
  };
}

/** True once the pointer has moved more than DRAG_THRESHOLD_PX from where the grip was pressed. */
export function isPastDragThreshold(start: { x: number; y: number }, x: number, y: number): boolean {
  return Math.hypot(x - start.x, y - start.y) > DRAG_THRESHOLD_PX;
}

/**
 * The grab for dropping the toolbar as a floating one. A vertical toolbar floats at the size it has,
 * but a top/bottom bar becomes the vertical toolbar, so the preview takes that size and the pointer
 * moves to the grip at its top. `lastFloatHeight` is the floating toolbar's last measured height (0 if unknown).
 */
export function floatGrab(start: ToolbarDragStart, isCompact: boolean, lastFloatHeight: number): ToolbarGrab {
  if (!start.isHorizontal) {
    return { offsetX: start.offsetX, offsetY: start.offsetY, width: start.width, height: start.height };
  }
  const width = isCompact ? FLOAT_COMPACT_WIDTH_PX : FLOAT_WIDTH_PX;
  return {
    offsetX: width / 2,
    offsetY: FLOAT_GRIP_TOP_PX + start.gripY,
    width,
    height: lastFloatHeight > 0 ? lastFloatHeight : FLOAT_PREVIEW_HEIGHT_PX,
  };
}

/** Floating position (relative to the area, never negative) that keeps the grab point under the pointer. */
export function floatPositionAt(
  x: number,
  y: number,
  grab: { offsetX: number; offsetY: number },
  area: AreaRect,
): { x: number; y: number } {
  return {
    x: Math.max(0, x - grab.offsetX - area.left),
    y: Math.max(0, y - grab.offsetY - area.top),
  };
}
