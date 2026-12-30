import {classifyWorkspaceFile} from 'noven-ledger/workspace-board'
import {locateWorkspaceEntry,workspaceIndex,type FolderTarget,type WorkspaceSnapshot} from 'noven-ledger/workspace-model'

export type Address={folder?:FolderTarget;file?:FolderTarget & {manualSource?:true}}

function reference(value:unknown):value is FolderTarget{
  return !!value&&typeof value==='object'&&'fileId' in value&&typeof value.fileId==='string'&&!!value.fileId&&
    'path' in value&&typeof value.path==='string'&&!!value.path
}
export function readable(path:string){
  const kind=classifyWorkspaceFile(path)
  return kind==='markdown'||kind==='code'
}

/** Recover only a known original. An HTML program does not start on application launch. */
export function returnAddress(value:unknown,tree:WorkspaceSnapshot):Address {
  const previous:Address={}
  if(!value||typeof value!=='object'||tree.failed||tree.preview)return previous
  const {visible}=workspaceIndex(tree)
  if('folder' in value && reference(value.folder)){
    const folder=locateWorkspaceEntry(value.folder,visible,'folder')
    if(folder.fileId&&!folder.unavailable&&(folder.path===value.folder.path||!tree.issues?.some(row=>row.reason==='permission'))){
      previous.folder={path:folder.path,fileId:folder.fileId}
    }
  }
  if('file' in value&&reference(value.file)){
    const file=locateWorkspaceEntry(value.file,visible)
    // An incomplete inventory cannot prove a move by uniqueness. An exact match remains usable.
    const certain=file.path===value.file.path||!tree.issues?.some(row=>row.reason==='permission')
    if(certain&&file.fileId&&!file.unavailable&&readable(file.path)){
      previous.file={path:file.path,fileId:file.fileId,...('manualSource' in value.file && value.file.manualSource===true && {manualSource:true})}
    }
  }
  return previous
}
