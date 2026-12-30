/** Personal desk state is left out of untracked-file lists. Tracked versions remain editable. */
export function deskStatePath(path:string){
  return path.startsWith('.noven/trash/') || path==='.noven/spatial-layout.json' ||
    path==='.noven/project.json'||path==='.noven.json'||path.endsWith('/.noven.json')
}

/** A private untracked desk file still exists on disk. Git itself must reject a name collision. */
export function userChange(row:{area:string;status:string;path:string}){
  return row.area!=='untracked'||row.status!=='untracked'||!deskStatePath(row.path)
}
