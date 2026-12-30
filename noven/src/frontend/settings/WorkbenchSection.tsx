import type { PropsStore } from 'noven-store'
/** Global workbench preferences hosted by the existing settings modal. */
import { Switch } from '../ui/primitives.tsx'
import type { createNovenWorkbenchStore } from '../workbench.ts'

/** Props supplied by the settings section and the shared workbench store. */
export type WorkbenchSectionProps = { readonly t: import('../locales.ts').ShellT }
  & PropsStore<ReturnType<typeof createNovenWorkbenchStore>>

/**
 * Edit the same preferences consumed by editors and canvas restoration.
 * @param props - Locale and the application-wide workbench store.
 * @returns The workbench settings section.
 */
export function WorkbenchSection({ useStore, actions, t }: WorkbenchSectionProps) {
  const autoSave = useStore(state => state.autoSave)
  const restoreCanvas = useStore(state => state.restoreCanvas)
  const lineNumbers = useStore(state => state.lineNumbers)
  return (
    <div className="nv-appearance">
      <section className="nv-mset-section" aria-label={t('workbench.settings.group')}>
        <div className="nv-mset-card">
          <div className="nv-mset-field">
            <div className="nv-mset-row-text">
              <span className="nv-mset-label">{t('workbench.settings.autoSave')}</span>
              <span className="nv-mset-sub">{t('workbench.settings.autoSave.hint')}</span>
            </div>
            <Switch checked={autoSave} label={t('workbench.settings.autoSave')} onChange={actions.setAutoSave} />
          </div>
          <div className="nv-mset-field">
            <div className="nv-mset-row-text">
              <span className="nv-mset-label">{t('workbench.settings.restoreCanvas')}</span>
              <span className="nv-mset-sub">{t('workbench.settings.restoreCanvas.hint')}</span>
            </div>
            <Switch checked={restoreCanvas} label={t('workbench.settings.restoreCanvas')} onChange={actions.setRestoreCanvas} />
          </div>
          <div className="nv-mset-field">
            <div className="nv-mset-row-text">
              <span className="nv-mset-label">{t('workbench.settings.lineNumbers')}</span>
              <span className="nv-mset-sub">{t('workbench.settings.lineNumbers.hint')}</span>
            </div>
            <Switch checked={lineNumbers} label={t('workbench.settings.lineNumbers')} onChange={actions.setLineNumbers} />
          </div>
        </div>
      </section>
    </div>
  )
}
