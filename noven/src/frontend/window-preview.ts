/** Only the creation window embedded by the running host uses the trial library. */
export function inTrialWindow(): boolean {
  return document.documentElement.hasAttribute('data-window-preview')
}
