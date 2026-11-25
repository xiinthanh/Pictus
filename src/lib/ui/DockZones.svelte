<script lang="ts">
  import { app } from '$lib/state/app.svelte';
  import {
    dockAt,
    EDGE_ZONE_PX,
    floatGrab,
    floatPositionAt,
    isPastDragThreshold,
    type ToolbarDock,
    type ToolbarDragStart,
    type ToolbarGrab,
  } from './toolbarLayout';

  let {
    area,
    start,
    lastFloatHeight,
    onend,
  }: { area: HTMLElement; start: ToolbarDragStart; lastFloatHeight: number; onend: () => void } = $props();

  const EDGES: readonly ToolbarDock[] = ['left', 'right', 'top', 'bottom'];

  /** Null until the pointer moves past the drag threshold, so a plain click or double-click changes nothing. */
  let drag = $state<{
    dock: ToolbarDock;
    ghostX: number;
    ghostY: number;
    ghost: ToolbarGrab;
    float: { x: number; y: number };
  } | null>(null);

  function onpointermove(e: PointerEvent) {
    if (e.pointerId !== start.pointerId) return;
    if (!drag && !isPastDragThreshold(start, e.clientX, e.clientY)) return;
    const rect = area.getBoundingClientRect();
    const dock = dockAt(e.clientX, e.clientY, rect, app.toolbar.dock);
    const asFloat = floatGrab(start, app.toolbar.isCompact, lastFloatHeight);
    // Near an edge the ghost keeps the toolbar's current shape; in the middle it previews the floating one.
    const ghost: ToolbarGrab = dock === 'float' ? asFloat : start;
    drag = {
      dock,
      // The ghost is not clamped: a full-width bar would otherwise be stuck at the left edge.
      ghostX: e.clientX - ghost.offsetX - rect.left,
      ghostY: e.clientY - ghost.offsetY - rect.top,
      ghost,
      float: floatPositionAt(e.clientX, e.clientY, asFloat, rect),
    };
  }

  function onpointerup(e: PointerEvent) {
    if (e.pointerId !== start.pointerId) return;
    if (drag) {
      const isFloat = drag.dock === 'float';
      app.setToolbar({
        ...app.toolbar,
        dock: drag.dock,
        floatX: isFloat ? drag.float.x : app.toolbar.floatX,
        floatY: isFloat ? drag.float.y : app.toolbar.floatY,
      });
    }
    onend();
  }
</script>

<svelte:window
  {onpointermove}
  {onpointerup}
  onpointercancel={(e) => {
    if (e.pointerId === start.pointerId) onend();
  }}
  onblur={onend}
/>

<div class="overlay" class:dragging={drag} style:--zone="{EDGE_ZONE_PX}px" aria-hidden="true">
  {#if drag}
    {#each EDGES as edge (edge)}
      <div class="zone {edge}" class:hot={drag.dock === edge}></div>
    {/each}
    <div
      class="ghost"
      class:hot={drag.dock === 'float'}
      style:left="{drag.ghostX}px"
      style:top="{drag.ghostY}px"
      style:width="{drag.ghost.width}px"
      style:height="{drag.ghost.height}px"
    ></div>
  {/if}
</div>

<style>
  .overlay {
    position: absolute;
    inset: 0;
    z-index: 30;
    overflow: hidden;
  }
  .overlay.dragging {
    cursor: grabbing;
  }
  .zone {
    position: absolute;
    background: rgba(79, 140, 255, 0.08);
    border: 1px dashed rgba(79, 140, 255, 0.4);
  }
  .zone.hot {
    background: rgba(79, 140, 255, 0.3);
    border-color: var(--accent);
  }
  .left {
    left: 0;
    top: 0;
    bottom: 0;
    width: var(--zone);
  }
  .right {
    right: 0;
    top: 0;
    bottom: 0;
    width: var(--zone);
  }
  .top {
    top: 0;
    left: 0;
    right: 0;
    height: var(--zone);
  }
  .bottom {
    bottom: 0;
    left: 0;
    right: 0;
    height: var(--zone);
  }
  .ghost {
    position: absolute;
    border: 2px dashed rgba(79, 140, 255, 0.5);
    border-radius: 8px;
  }
  .ghost.hot {
    border-color: var(--accent);
    background: rgba(79, 140, 255, 0.12);
  }
</style>
