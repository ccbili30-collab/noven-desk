import { useEffect, useState } from 'react'
import type { WorkEvent, Work } from '../../protocol/studio-work.d.ts'
import type { IconName } from '../ui/primitives.tsx'
import { duration } from '../../controls/motion/timing.ts'
import { workVerbs } from './words.ts'

const symbols: Record<WorkEvent['action'], IconName> = {
  read: 'eye',
  write: 'edit',
  tool: 'tool',
  looking: 'eye',
  placing: 'grid',
  list: 'folder',
  search: 'search',
  execute: 'terminal',
  preview: 'play',
  build: 'layers',
  test: 'tasks',
  capture: 'pic',
  copyCapture: 'copy',
  startRecording: 'play',
  finishRecording: 'save',
  compare: 'columns',
  review: 'book',
  delegate: 'people',
  wait: 'clock',
  question: 'chat',
  stop: 'stop',
  download: 'download',
  create: 'plus',
  move: 'arrow',
  rename: 'edit',
  delete: 'trash',
  restore: 'undo',
  copy: 'copy',
  branch: 'branch',
  commit: 'save',
  browse: 'globe',
  web: 'globe',
  history: 'clock',
  picture: 'pic',
  illustrate: 'pic',
  verify: 'shield',
  output: 'terminal',
  undo: 'undo',
  redo: 'retry',
  apply: 'check'
}

/** Runs only while an actual tool is running or a fresh receipt needs to fade. */
export function useOperation(work: Work, since: number) {
  const [, wake] = useState(0)
  const live = work.working && !work.stopping && !work.end && !work.waiting
  const observed = live
    ? work.events?.filter((e) => e.at >= since || e.outcome === 'running')
    : undefined
  const head =
    observed?.find((e) => e.id === work.step?.id && e.outcome === 'running') ?? observed?.[0]
  const until = head && head.outcome !== 'running' ? head.at + duration.mist : 0
  useEffect(() => {
    const left = until - Date.now()
    if (left <= 0) return
    const timer = setTimeout(() => wake((i) => i + 1), left + 1)
    return () => clearTimeout(timer)
  }, [until])
  if (!head || (until && Date.now() >= until)) return
  const { action, outcome } = head
  const icon: IconName =
    outcome === 'failed'
      ? 'alert'
      : outcome === 'stopped'
        ? 'stop'
        : outcome === 'unknown'
          ? 'clock'
          : symbols[action]
  const label = workVerbs[outcome].replace('{action}', workVerbs[action])
  return { ...head, label, icon }
}
