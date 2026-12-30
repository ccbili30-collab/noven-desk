import type { PendingEditor } from './canvas/CardHost.ts'
import type { CanvasLayout, ViewProps } from 'noven-interface'
import type { PropsStore } from 'noven-store'
/**
 * [设计意图] 桌面保留作品的展开状态和正在创建的对象。位置、排版与连线由房间管理，
 * 侧栏和终端由各自已注册的页面管理。切换会话不把一个项目的打开请求交给另一个。
 * @module noven-shell/client/canvas
 */
import type { PresentedMeta } from 'noven-workbench/client'
import type { DocumentOwner } from 'noven-ledger/document-client'
import type { ObservableSnapshot } from 'noven-store'
import { defineStore } from 'noven-store'
import type { NovenWorkbenchSettings } from './workbench.ts'
import type { WorkbenchStageProps } from 'noven-workbench/client'
import type { ImportPack, Imports } from './canvas/imports.ts'
import type { FolderTarget } from 'noven-ledger/workspace-model'
import type { WorkspaceSnapshot } from './workspace-api.ts'
import type { AiEditsSnapshot } from './ai-edits.ts'
import type { CreateKind, CreateRequest } from './creation.tsx'

export type FocusOverlay =
  | { readonly kind: 'workbench'; readonly title: string }
  | { readonly kind: 'presented'; readonly path: string; readonly view: PresentedMeta; readonly title: string }
  | { readonly kind: 'doc'; readonly startWriting?: boolean; readonly manualSource?: boolean; readonly sourceAt?: import('./canvas/spatial-bridge.ts').SourceTarget; readonly path: string; readonly title: string; readonly fileId?: string; readonly unavailable?: boolean }

interface CanvasState {
  focus: Record<string, FocusOverlay>
  dialog: { root: string; kind: CreateKind; folder?: FolderTarget } | null
}

type CanvasActions = {
  setFocus: (draft: CanvasState, root: string, value: FocusOverlay | null) => void
  openDialog: (draft: CanvasState, root: string, kind: CreateKind, folder?: FolderTarget) => void
  closeDialog: (draft: CanvasState, root: string) => void
}

/** A window owns one focus per project. Only conversation-specific requests name a Session. */
export function createCanvasStore() {
  return defineStore<CanvasState, CanvasActions>({
    init: () => ({ focus: {}, dialog: null }),
    actions: {
      setFocus(draft, root, value) {
        if (value) draft.focus[root] = value
        else delete draft.focus[root]
      },
      openDialog(draft, root, kind, folder) { draft.dialog = { root, kind, ...(folder && { folder }) } },
      closeDialog(draft, root) {
        if (draft.dialog?.root === root) draft.dialog = null
      },
    },
  })
}

export interface ProjectFocus {
  readonly directoryId?:string|undefined
  readonly workspaceId?: string | undefined
  readonly root: string
  readonly sessionId: string | undefined
  readonly title: string | undefined
}

export interface DocEntry {
  /** A newer refresh may finish the read requested by a line link. Old cached text is never enough. */
  readonly pendingSource?: string
  readonly readFor?: string
  readonly fileId?: string
  readonly state: 'loading' | 'ready' | 'missing' | 'error'
  readonly content?: string
}

export const docScope = (owner: DocumentOwner): string =>
  JSON.stringify(typeof owner === 'string' ? ['session', owner] : ['project', owner.root]) + '|'
export const docKey = (owner: DocumentOwner, path: string): string => docScope(owner) + path

export interface ConversationActions {
  readonly observeDesk: import('./canvas/desk-context.ts').ObserveDesk
  readonly openWorkbench: () => void
  readonly submitCreate: (request: CreateRequest, root: string) => void
}

export interface CanvasInjected {
  readonly workbench: Pick<WorkbenchStageProps, 't' | 'api' | 'gallery'>
  readonly onWorkspaceChange: (listener: (channel?: string) => void) => () => void
  readonly assistantAvailable: boolean
  readonly forProject: (project: ProjectFocus) => ConversationActions
  readonly hooks: {
    readonly workbench: ObservableSnapshot<NovenWorkbenchSettings>
    readonly project: ObservableSnapshot<ProjectFocus | undefined>
    readonly conversation: ObservableSnapshot<{ root: string; id: string } | undefined>
    readonly tree: ObservableSnapshot<WorkspaceSnapshot | undefined>
    readonly docs: ObservableSnapshot<Readonly<Record<string, DocEntry>>>
  }
  readonly keyedHooks: {
    readonly edits: (key: string) => ObservableSnapshot<AiEditsSnapshot>
    readonly importPack: (key: string) => ObservableSnapshot<ImportPack | undefined>
  }
  readonly ensureDoc: (owner: DocumentOwner, path: string, sourceRequest?: string) => void
  readonly refreshDoc: (owner: DocumentOwner, path: string) => void
  readonly refreshWorkspace?: () => void
  readonly readFolder?: (root: string, path: string, signal: AbortSignal) => Promise<void>
  readonly openProjectFolder: () => Promise<void>
  readonly currentRoot: () => string | undefined
  readonly pendingEditor: PendingEditor
  readonly readProjectAsset: (owner: DocumentOwner, path: string, base?: string) => Promise<Blob | null>
  readonly readDoc: (owner: DocumentOwner, path: string) => Promise<string | undefined>
  readonly saveDoc: (owner: DocumentOwner, path: string, content: string, base: string | null, fileId?: string, placement?: import('./canvas/layout-session.ts').Placement) => Promise<'ok' | 'conflict' | 'error'>
  readonly imports: Imports
  readonly setAuxiliaryCollapsed: (collapsed: boolean) => void
}

export type WindowProps = CanvasLayout & PropsStore<ReturnType<typeof createCanvasStore>> & ViewProps<CanvasInjected> & {
  readonly visit?: { root: string; path: string; fileId?: string }
  readonly t: import('./locales.ts').ShellT
  readonly visible?: boolean
  readonly findWork?: () => void
  readonly canChat: boolean
  readonly configureAgent: () => void
}

export type CanvasProps = WindowProps & ConversationActions & { readonly owner: { readonly root: string } }
export type DocsHook = CanvasProps['useDocs']
