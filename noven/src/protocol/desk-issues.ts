import type { DeskCause } from './studio-work.d.ts'
export type { DeskCause }

/** A tool reports a fixed reason, never a path or a raw exception from the user's desk. */
const reasons = {
  deskPrevious: [
    '旧版没能核对这次摆放，排版没变。可在目标页重新说「整理本页」。',
    'The previous version could not verify this arrangement. Nothing moved. Ask to arrange the page again.'
  ],
  deskChanged: [
    '画布已变化。这次没调整，请让助手重新查看本页。',
    'The canvas changed. No layout applied. Ask the assistant to check this page again.'
  ],
  deskScope: [
    '只查看了当前页。要改其他页，请让助手先查看整个主题。',
    'Only this page was inspected. Ask the assistant to inspect the theme before editing other pages.'
  ],
  deskSelection: [
    '只能调整选中的贴纸。要整理整页，请重新指定当前页。',
    'Only the selected sticker can be changed. Select this page again to arrange it.'
  ],
  deskIncomplete: [
    '这会影响还没读到的贴纸，排版未变。',
    'This would affect unread stickers. The layout is unchanged.'
  ],
  deskLargeTheme: [
    '主题内容太多，无法一次读完。请让助手逐页整理。',
    'This theme is too large to read at once. Ask the assistant to arrange one page at a time.'
  ],
  deskSticker: [
    '已读内容里没有可调整的这张贴纸，排版未变。',
    'The requested sticker is unavailable in the inspected items. The layout is unchanged.'
  ],
  deskLocked: ['贴纸已锁定。解锁后才能收起。', 'Unlock this sticker before hiding it.'],
  deskCard: [
    '卡面资料不全或重复。请让助手核对每张贴纸的名称和配图。',
    'Invalid or repeated card settings. Check the sticker titles and illustrations.'
  ],
  deskPlan: [
    '摆放指令有误。这次没调整，请让助手核对本页再排。',
    'The layout request was invalid. Nothing changed. Check this page before arranging it.'
  ],
  deskPending: [
    '有排版还没保存。请先处理画布上的保存提醒。',
    'An earlier layout is unsaved. Resolve the save notice on the canvas first.'
  ],
  deskWrite: [
    '没能确认排版已保存。请先核对画布，避免重复操作。',
    'Save not confirmed. Check the canvas before trying again.'
  ],
  deskStop: [
    '本次摆放已停止。要继续，请在目标页重新发话。',
    'Placement stopped. Make a new request on the intended page to continue.'
  ],
  deskTrial: [
    '还有一张卡面在试放。请先选择采用或不用。',
    'Accept or decline the current card preview first.'
  ]
} as const satisfies Record<DeskCause, readonly [string, string]>

/** Older journals did not distinguish the rejected check. Never guess which one failed. */
export function isPreviousDeskRefusal(text: string) {
  return text === '目录、贴纸或排版与本次读取不符，未摆放。不要请求额外权限或直接改排版文件。' ||
    text === 'The folder, sticker or placement did not match the current read. No change. Do not request more permissions or edit the layout file.'
}

/** @returns Only the allowlisted cause. The assistant's message is never displayed as UI. */
export function isDeskCause(value: unknown): value is DeskCause {
  return typeof value === 'string' && Object.hasOwn(reasons, value)
}

export function deskGuidance(chinese: boolean) {
  return Object.fromEntries(
    Object.entries(reasons).map(([key, pair]) => [key, pair[chinese ? 0 : 1]])
  ) as Record<DeskCause, string>
}

export function deskFailure(code: DeskCause, chinese = true) {
  const message = reasons[code][chinese ? 0 : 1]
  const instruction = chinese
    ? '如实说明原因。不要自动重发、请求额外权限或直接修改排版文件。'
    : 'Explain the cause. Do not resubmit automatically, request more permissions or modify layout files directly.'
  return JSON.stringify({ error: { code, message }, instruction })
}
