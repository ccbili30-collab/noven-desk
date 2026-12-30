import { Component, Suspense, type ReactNode } from 'react'
import type { ShellT } from '../locales.ts'
import { Button } from './primitives.tsx'

type Props = { readonly children: ReactNode; readonly t: ShellT; readonly onFailure?: (() => void) | undefined; readonly onReload?: () => void }

/**
 * [设计意图] 需求：按需页面等待与失败都可见。实现：加载用状态提示，失败提供手动刷新。
 * 取舍：浏览器会缓存失败的模块请求，仅重挂组件不一定有效。
 * 红线：不自动刷新整页，以免打断其他面板的未保存编辑。
 * @param props - Panel content, translated labels and optional reload action.
 * @returns A panel-local loading and recovery view.
 */
export class LazyPanelBoundary extends Component<Props, { readonly failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  override componentDidCatch() { this.props.onFailure?.() }

  override render(): ReactNode {
    const { children, t, onReload } = this.props
    if (this.state.failed) return (
      <div className="nv-canvas-missing" role="alert">
        <p>{t('lazy.loadFailed')}</p>
        <Button variant="outline" size="sm" onClick={onReload ?? (() => window.location.reload())}>{t('lazy.retry')}</Button>
      </div>
    )
    return <Suspense fallback={<div className="nv-canvas-missing" role="status">{t('spatial.focus.loading')}</div>}>{children}</Suspense>
  }
}
