/**
 * Pure leaf frosted-glass underlay for tall scrolling wormhole panels.
 * Isolates the viewport-capped (<= 100lvh) live blur and full-height static tint
 * inside an empty rounded-corner clip sibling so foreground content trees never
 * create multi-RenderPass rounded-corner surfaces or exceed GPU texture limits.
 */
export function WormholePanelGlass() {
  return (
    <div className="wormhole-panel-glass" aria-hidden="true">
      <span className="wormhole-panel-blur" />
    </div>
  );
}
