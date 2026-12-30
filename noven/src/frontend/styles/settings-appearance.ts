/**
 * 外观设置面板专属样式（AppearanceSection）
 * @module noven-shell/client/styles/settings-appearance
 */
export const SETTINGS_APPEARANCE_CSS = `
.nv-ap-row { display: flex; align-items: center; gap: 24px; padding: 16px 0; border-bottom: .5px solid var(--dsw-alias-border-l2); }
.nv-ap-row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; padding-right: 24px; }
.nv-ap-title { overflow: hidden; text-overflow: ellipsis; font-size: 14px; font-weight: 400; line-height: 22px; color: var(--dsw-alias-label-primary); }
.nv-ap-description { font-size: 12px; font-weight: 400; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.nv-ap-control { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; max-width: 62%; }
.nv-ap-head .nv-ap-title { white-space: nowrap; }
.nv-ap-range-control { display: flex; align-items: center; gap: 12px; width: 240px; }
.nv-ap-range-control input[type='range'] { flex: 1; min-width: 0; accent-color: var(--nv-accent-deep); }
.nv-ap-range-control output { width: 42px; flex: none; text-align: right; color: var(--dsw-alias-label-secondary); font-size: 14px; line-height: 22px; font-variant-numeric: tabular-nums; }
.nv-ap-error { margin: 0; padding: 16px 0; color: var(--nv-danger); font-size: 12px; line-height: 18px; }
.nv-ap-verdicts { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.nv-ap-verdict { font-size: 11.5px; color: var(--nv-secondary-text); }
.nv-ap-verdict[data-ok='ok'] { color: var(--nv-accent-deep); }
.nv-ap-verdict[data-ok='low'] { color: var(--nv-danger); }
.nv-ap-note { font-size: 12px; color: var(--nv-secondary-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
.nv-ap-advanced { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
.nv-accent-row { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 6px 0; }
.nv-accent-row-label { flex: 1; font-size: 14px; color: var(--nv-primary-text); }
.nv-color-input { width: 36px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; cursor: pointer; }
.nv-slider-row { display: flex; flex-direction: column; gap: 6px; padding: 10px 0; border-bottom: .5px solid var(--nv-divider); }
.nv-slider-row:last-child { border-bottom: 0; }
.nv-slider-row-head { display: flex; justify-content: space-between; align-items: baseline; font-size: 14px; color: var(--nv-primary-text); }
.nv-slider-row-val { font-size: 12.5px; font-weight: 600; color: var(--nv-accent-deep); font-variant-numeric: tabular-nums; }
.nv-slider-row input[type='range'] { width: 100%; accent-color: var(--nv-accent-deep); cursor: pointer; }
@media (max-width: 560px) {
.nv-ap-row { align-items: flex-start; flex-direction: column; gap: 10px; }
.nv-ap-row-text { padding-right: 0; }
.nv-ap-control { justify-content: flex-start; max-width: none; width: 100%; }
.nv-ap-range-control { width: 100%; }
}
`
