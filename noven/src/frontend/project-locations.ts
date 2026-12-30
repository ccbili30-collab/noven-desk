import type { RemoteLocation } from '../protocol/studio-shelf.d.ts'

type NamedLocation = { title: string; root: string }

/** Show only the shortest distinguishing part of a duplicate name's real path.
 * The picker and the shelf share the same hint. Actions still use the complete root. */
export function projectLocations(rows: readonly NamedLocation[]) {
  const groups = new Map<string, NamedLocation[]>()
  const result = new Map<string, string>()
  for (const row of rows) {
    const name = row.title.normalize('NFC').toLowerCase()
    const group = groups.get(name) ?? []
    group.push(row)
    groups.set(name, group)
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const paths = group.map(({ root }) => root.split(/[\\/]/).filter(Boolean))
    const last = paths[0]?.at(-1)
    const skip = last && paths.every((parts) => parts.at(-1) === last) ? 1 : 0
    const segments = paths.map((parts) => parts.slice(0, parts.length - skip))
    for (const [index, row] of group.entries()) {
      const parts = segments[index]!
      for (let depth = 1; depth <= parts.length; depth++) {
        const label = parts.slice(-depth).join('/')
        if (segments.some((other, i) => i !== index && other.slice(-depth).join('/') === label)) continue
        result.set(row.root, label)
        break
      }
      if (!result.has(row.root)) result.set(row.root, row.root)
    }
  }
  return result
}

/** Display enough of a path to tell two projects on the same remote computer apart. */
export function remoteFolders(places:readonly RemoteLocation[]){
  const hosts=new Map<string,RemoteLocation[]>()
  const labels=new Map<string,string>()
  for(const place of places){
    const id=place.computer??place.origin??place.key
    const rows=hosts.get(id)??[]
    rows.push(place)
    hosts.set(id,rows)
  }
  for(const group of hosts.values()){
    if(group.length<2)continue
    const hints=projectLocations(group.map(place=>({title:place.title,root:place.directory??''})))
    for(const place of group){
      const hint=place.directory&&hints.get(place.directory)
      if(hint)labels.set(place.key,hint)
    }
  }
  return labels
}

/** Keep the real location independent from the editable name, including for single matches. */
export function matchingProjects<T extends NamedLocation>(rows: readonly T[], query:string) {
  const normalize=(text:string)=>text.normalize('NFC').toLowerCase().replaceAll('\\','/')
  const terms=normalize(query).trim().split(/\s+/)
  return rows.filter(row=>{
    const title=normalize(row.title), location=normalize(row.root)
    return terms.every(word=>title.includes(word) || location.includes(word))
  })
}
