import { useRef, useState, type ReactNode } from 'react'
import { ActionButton } from '../src/frontend/ui/Actions.tsx'
import { Button, Menu, Modal, glyph } from '../src/frontend/ui/primitives.tsx'
import { command, type ActionName } from '../src/frontend/ui/action-locales.ts'
import { RoomEntrances } from '../src/frontend/ui/RoomEntrances.tsx'
import { LayoutRecovery } from '../src/frontend/canvas/LayoutNotice.tsx'
import { Receipt } from '../src/frontend/ui/interact.tsx'
import { downloadBlob } from '../src/frontend/ui/download.ts'
import { DeskControls } from '../src/frontend/canvas/DeskToolbar.tsx'
import { ComposerSurface } from '../src/frontend/assistant/Composer.tsx'
import { ReferenceChip } from '../src/frontend/assistant/References.tsx'
import { ProviderMenu } from '../src/frontend/assistant/LocalActions.tsx'
import { zh } from '../src/frontend/locales.ts'
import type { AssistantChoice } from 'noven-protocol'

type Inspect = (name: ActionName) => void
const samples: AssistantChoice[] = [
  { id: 'editor', title: '写作助手', installed: true, kind: 'noven', usable: true, disabled: false },
  { id: 'reader', title: '校对助手', installed: true, kind: 'noven', usable: true, disabled: false },
]
const sources = ['远航.md', '潮汐表.csv', '海上来信.md']

function WritingDesk() {
  const input = useRef<HTMLTextAreaElement>(null)
  const caret = useRef({}).current
  const [text, edit] = useState('')
  const [busy, setBusy] = useState(false)
  const [last, report] = useState('')
  const [writes, permit] = useState(false)
  const [open, setOpen] = useState(false)
  const [files, attach] = useState<string[]>([sources[0]!])
  const [agent, select] = useState(samples[0]!.id)
  function send() {
    report((busy ? '排队' : '发送') + ' · ' + text)
    edit('')
    attach([])
    permit(false)
    setBusy(true)
  }
  return (
    <div className="museum-writing">
      <div className="museum-turn">
        <span role="status">{last || '仅在本页试用，不会发给助手'}</span>
        <Button
          size="sm"
          variant="plain"
          onClick={() => {
            edit('')
            attach([sources[0]!])
            setBusy(false)
            permit(false)
            report('')
            select(samples[0]!.id)
          }}
        >
          复位
        </Button>
      </div>
      <ComposerSurface
        input={input}
        caret={caret}
        value={text}
        edit={edit}
        limit={128000}
        disabled={false}
        busy={busy}
        sending={false}
        label="写一句话，试试发送"
        send={send}
        stop={() => {
          setBusy(false)
          report('已停止')
        }}
        above={
          files.length ? (
            <div className="nv-chat-refs">
              {files.map((path) => (
                <ReferenceChip
                  key={path}
                  item={{ path, root: '海岸手记', label: path, kind: 'reference' }}
                  open={() => report('查看 · ' + path)}
                  remove={() => attach(files.filter((file) => file !== path))}
                />
              ))}
            </div>
          ) : null
        }
        attach={
          <Menu
            open={open}
            portal
            autoFocus
            anchor={
              <ActionButton
                action="attach"
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
              />
            }
            items={sources.map((id) => ({ id, label: id, icon: glyph('file'), disabled: files.includes(id) }))}
            onSelect={(id) => {
              setOpen(false)
              attach([...files, id])
              input.current?.focus()
            }}
            onClose={() => setOpen(false)}
          />
        }
      >
        <ProviderMenu
          active={samples}
          provider={samples.find((row) => row.id === agent)}
          busy={busy}
          disabled={false}
          writes={writes}
          setWrites={permit}
          select={(next) => {
            select(next)
            permit(false)
            setBusy(false)
          }}
        />
      </ComposerSurface>
    </div>
  )
}

function Toolbars({ inspect }: { inspect: Inspect }) {
  const [expanded, expand] = useState(true)
  const [undo, arranged] = useState(false)
  function run(action: ActionName) {
    if (action === 'foldSky' || action === 'expandSky') expand(!expanded)
    else if (action === 'arrange' || action === 'undo') arranged(action === 'arrange')
    else inspect(action)
  }
  return (
    <div className="museum-bars">
      <div className="museum-bar">
        <strong>海岸手记</strong>
        <DeskControls project expanded running={0} undo={undo} history={undo ? 'undo' : null} run={run} />
      </div>
      <div className="museum-bar">
        {expanded && <strong>北岸来信</strong>}
        <DeskControls project={false} expanded={expanded} running={0} undo={false} history={null} run={run} />
      </div>
    </div>
  )
}

function Result({ label, again, replay }: { label: string; again: string; replay: () => void }) {
  return (
    <div className="museum-result">
      <span role="status">
        {glyph('check')}
        {label}
      </span>
      <ActionButton action="refresh" label={again} onClick={replay} />
    </div>
  )
}

export function LayoutExample() {
  const [ready, saved] = useState(false)
  if (ready) return <Result label="已保存" again="重演保存失败" replay={() => saved(false)} />
  const sample = { example: true, project: '海岸手记', layout: [{ file: '序章.md', column: 1, row: 0 }] }
  return (
    <div className="nv-layout-notice" role="alert">
      <LayoutRecovery
        label={zh['spatial.layout.pending']}
        detail={zh['spatial.layout.unsaved']}
        retry={() => saved(true)}
        saveCopy={() =>
          downloadBlob(
            new Blob([JSON.stringify(sample, null, 2)], { type: 'application/json' }),
            '海岸手记-排版示例.json',
          )
        }
      />
    </div>
  )
}

function Move() {
  const [undone, undo] = useState(false)
  if (undone) return <Result label="已撤销" again="重演移动" replay={() => undo(false)} />
  return (
    <Receipt
      notice={{
        text: '序章.md 已移到北岸来信',
        moved: { name: '序章.md', where: '北岸来信' },
        undoLabel: command('undoMove').label,
        undo: () => undo(true),
      }}
    />
  )
}

function Station({ id, name, hint, children }: { id: string; name: string; hint?: string; children: ReactNode }) {
  return (
    <section className="museum-station">
      <div className="museum-label">
        <span>{id}</span>
        <h2>{name}</h2>
        {hint && <small>{hint}</small>}
      </div>
      <div className="museum-object">{children}</div>
    </section>
  )
}

export function Stations() {
  const [chosen, inspect] = useState<ActionName>()
  const item = chosen && command(chosen)
  return (
    <>
      <div className="museum-samples">
        <Station id="01" name="开始创作" hint="移入，移出，中途反向">
          <div className="museum-doors">
            <RoomEntrances
              t={(key) => zh[key]}
              create={() => inspect('createProject')}
              configure={() => inspect('configure')}
            />
          </div>
        </Station>
        <Station id="02" name="会话输入" hint="发送、排队与停止">
          <WritingDesk />
        </Station>
        <Station id="03" name="项目与主题">
          <Toolbars inspect={inspect} />
        </Station>
        <Station id="04" name="按钮状态">
          <div className="museum-states">
            <div>
              <ActionButton action="folder" onClick={() => inspect('folder')} />
              <ActionButton action="chat" aria-pressed onClick={() => inspect('chat')} />
              <ActionButton action="undo" disabled />
            </div>
            <div>
              <Button variant="accent" onClick={() => inspect('create')}>
                新建
              </Button>
              <Button variant="outline" onClick={() => inspect('close')}>
                取消
              </Button>
              <Button variant="danger" onClick={() => inspect('purge')}>
                彻底删除
              </Button>
            </div>
          </div>
        </Station>
        <Station id="05" name="保存排版">
          <LayoutExample />
        </Station>
        <Station id="06" name="文件移动">
          <Move />
        </Station>
      </div>
      {item && (
        <Modal
          open
          title={item.label}
          closeLabel="关闭"
          onClose={() => inspect(undefined)}
          description={
            item.danger
              ? '这里只看确认动作的样子，不会删除任何文件。'
              : '这个入口已响应。实际工作请在诺文的项目中继续。'
          }
          footer={
            <>
              <Button data-modal-autofocus variant="outline" onClick={() => inspect(undefined)}>
                取消
              </Button>
              <Button variant={item.danger ? 'danger' : 'accent'} onClick={() => inspect(undefined)}>
                {item.danger ? '彻底删除' : '知道了'}
              </Button>
            </>
          }
        />
      )}
    </>
  )
}
