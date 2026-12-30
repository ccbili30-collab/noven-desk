import { useEffect, useSyncExternalStore, Fragment } from 'react'
import { createPortal } from 'react-dom'
import { glyph } from '../ui/primitives.tsx'
import { ActionButton } from '../ui/Actions.tsx'
import { leaf, trashBatchLimit } from 'noven-ledger/workspace-model'
import { fmt, type ShellT } from '../locales.ts'
import { dropLabelStyle } from './folder-target.ts'
import { beginLift } from './pointer-lift.ts'
import { spatialPhysics, entityTrashEntries, exceedsTrashLimit, type SpatialBody } from './spatial-physics.ts'

function beginParkedDrag(e: React.PointerEvent, body: SpatialBody): void {
  if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('button')) return
  e.stopPropagation()
  beginLift(e, { parked: body.bodyId })
}

const subscribe = (fn: () => void) => spatialPhysics.subscribe(fn)
const snapshot = () => spatialPhysics.getBodies()

/**
 * [设计意图] 一个指针只带一份拖影。树行留在原位，跨窗拎起的贴纸能临时停放并原位收起。
 * 浮层不能参与松手命中，落点说明由实际接收区域给出；换项目不把原项目的内容带过来。
 */
export function SpatialAirPlane({ t, root }: { t: ShellT; root: string }) {
  const bodies = useSyncExternalStore(subscribe, snapshot).filter((body) => body.entity.root === root)
  const active = bodies.length > 0
  useEffect(() => {
    if (!active) return
    const resize = () => spatialPhysics.fitViewport()
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [active])
  if (!active) return null
  return createPortal(
    <div className="nv-air-plane" aria-live="off">
      {bodies.map((body) => {
        const { entity } = body
        const isInhaled = body.inhaledZoneId !== null && body.inhaleAnchor !== undefined
        const hasCover = Boolean(entity.coverUrl)
        const w = isInhaled ? (hasCover ? 76 : 124) : body.w
        const h = isInhaled ? 60 : body.h
        const tx = isInhaled && body.inhaleAnchor ? body.inhaleAnchor.x - w / 2 : body.x
        const ty = isInhaled && body.inhaleAnchor ? body.inhaleAnchor.y - h / 2 : body.y
        const kvRows = entity.kvRows ?? []
        const prose = entity.excerpt || entity.subtitle || ''

        const tree = entity.sourceZoneId === 'tree'
        const bin = body.inhaledZoneId?.endsWith('-trash')
        const tooMany = bin && exceedsTrashLimit(entity)
        const entries = bin ? entityTrashEntries(entity) : entity.entries
        const batch = entries?.length ?? 0
        const text = tooMany
          ? fmt(t, 'spatial.trash.limit', { count: trashBatchLimit })
          : body.dropText || (tree ? entity.label : '')
        const badge = tooMany ? 'alert' : bin ? 'trash' : body.inhaledZoneId === 'draft' ? 'paperclip' : null
        const label =
          bin && batch === 1 && (entity.entries?.length ?? 0) > 1 ? leaf(entries![0]!.path) : entity.label
        const x = body.x + body.grabX,
          y = body.y + body.grabY
        return (
          <Fragment key={body.bodyId}>
            {body.state === 'airborne' && text && (
              <div
                className="nv-drop-label"
                data-zone={body.inhaledZoneId}
                aria-label={text}
                style={dropLabelStyle(window, x, y)}
              >
                {badge && glyph(badge)}
                {!tooMany && batch > 1 && <span className="nv-air-batch">{batch}</span>}
                {(tooMany || !badge || batch < 2) && (
                  <span className="nv-caption">{badge && !tooMany ? label : text}</span>
                )}
              </div>
            )}
            {!tree && (
              <section
                className={`nv-air-sticker${body.state === 'airborne' ? ' is-airborne' : ' is-parked'}${isInhaled ? ' is-inhaled' : ''}${hasCover && !isInhaled ? ' has-full-cover' : ''}`}
                style={{
                  width: `${w}px`,
                  height: `${h}px`,
                  transform: `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`,
                }}
                tabIndex={-1}
                onPointerDown={(e) => beginParkedDrag(e, body)}
              >
                {isInhaled ? (
                  <div className="nv-air-mini">
                    {hasCover ? (
                      <>
                        <img className="nv-air-mini-cover" src={entity.coverUrl} alt="" />
                        <div className="nv-air-scrim" />
                        <span className="nv-air-mini-cap">{entity.label}</span>
                      </>
                    ) : (
                      <>
                        <span className="nv-air-mini-title">{entity.label}</span>
                        {prose && <span className="nv-air-mini-prose">{prose}</span>}
                      </>
                    )}
                  </div>
                ) : (
                  <>
                    <header className="nv-air-head">
                      <span className="nv-air-title">{entity.label}</span>
                      {entity.entries && entity.entries.length > 1 && (
                        <span className="nv-air-batch">{entity.entries.length}</span>
                      )}
                      {body.state === 'parked' && (
                        <ActionButton
                          action="close"
                          className="nv-air-close"
                          label={t('spatial.air.dismiss')}
                          onClick={(e) => {
                            e.stopPropagation()
                            spatialPhysics.dismiss(body.bodyId)
                          }}
                        />
                      )}
                    </header>
                    <div className="nv-air-body">
                      {hasCover ? (
                        <div className="nv-air-cover">
                          <img src={entity.coverUrl} alt="" draggable={false} />
                          <div className="nv-air-scrim" />
                          {prose && <div className="nv-air-sub">{prose}</div>}
                        </div>
                      ) : kvRows.length > 0 ? (
                        <div className="nv-air-kv">
                          {kvRows.slice(0, 4).map((row) => (
                            <div key={row.k} className="nv-air-kv-row">
                              <span className="nv-air-kv-k">{row.k}</span>
                              <span className="nv-air-kv-v">{row.v}</span>
                            </div>
                          ))}
                        </div>
                      ) : prose ? (
                        <div className="nv-air-prose">{prose}</div>
                      ) : (
                        <div className="nv-air-blank" />
                      )}
                    </div>
                  </>
                )}
              </section>
            )}
          </Fragment>
        )
      })}
    </div>,
    document.body,
  )
}
