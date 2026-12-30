import type { StudioThread } from './studio-threads.d.ts'

/** Display addresses are short-lived. The host checks the live pairing or assistant again on activation. */
export type StudioComputer = { key: string; label: string }
/** previousKey only carries the archived row's display choices to its confirmed project. */
export type RemoteLocation = { key:string; previousKey?:string; title:string; server:string; computer?:string; directory?:string; origin?:string; state?:StudioThread['state']|undefined }
export type RemoteList = {
  key:string
  token:string
  busy:boolean
  offline:boolean
  folder:string
  focused:string|null
  items: {name:string; folder:boolean; link:boolean}[]
  more:boolean
  loading:boolean
  failed:boolean
  conversations:{id:string;title:string;current:boolean;state:StudioThread['state']}[]
}
export type ShelfIndex = {
  visiting?:RemoteLocation
  chosenBot?:string
  folder?:RemoteList
  bots: { key: string; label: string; server?: string; group?: boolean; state?:StudioThread['state']|undefined }[]
  computers: StudioComputer[]
  places: RemoteLocation[]
}
/** Known creation failures only. A missing reason means the remote outcome is unconfirmed. */
export type RemoteCreationIssue = 'name'|'parent'|'conflict'|'access'|'author'|'initialise'|'commit'|'legacyGit'|'clone'|'address'|'targetTaken'
export type ShelfAdmission = {ok:true;localFolder?:string} | {ok:false; issue?:RemoteCreationIssue;confirmFolder?:string}
export type ShelfResult = ShelfAdmission & {kind:'shelf-result'; request:string}
export type ShelfRequest =
  | { kind:'bot'; key?: string }
  | { kind:'bot-rename'; key: string; name: string }
  | { kind:'bot-settings'; key: string }
  | { kind:'new-group' }
  | { kind:'pair' }
  | { kind:'folder-drop'; file:unknown }
  | { kind:'project-parent'; computer:string }
  | { kind:'bot-mode'; key:string; agent:boolean }
  | { kind:'remote-mode'; key:string; agent:boolean }
  | { kind:'remote-files'; key:string; visible:boolean }
  | { kind:'remote-choice'; key:string; token:string; action:'home'|'up'|'item'|'next'|'reload'|'chat'|'new'; id?:string }
  | { kind:'local-place' }
  | { kind:'return-thread'; from:string; directoryId:string; id:string|null; action?:import('./studio-threads.d.ts').ThreadAction; title?:string|undefined }
  | { kind:'remote-place'; key: string; fresh?:boolean }
  | { kind:'remote-project'; computer: string; action:'create'|'open'|'clone'; url?:string; title: string; folder: string; git: boolean; request: string }
