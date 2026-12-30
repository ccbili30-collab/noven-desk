import { useLayoutEffect, useMemo, useReducer } from 'react'
import { saved, stash } from './memory.ts'

// The first seven positions are also the cover choices saved by earlier versions.
export const covers = [
  'first-afternoon.png', 'lake-at-dawn.jpg', 'themes/world/sky-04-1.webp',
  'themes/art/art-14-2-01.webp', 'themes/world/sky-terraces.webp',
  'themes/art/art-14-2-04.webp', 'cat-on-goose.webp',
  'themes/free/art-17-2-01.webp', 'themes/game/art-09-2-02.webp', 'themes/char/art-03-2-07.webp',
  'themes/art/art-15-2-03.webp', 'themes/world/art-08-2-01.webp', 'themes/world/sea-map.webp',
  'themes/char/art-01-2-01.webp', 'themes/world/art-05-2-01.webp', 'themes/world/art-08-2-03.webp',
  'themes/char/art-03-2-04.webp', 'themes/char/art-03-2-06.webp',
]

/** Allocate the least used illustrations only to projects without a saved choice.
 * Reserve the covers of offline projects before assigning any new ones. */
export function planCovers(ids: readonly string[], read: (id: string) => string, origins?: ReadonlyMap<string,string>) {
  const counts = covers.map(() => 0)
  const byId = new Map<string, number>()
  const inherited: string[] = []
  const fresh: string[] = []
  for (const id of ids) {
    const own = read(id)
    const origin = !own && origins?.get(id)
    const prior = origin ? read(origin) : own
    const index = Number(prior)
    if (prior === '' || !Number.isInteger(index) || !covers[index]) {
      fresh.push(id)
      continue
    }
    if (origin) inherited.push(id)
    byId.set(id, index)
    counts[index]!++
  }
  for (const id of fresh) {
    const next = counts.indexOf(Math.min(...counts))
    byId.set(id, next)
    counts[next]!++
  }
  return { byId, fresh: fresh.concat(inherited) }
}

/** Use the full saved order so filters and section changes cannot reassign artwork. */
export function useShelfCovers(ids: readonly string[], origins?: ReadonlyMap<string,string>) {
  const [revision, refreshCovers] = useReducer((value:number) => value + 1, 0)
  const plan = useMemo(() => planCovers(ids, id => saved('noven.cover.' + id), origins), [ids, revision, origins])
  useLayoutEffect(() => {
    for (const id of plan.fresh) stash('noven.cover.' + id, String(plan.byId.get(id)))
  }, [plan])
  return { covers: plan.byId, refreshCovers }
}
