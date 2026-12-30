import { useEffect, useState, useRef } from 'react'
import type { ChangeList, Checkout, TransferRecord, TransferReview } from 'noven-protocol'
import { glyph, Button, Modal } from '../ui/primitives.tsx'
import { labels as l, message } from './locales.ts'
import { describeRow, effectOf, issue, reviewRows, type ReviewRow } from './transfer-review.ts'
import type { Call } from './api.ts'
import { Diff } from './Diff.tsx'
import './transfer.css'

const t = l.transfer

type Props = { api: Call; tree: Checkout; close(): void; blocked: boolean; finish(text: string): void }
type Plan = { review: TransferReview; paths?: string[] }

/** [设计意图] 勾选只决定审阅范围，绝不在浏览器拼一批单文件写入。每次变更范围都
 * 重新向工程服务领取完整差异与凭据。按钮只使用当前这批的路径和凭据，写入前服务复核原件。 */
export function TransferDialog({ history, ...props }: Props & { history: boolean }) {
  const [record, select] = useState<TransferRecord>()
  if (!history || record) return <Review {...props} record={record} />
  return <History api={props.api} close={props.close} select={select} />
}

function History({ api, close, select }: Pick<Props, 'api' | 'close'> & { select(record: TransferRecord): void }) {
  const [items, show] = useState<TransferRecord[]>()
  const [error, fail] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    api<{ items: TransferRecord[] }>({ op: 'transfers' }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) show([...result.items].sort((a, b) => b.createdAt - a.createdAt))
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(message(e))
      })
    return () => controller.abort()
  }, [api])
  return (
    <Modal
      open
      title={t.history}
      closeLabel={l.dismiss}
      onClose={close}
      className="nv-transfer-dialog nv-transfer-history"
    >
      {error ? <p role="alert">{error}</p> : !items?.length ? <p>{items ? t.empty : t.working}</p> : null}
      {items?.map((item) => (
        <div key={item.id} className="nv-transfer-record">
          <div>
            <strong>
              {item.source} → {item.branch || l.detached}
            </strong>
            <small>
              {new Date(item.createdAt).toLocaleString()} ·{' '}
              {item.state === 'reverted'
                ? t.done
                : item.state === 'applied'
                  ? item.paths.length + ' ' + t.files
                  : t.incomplete}
            </small>
            <code>
              {item.paths.slice(0, 4).join('  ·  ')}
              {item.paths.length > 4 ? ' …' : ''}
            </code>
          </div>
          {item.state !== 'reverted' && (
            <Button size="sm" variant="outline" onClick={() => select(item)}>
              {t.undo}
            </Button>
          )}
        </div>
      ))}
    </Modal>
  )
}

function Review({ api, tree, record, close, blocked, finish }: Props & { record: TransferRecord | undefined }) {
  const [plan, set] = useState<Plan>()
  const [list, rows] = useState<ReviewRow[]>([])
  const [selected, pick] = useState<string[]>([])
  const [active, focus] = useState('')
  const [error, fail] = useState('')
  const [loading, load] = useState(true)
  const [writing, write] = useState(false)
  const controller = useRef<AbortController>()
  const undo = !!record

  async function prepare(paths?: string[]) {
    controller.current?.abort()
    const next = new AbortController()
    controller.current = next
    const { signal } = next
    set(undefined)
    fail('')
    if (paths) {
      pick(paths)
      if (!paths.length || paths.length > 100) {
        if (paths.length) fail(t.tooBig)
        load(false)
        return
      }
    }
    load(true)
    try {
      const scope = paths ? { paths } : {}
      const review = await api<TransferReview>(
        record ? { op: 'reviewRollback', id: record.id, ...scope } : { op: 'review', tree: tree.id, ...scope },
        signal,
      )
      if (signal.aborted) return
      const entries = reviewRows(review)
      if (!paths) {
        rows(entries)
        pick(entries.filter((r) => !r.already).map((r) => r.path))
        focus(entries[0]?.path ?? '')
      } else {
        // Include both ends when the host identifies a move from a partial selection.
        const moved = new Set(review.files.flatMap((f) => (f.from ? [f.from] : [])))
        const visible = new Map(entries.map((item) => [item.path, item]))
        rows((old) => {
          const combined = old.filter((item) => !moved.has(item.path)).map((item) => visible.get(item.path) ?? item)
          return [...combined, ...entries.filter((row) => !combined.some((item) => item.path === row.path))]
        })
        pick(entries.filter((r) => !r.already).map((r) => r.path))
      }
      set({ review, ...scope })
    } catch (e) {
      if (signal.aborted) return
      if ((e as Error).message === 'large' && !paths) {
        try {
          const names =
            record?.paths ??
            (await api<ChangeList>({ op: 'changes', tree: tree.id }, signal)).files
              .filter((f) => !f.restorable)
              .map((f) => f.path)
          if (!signal.aborted) {
            rows(names.map((path) => ({ path })))
            pick([])
            fail(t.tooBig)
          }
        } catch (error) {
          if (!signal.aborted) fail(message(error))
        }
      } else fail(message(e))
    } finally {
      if (!signal.aborted) load(false)
    }
  }
  useEffect(() => {
    void prepare()
    return () => controller.current?.abort()
  }, [api, tree.id, record])

  const choices = list.filter((row) => !row.already).map((row) => row.path)
  const all = choices.length > 0 && choices.every((path) => selected.includes(path))
  const item = list.find((row) => row.path === active) ?? list[0]
  const review = plan?.review
  const invalid = blocked || loading || writing || !review?.token
  async function apply() {
    const token = plan?.review.token
    if (!token || invalid) return
    write(true)
    const scope = plan.paths ? { paths: plan.paths } : {}
    try {
      await api(
        record ? { op: 'rollback', id: record.id, token, ...scope } : { op: 'apply', tree: tree.id, token, ...scope },
      )
      finish(record ? t.reset : t.submitted)
    } catch (e) {
      set(undefined)
      fail((e as Error).message === 'recovery' ? t.failedWrite : message(e))
      write(false)
    }
  }
  const state = review?.validation
  const current = item?.file
  const hint = loading
    ? t.working
    : error ||
      (blocked
        ? t.stop
        : !selected.length && !review?.token
          ? choices.length
            ? t.noSelection
            : undo
              ? t.finished
              : t.emptyReview
          : state
            ? t[state]
            : '')

  return (
    <Modal
      open
      title={undo ? t.rollbackTitle : t.review}
      busy={writing}
      onClose={close}
      closeLabel={l.dismiss}
      className="nv-transfer-dialog"
      contentClassName="nv-transfer-content"
      footer={
        <>
          <div className="nv-transfer-decision" role={error || state === 'failed' ? 'alert' : 'status'}>
            <span>{hint}</span>
            {!!review?.conflicts.length && state !== 'failed' && (
              <strong>
                {t.conflictTitle} · {review.conflicts.length}
              </strong>
            )}
          </div>
          <Button disabled={writing} onClick={close}>
            {l.cancel}
          </Button>
          <Button disabled={invalid} variant={undo ? 'danger' : 'primary'} onClick={() => void apply()}>
            {undo ? t.rollback : t.apply}
          </Button>
        </>
      }
    >
      <div className="nv-transfer-bar">
        <div>
          <b>{record?.source || tree.branch || l.detached}</b> → {undo ? t.earlier : t.target} ·{' '}
          <b>{review?.branch || record?.branch || tree.sourceBranch || l.detached}</b>
        </div>
        <code>{review?.base.slice(0, 8)}</code>
        <Button
          size="sm"
          title={l.refresh}
          aria-label={l.refresh}
          onClick={() => void prepare(selected.length && !all ? selected : undefined)}
          disabled={writing || loading}
        >
          {glyph('retry', 15)}
        </Button>
      </div>
      {!!review?.checks?.length && (
        <details className="nv-transfer-checks">
          <summary>
            {l.check} · {review.checks.length}
          </summary>
          {review.checks.map((check) => (
            <div key={check.id}>
              {l[check.kind]} · {check.path} · {l[check.state]}
              {!check.current && ' · ' + t.expired}
              {check.exitCode !== undefined && ' · ' + l.exitCode + ' ' + check.exitCode}
            </div>
          ))}
        </details>
      )}
      <div className="nv-transfer-grid">
        <div className="nv-transfer-list">
          <div>
            <strong>
              {selected.length} / {list.length} {t.files}
            </strong>
            <Button size="sm" disabled={writing || !choices.length} onClick={() => void prepare(all ? [] : choices)}>
              {all ? t.uncheck : t.all}
            </Button>
          </div>
          {list.map((row) => (
            <div key={row.path} aria-current={row === item} data-kind={effectOf(row, undo)}>
              <input
                type="checkbox"
                checked={selected.includes(row.path)}
                aria-label={row.path}
                disabled={writing || row.already}
                onChange={(e) => {
                  focus(row.path)
                  void prepare(
                    e.target.checked ? [...selected, row.path] : selected.filter((path) => path !== row.path),
                  )
                }}
              />
              <Button variant="plain" type="button" onClick={() => focus(row.path)} title={row.path}>
                <span>{row.path}</span>
                <small>{describeRow(row, undo)}</small>
              </Button>
            </div>
          ))}
        </div>
        <div className="nv-engine-changes nv-transfer-detail">
          {item && (
            <strong>
              {current?.from
                ? undo
                  ? current.path + ' → ' + current.from
                  : current.from + ' → ' + current.path
                : item.path}
              {current?.executable && ' · ' + t.executable}
            </strong>
          )}
          {item?.problem && <p role="alert">{issue(item.problem)}</p>}
          {current?.diff ? (
            <Diff key={item?.path} value={current.diff} />
          ) : (
            !item?.problem &&
            !error && (
              <p>
                {loading
                  ? t.working
                  : item?.already
                    ? t.already
                    : item
                      ? t.noSelection
                      : undo
                        ? t.finished
                        : t.emptyReview}
              </p>
            )
          )}
        </div>
      </div>
      <small>{undo ? t.hint : t.noMerge}</small>
    </Modal>
  )
}
