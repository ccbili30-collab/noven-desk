import {useState,useEffect} from 'react'
import {workspaceIndex,type WorkspaceEntry} from 'noven-ledger/workspace-model'
import {fetchWorkspaceSnapshot, type WorkspaceSnapshot} from '../workspace-api.ts'
import type {ShellT} from '../locales.ts'
import {Button} from '../ui/primitives.tsx'
import {Fold,TreeEntryFace} from '../ui/Navigation.tsx'
import {ActionButton} from '../ui/Actions.tsx'

type Folds={root:boolean;dirs:Record<string,boolean>}
const closed:Folds={root:false,dirs:{}}

/** The same project keeps its own disclosure state while active, inactive or temporarily filtered. */
export function useTreePositions(){
  const [positions,update]=useState<ReadonlyMap<string,Folds>>(()=>new Map())
  return (key:string)=>{
    function edit(change:(before:Folds)=>Folds){
      update(map=>{
        const value=map.get(key)??closed
        const next=change(value)
        return next.root===value.root&&next.dirs===value.dirs?map:new Map(map).set(key,next)
      })
    }
    return {
      ...(positions.get(key)??closed),
      setRootOpen:(root:boolean)=>edit(value=>({...value,root})),
      setOpenDirs:(change:(before:Folds['dirs'])=>Folds['dirs'])=>edit(value=>({...value,dirs:change(value.dirs)})),
    }
  }
}
export type TreePosition=ReturnType<ReturnType<typeof useTreePositions>>

type Parent={
  root:string
  initial:WorkspaceSnapshot|undefined
  folds:TreePosition
  open:(entry:WorkspaceEntry)=>void
  t:ShellT
}

/** Expanding a neighbour never takes over the active editor or installs a watcher.
 * The canvas rechecks the selected file's identity against a fresh inventory on entry. */
export function ShelfTree({root,folds,initial,open,t}:Parent){
  const [snapshot,apply]=useState(initial)
  const [failed,fail]=useState(false)
  const [retry,reload]=useState(0)
  useEffect(()=>{
    let live=true
    fail(false)
    void fetchWorkspaceSnapshot({root},initial?.revision).then(value=>{
      if(!live)return
      if(!value)fail(true)
      else if(value!=='unchanged')apply(value)
    })
    return ()=>{live=false}
  },[root,initial,retry])
  const tree=workspaceIndex(snapshot)
  function folder(path:string){
    const entries=tree.contents(path)
    return (path?[...entries].sort((a,b)=>Number(b.dir)-Number(a.dir)):entries).map(entry=>{
      const more=!!entry.dir&&tree.contents(entry.path).length>0
      const expanded=more&&folds.dirs[entry.path]===true
      const toggle=()=>folds.setOpenDirs(before=>({...before,[entry.path]:!before[entry.path]}))
      return <div key={entry.fileId??entry.path}>
        <div className={'nv-stree-row '+(entry.dir?'nv-stree-spoke':'nv-stree-aux-item')} data-entry-path={entry.path} data-entry-id={entry.fileId}>
          {more&&<Fold open={expanded} toggle={toggle}/>}
          <Button variant="plain" className="nv-stree-main" title={entry.path} disabled={!entry.fileId}
            onClick={()=>{if(more&&!expanded)toggle();open(entry)}}>
            <TreeEntryFace name={entry.title} path={entry.path} selected={false}
              {...(entry.dir&&{folder:tree.isTheme(entry.path)?'theme':expanded?'folioOpen':'folio'})}/>
          </Button>
        </div>
        {expanded&&<div className="nv-stree-children">{folder(entry.path)}</div>}
      </div>
    })
  }
  return <div className="nv-stree nv-next-tree">
    {failed?<ActionButton action="retry" caption={t('tree.retry')} onClick={()=>reload(x=>x+1)}/>:
    !snapshot?<small>{t('canvas.files.loading')}</small>:!tree.contents('').length?<small>{t('tree.empty')}</small>:
    <div className="nv-stree-trunk">{folder('')}</div>}
  </div>
}
