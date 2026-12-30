import type { ObservableSnapshot, SnapshotSelectorHook } from 'noven-store'

type ValueOf<T> = T extends ObservableSnapshot<infer V> ? V : never
type Hooks<T> = { readonly [K in keyof T & string as `use${Capitalize<K>}`]: SnapshotSelectorHook<ValueOf<T[K]>> }
type KeyedHooks<T> = { readonly [K in keyof T & string as `use${Capitalize<K>}`]:
  T[K] extends (key: string) => infer R ? (key: string) => ValueOf<R> : never }

/** View components accept selectors, never the full mutable project store. */
export type ViewProps<T extends { hooks: object; keyedHooks?: object }> =
  Omit<T, 'hooks' | 'keyedHooks'> & Hooks<T['hooks']> & KeyedHooks<T['keyedHooks']>

export interface FrameFoldState { readonly auxiliaryCollapsed: boolean }
export interface CanvasLayout {
  readonly session?: string | undefined
  readonly useFrameLayoutPolicy?: SnapshotSelectorHook<{ primary: 'main' | 'rightbar' }>
  readonly useFrameFoldState?: SnapshotSelectorHook<FrameFoldState>
}
export interface WorkspaceView {
  readonly workspaceId: string
  readonly path: string
  readonly title: string
  readonly createdAt?: string | undefined
  readonly updatedAt?: string | undefined
}
export interface WorkspaceSnapshot { readonly items: readonly WorkspaceView[] }
