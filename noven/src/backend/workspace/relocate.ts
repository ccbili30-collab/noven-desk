import { basename, dirname, relative, sep } from 'node:path'
import {
  insideDirectory,
  readDeclaration,
  editDeclaration,
  invalidEntry,
  prepareChildChange,
  projectParts,
  workspaceParent,
  type AuthorizeMove,
} from 'noven-ledger'
import { moveWithReferences, originalPlacement, readSpatialLayoutSnapshot, type DeskDrop } from 'noven-ledger/workspace'
import {spokeNames} from 'noven-ledger/workspace-model'

/** Remember this item's location without taking ownership of its neighbours. */
export async function rememberOriginal(root:string,from:string) {
  const {store}=await readSpatialLayoutSnapshot(root)
  const {view,theme}=await readDeclaration(root,dirname(from))
  const placement=originalPlacement(store,relative(root,from).split(sep).join('/'))
  const name=basename(from)
  if(Object.hasOwn(view,name)) placement.view=view[name]!
  const index=spokeNames(theme).indexOf(name)
  if(index>=0)placement.spokeIndex=index
  if(theme?.omittedSpokes?.includes(name))placement.omittedSpoke=true
  return placement
}

export function avoidNesting(from: string, targetDir: string) {
  if (insideDirectory(from, targetDir, true)) throw invalidEntry('Cannot move a folder inside itself')
}

export async function relocate(
  root: string,
  from: string,
  to: string,
  selected: import('node:fs').BigIntStats,
  drop?: DeskDrop,
  authorize?: AuthorizeMove,
) {
  if (from === to) return
  avoidNesting(from, dirname(to))
  await workspaceParent(root, projectParts(relative(root, to).split(sep).join('/')))
  const sameParent = dirname(from) === dirname(to)
  const metadata = await prepareChildChange(root, dirname(from), basename(from), sameParent ? basename(to) : undefined)
  const {view,spokeIndex,omittedSpoke} = drop?.restore ?? {}
  const parent = !sameParent && (view !== undefined || spokeIndex !== undefined || omittedSpoke) ? await readDeclaration(root, dirname(to)) : undefined
  const reconnect=spokeIndex !== undefined && parent?.theme?.enabled && selected.isDirectory() && !(await readDeclaration(root,from)).theme?.enabled
  const spokes=reconnect?spokeNames(parent.theme).filter(name=>name!==basename(to)):undefined
  if(spokes && spokeIndex!==undefined)spokes.splice(Math.min(spokes.length,spokeIndex),0,basename(to))
  const omitted = omittedSpoke && parent?.theme && selected.isDirectory()
    ? [...new Set([...(parent.theme.omittedSpokes ?? []), basename(to)])] : undefined
  await moveWithReferences(
    root,
    from,
    to,
    async () => {
      await metadata.commit()
      if (parent) {
        const restoreView=view!==undefined&&!Object.hasOwn(parent.view,basename(to))
        if(!restoreView&&!spokes&&!omitted)return
        try {
          await editDeclaration(parent, {
            ...(restoreView&&{view:{...parent.view,[basename(to)]:view}}),
            ...(spokes&&{theme:{spokes}}),
            ...(omitted&&{theme:{omittedSpokes:omitted}}),
          })
        } catch (error) {
          await metadata.undo()
          throw error
        }
      }
    },
    drop,
    selected,
    authorize,
  )
}
