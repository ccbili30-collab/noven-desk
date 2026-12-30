/** Only the selected project file can be controlled. No DOM selectors or paths to other media. */
export type MovieInput =
  | { action: 'look' | 'play' | 'pause' | 'reload' | 'toggle' }
  | { action: 'seek'; time: number }

export type MovieSource = {
  id: string
  file: string
  fileId?: string | undefined
  width: number
  height: number
}

export type MovieRequest = {
  id: string
  request: string
  by: 'person' | 'assistant'
  input: MovieInput
}

export type MovieStatus = {
  time: number
  duration: number | null
  paused: boolean
  failed: boolean
}

export type MovieReply =
  | { media: MovieStatus; jpeg: string }
  | { problem: 'media' | 'detached' | 'changed' | 'taken' }

export type MovieCommand =
  | { kind: 'request'; movie: MovieRequest }
  | { kind: 'cancel'; request:string }
  | { kind: 'control'; by: MovieRequest['by'] }
  | { kind: 'screen' | 'painted'; serial: number }
  | { kind: 'close' }
  | { kind: 'openFile'; following:boolean }

export type MovieEvent =
  | { kind:'reply'; request: string; reply: MovieReply }
  | { kind:'take' }
  | { kind:'sample'; jpeg:string }
  | { kind:'pixels'; serial:number; image:ImageBitmap }
  | { kind:'file'; visible:boolean; target?: { x:number; y:number } }
  | { kind:'unavailable' }
