/**
 * The gallery's stylesheet, injected once per document load. The plugin
 * bundle carries no CSS module pipeline, so the styles ship as one scoped
 * `<style>` element with `noven-wb-` class names and neutral translucent
 * surfaces that sit on either theme.
 * @module noven-workbench/client/style
 */

const CSS = `
.noven-wb-sidebar { display: flex; flex-direction: column; gap: 6px; height: 100%; min-height: 0; padding: 8px 6px; overflow-y: auto; }
.noven-wb-sidebar-heading { display: flex; align-items: center; justify-content: space-between; font-size: 12px; opacity: .8; padding: 0 2px; flex: none; }

.noven-wb-tree { display: flex; flex-direction: column; gap: 1px; }
.noven-wb-tree-row { display: flex; align-items: center; gap: 5px; width: 100%; border: 0; border-radius: 5px; padding: 2px 6px 2px 7px; background: transparent; color: inherit; cursor: pointer; text-align: left; font-size: 12px; }
.noven-wb-tree-row:hover { background: var(--nv-hover); }
.noven-wb-tree-file[data-selected='true'] { background: var(--nv-accent-soft); }
.noven-wb-tree-chevron { display: inline-flex; flex:none; width:var(--nv-icon); transition:transform var(--nv-dur-micro) var(--nv-ease-out); }
.noven-wb-tree-chevron[data-open='true'] { transform: rotate(90deg); }
.noven-wb-tree-pending, .noven-wb-tree-failed { font-size: 12px; opacity: .6; }
.noven-wb-tree-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.noven-wb-exhibition { display: flex; flex-direction: column; gap: 12px; }
.noven-wb-exhibition > header { display: flex; align-items: baseline; gap: 8px; }
.noven-wb-exhibition > header span { font-size: 14px; font-weight: 600; }
.noven-wb-exhibition > header small { font-size: 12px; opacity: .65; }
.noven-wb-exhibition h2 { font-size: 12px; font-weight: 600; opacity: .7; margin: 0 0 6px; }
.noven-wb-exhibition section { display: flex; flex-direction: column; }
.noven-wb-exhibition-hero { position: relative; border: 1px solid var(--nv-divider); border-radius: 10px; overflow: hidden; cursor: zoom-in; padding: 0; background: var(--nv-hover); max-width: 560px; }
.noven-wb-exhibition-hero img { width: 100%; max-height: 320px; object-fit: cover; display: block; }
.noven-wb-exhibition-hero strong { position: absolute; left: 8px; bottom: 6px; font-size: 12px; background: color-mix(in srgb, var(--nv-inverse-surface) 70%, transparent); color: var(--nv-inverse-text); border-radius: 5px; padding: 2px 8px; }
.noven-wb-exhibition-groups { display: flex; flex-wrap: wrap; gap: 6px; }
.noven-wb-exhibition-groups span { border: 1px solid var(--nv-divider); border-radius: 999px; padding: 3px 12px; font-size: 12px; }
.noven-wb-exhibition-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
.noven-wb-exhibition-cards button { display: flex; flex-direction: column; gap: 3px; align-items: stretch; border: 1px solid var(--nv-divider); border-radius: 8px; padding: 6px; background: transparent; color: inherit; cursor: pointer; text-align: left; }
.noven-wb-exhibition-cards button:hover { border-color: var(--nv-secondary-text); }
.noven-wb-exhibition-cards img { width: 100%; aspect-ratio: 4/3; object-fit: cover; border-radius: 5px; }
.noven-wb-exhibition-cards strong { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.noven-wb-exhibition-cards small { font-size: 10px; opacity: .6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.noven-wb-stage-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 48px 0; opacity: .7; }
.noven-wb-stage-empty h1 { font-size: 16px; margin: 0; }
.noven-wb-stage-empty p { font-size: 12px; margin: 0; }
.noven-wb-chips { display: flex; flex-wrap: wrap; gap: 4px; flex: none; }
.noven-wb-chip { border: 1px solid var(--nv-divider); border-radius: 999px; padding: 2px 10px; font-size: 12px; background: transparent; color: inherit; cursor: pointer; }
.noven-wb-chip[data-active='true'] { background: color-mix(in srgb, var(--nv-secondary-text) 25%, transparent); border-color: var(--nv-secondary-text); }
.noven-wb-toolbar { display: flex; align-items: center; gap: 6px; flex: none; flex-wrap: wrap; }
.noven-wb-btn { border: 1px solid var(--nv-divider); border-radius: 6px; padding: 2px 10px; font-size: 12px; background: transparent; color: inherit; cursor: pointer; }
.noven-wb-btn[data-active='true'] { background: color-mix(in srgb, var(--nv-secondary-text) 25%, transparent); }
.noven-wb-note { font-size: 12px; opacity: .75; }
.noven-wb-error { font-size: 12px; color: var(--nv-danger); }
.noven-wb-retry { border: 1px solid var(--nv-divider); border-radius: 6px; padding: 2px 12px; font-size: 12px; background: transparent; color: inherit; cursor: pointer; }
.noven-wb-retry:hover { background: var(--nv-hover); }
.noven-wb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; align-content: start; }
.noven-wb-thumb { position: relative; aspect-ratio: 1; border-radius: 8px; overflow: hidden; border: 1px solid var(--nv-divider); background: var(--nv-hover); cursor: zoom-in; padding: 0; }
.noven-wb-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.noven-wb-thumb[data-pinned='true']::after { content: '★'; position: absolute; top: 2px; right: 5px; font-size: 11px; color: var(--nv-warn); text-shadow: 0 0 3px var(--dsw-alias-bg-mask-photo); }
.noven-wb-stage { display: flex; flex-direction: column; gap: 8px; height: 100%; min-height: 0; padding: 12px; }
.noven-wb-figure { position: relative; align-self: flex-start; max-width: 100%; margin: 0; }
.noven-wb-figure img { max-width: 100%; max-height: 62vh; display: block; border-radius: 6px; }
.noven-wb-overlay { position: absolute; inset: 0; }
.noven-wb-overlay[data-mode='annotate'] { cursor: crosshair; }
.noven-wb-overlay[data-mode='pick'] { cursor: crosshair; }
.noven-wb-anno { position: absolute; border: 1.5px solid var(--nv-accent); background: var(--nv-accent-soft); border-radius: 2px; }
.noven-wb-anno[data-selected='true'] { border-color: var(--nv-warn); background: var(--nv-warn-soft); }
.noven-wb-anno-label { position: absolute; top: 100%; left: 0; font-size: 11px; line-height: 1.3; background: color-mix(in srgb, var(--nv-inverse-surface) 75%, transparent); color: var(--nv-inverse-text); border-radius: 4px; padding: 2px 6px; max-width: 240px; white-space: normal; }
.noven-wb-editor { position: absolute; z-index: 2; display: flex; flex-direction: column; gap: 4px; background: var(--nv-surface); color: var(--nv-primary-text); border-radius: 8px; padding: 8px; width: 220px; box-shadow: 0 4px 16px var(--dsw-alias-bg-mask-3); }
.noven-wb-editor textarea { resize: vertical; min-height: 44px; font: inherit; font-size: 12px; border-radius: 4px; border: 1px solid var(--nv-divider); background: var(--nv-hover); color: inherit; padding: 4px; }
.noven-wb-editor-row { display: flex; gap: 6px; justify-content: flex-end; }
.noven-wb-swatch-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: none; }
.noven-wb-swatch { width: 40px; height: 40px; border-radius: 8px; border: 1px solid var(--nv-divider); }
.noven-wb-swatch code { font-size: 13px; }
.noven-wb-recent { display: flex; gap: 4px; align-items: center; }
.noven-wb-recent-dot { width: 16px; height: 16px; border-radius: 4px; border: 1px solid var(--nv-divider); padding: 0; cursor: pointer; }
.noven-wb-anno-list { display: flex; flex-direction: column; gap: 4px; overflow-y: auto; min-height: 0; flex: 1; }
.noven-wb-anno-item { display: flex; align-items: baseline; gap: 6px; font-size: 12px; border: 1px solid var(--nv-divider); border-radius: 6px; padding: 4px 8px; }
.noven-wb-anno-item span { flex: 1; overflow-wrap: anywhere; }
.noven-wb-anno-item button { flex: none; }

/* Work-mode stage (06b/06c/06d): the overlay canvas taking the window's
   right share. White surface, hairline chrome, pill segment, mint selection —
   the same token language as noven-shell's pages. */
.noven-stage-main { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; position: relative; }
.noven-stage-topbar { display: flex; align-items: center; gap: 10px; padding: 7px 16px; flex: none; border-bottom: 0.5px solid var(--nv-divider); }
.noven-stage-crumbs { display: flex; align-items: center; gap: 2px; min-width: 0; flex: 1; overflow: hidden; }
.noven-stage-crumb { border: 0; background: transparent; color: var(--nv-secondary-text, inherit); font-size: 12.5px; padding: 3px 6px; border-radius: 6px; cursor: pointer; white-space: nowrap; max-width: 160px; overflow: hidden; text-overflow: ellipsis; flex: none; }
.noven-stage-crumb-pair { display: inline-flex; align-items: center; gap: 2px; min-width: 0; }
.noven-stage-crumb:hover { color: var(--nv-primary-text); background: var(--nv-hover); }
.noven-stage-crumb-dir { color: var(--nv-secondary-text); cursor: default; }
.noven-stage-crumb-tail { display: inline-flex; align-items: center; gap: 5px; color: var(--nv-primary-text); font-weight: 500; border: 0.5px solid var(--nv-divider); border-radius: 999px; padding: 3px 12px; }
.noven-stage-crumb-tail:hover { border-color: var(--nv-secondary-text); background: transparent; }
.noven-stage-sep { color: var(--nv-secondary-text); font-size: 12px; opacity: .55; }
.noven-stage-card-chip { border: 0.5px solid var(--nv-divider); border-radius: 999px; padding: 3px 12px; font-size: 12px; background: var(--nv-surface, transparent); color: var(--nv-primary-text, inherit); cursor: pointer; white-space: nowrap; flex: none; }
.noven-stage-card-chip:hover { border-color: var(--nv-secondary-text); }
.noven-stage-segment { display: flex; gap: 2px; flex: none; }
.noven-stage-segment button { border: 0; background: transparent; color: var(--nv-secondary-text); font-size: 12.5px; padding: 4px 14px; border-radius: 999px; cursor: pointer; }
.noven-stage-segment button:hover { color: var(--nv-primary-text); }
.noven-stage-segment button[data-active='true'] { background: var(--nv-primary-text); color: var(--nv-surface); }
.noven-stage-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.noven-stage-iconbtn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--nv-secondary-text); cursor: pointer; }
.noven-stage-iconbtn:hover { background: var(--nv-hover); color: var(--nv-primary-text); }
.noven-stage-iconbtn[data-active='true'] { color: var(--nv-accent-deep); background: var(--nv-accent-soft); }
.noven-stage-canvas { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; padding: 14px 18px; }
.noven-stage-canvas[data-bleed] { padding: 0; }
.noven-stage-tree-pop { position: absolute; top: 42px; left: 14px; z-index: 8; width: 252px; max-height: min(72%, 480px); display: flex; flex-direction: column; border: 0.5px solid var(--nv-divider); border-radius: 14px; background: var(--nv-surface); box-shadow: 0 12px 36px var(--dsw-alias-bg-mask-2); overflow: hidden; }
.noven-stage-tree-tools { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 0.5px solid var(--nv-divider); flex: none; }
.noven-stage-tree-tools input { flex: 1; min-width: 0; border: 0.5px solid var(--nv-divider); border-radius: 999px; padding: 5px 12px; font-size: 12px; background: var(--nv-surface); color: var(--nv-primary-text); outline: none; }
.noven-stage-tree-tools input::placeholder { color: var(--nv-secondary-text); }
.noven-stage-tree-scroll { overflow-y: auto; padding: 6px; min-height: 0; }
.noven-stage-main .noven-wb-tree-row { gap: var(--nv-tool-gap); height: var(--nv-row-height); padding:0 var(--nv-tool-edge); border-radius: var(--nv-corner-inline); font:var(--nv-label); color: var(--nv-primary-text); }
.noven-stage-main .noven-wb-tree-row:hover { background: var(--nv-hover); }
.noven-stage-main .noven-wb-tree-file[data-selected='true'] { background: var(--nv-accent-soft); color: var(--nv-accent-deep); }
.noven-stage-main .noven-wb-tree-label { flex: 1; }
.noven-wb-tree-glyph { display: inline-flex; align-items: center; justify-content: center; width: var(--nv-icon); height: var(--nv-icon); color: var(--nv-secondary-text); flex: none; }
.noven-stage-main .noven-wb-tree-file[data-selected='true'] .noven-wb-tree-glyph { color: var(--nv-accent-deep); }
.noven-stage-main .noven-wb-tree-chevron { color: var(--nv-secondary-text); }
.noven-stage-main .noven-wb-tree-dir { color: var(--nv-primary-text); }
.noven-stage-tree-status { padding: 6px 12px; font-size: 11px; color: var(--nv-secondary-text); }
.noven-stage-tree-status[data-tone="warn"] { color: var(--nv-warn); }
.noven-stage-tree-rec { display: flex; align-items: center; justify-content: space-between; gap: 6px; width: 100%; flex: none; border: 0; border-bottom: 0.5px solid var(--nv-divider); background: transparent; padding: 9px 12px; font-size: 12.5px; font-weight: 600; color: var(--nv-primary-text); cursor: pointer; text-align: left; }
.noven-stage-tree-rec:hover { background: var(--nv-hover); }
.noven-stage-tree-rec-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.noven-stage-tree-count { margin-left: auto; flex: none; font-size: 11px; color: var(--nv-secondary-text); }
.noven-stage-all { margin-top: 2px; color: var(--nv-secondary-text); }
/* The canvas's mid row: the stage body plus, while the tree is pinned
   (06d), the narrow tree column docked at the canvas's right edge. */
.noven-stage-mid { display: flex; flex: 1; min-height: 0; min-width: 0; }
.noven-stage-mid > .noven-stage-canvas { flex: 1; min-width: 0; }
.noven-stage-treepin { flex: none; width: min(228px, 30%); min-width: 160px; display: flex; flex-direction: column; min-height: 0; border-left: 0.5px solid var(--nv-divider); background: var(--nv-surface, transparent); }
.noven-stage-treepin-head { display: flex; align-items: center; gap: 8px; padding: 9px 10px 8px 12px; flex: none; }
.noven-stage-treepin-titles { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; border: 0; background: transparent; padding: 0; cursor: pointer; text-align: left; font: inherit; border-radius: 6px; }
.noven-stage-treepin-titles:hover strong { color: var(--nv-accent-deep); }
.noven-stage-treepin-titles .noven-wb-tree-chevron { margin-left: 5px; }
.noven-stage-treepin-titles strong { font-size: 12.5px; font-weight: 600; color: var(--nv-primary-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.noven-stage-treepin-titles small { font-size: 10.5px; color: var(--nv-secondary-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.noven-stage-tree-pinbtn { width: 24px; height: 24px; flex: none; }
.noven-stage-tree-pinbtn[data-active='true'] { color: var(--nv-accent-deep); background: var(--nv-accent-soft); }
.noven-stage-treepin .noven-stage-tree-scroll { flex: 1; }
.noven-stage-files { overflow-y: auto; min-height: 0; }
.noven-wb-html { display: block; width: 100%; height: 100%; border: 0; background: transparent; }
.noven-wb-present-list { display: flex; flex-direction: column; gap: 10px; padding: 8px 0; }
.noven-wb-present { border: 0.5px solid var(--nv-divider); border-radius: 10px; overflow: hidden; }
.noven-wb-present-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 12px; border-bottom: 0.5px solid var(--nv-divider); }
.noven-wb-present-title { font-size: 12px; font-weight: 500; }
.noven-wb-present-open { font-size: 11px; padding: 2px 10px; border: 1px solid var(--nv-divider); border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
.noven-wb-present-frame [data-program="run"] { height: min(420px, 54vh); }
.noven-wb-present-frame [data-program="idle"] .nv-fp-center { display: none; }
.noven-wb-present-frame .nv-fp-bar { border-bottom: none; }
.noven-wb-present-frame { display: block; width: 100%; border: 0; background: var(--nv-hover); }
`

let injected = false

/**
 * Append the gallery stylesheet to the document head, once.
 * The flag is only a fast path: the DOM itself decides — a module-surviving
 * reload (HMR, plugin recycle) can leave `injected` true with the tag gone,
 * and checking the document is what makes re-entry self-healing.
 */
export function injectGalleryStyles(): void {
  if (typeof document === 'undefined') return
  if (injected && document.querySelector('style[data-noven-workbench]') !== null) return
  injected = true
  const element = document.createElement('style')
  element.dataset.novenWorkbench = ''
  element.textContent = CSS
  document.head.append(element)
}
