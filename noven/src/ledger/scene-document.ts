/**
 * [设计意图] 房间陈设有一份可以重开和搬家的声明。工作区只识别可验证的文件编号，
 * 界面从这里选择当前层的显示结果。旧版外观只在内存解释，读取不补写。
 * @module noven-ledger/scene-document
 */
/** Where an image is cropped inside its container. */
export type AppearanceFocus = 'center' | 'top' | 'bottom' | 'left' | 'right'

/** How embedded controls sit on a configured background. */
export type AppearanceMaterial = 'auto' | 'frosted' | 'clear'

/** Which semantic text family a layer uses; `auto` derives it from the image. */
export type AppearanceInk = 'auto' | 'light' | 'dark'

/** Global light or dark application view. */
export type AppearanceViewMode = 'light' | 'dark'

/** One configured image layer. */
export interface SceneImage {
  readonly fileId?: string
  readonly kind: 'image'
  readonly path: string
  /** Fade toward the theme surface, from 0 to 0.6. */
  readonly dim?: number
  /** White mask over the image, from 0 to 1; the default is 0.6. */
  readonly veil?: number
  /** Background-only blur in CSS pixels, from 0 to 20. */
  readonly blur?: number
  readonly focus?: AppearanceFocus
  readonly material?: AppearanceMaterial
  readonly ink?: AppearanceInk
}

/** One background layer: built-in, explicitly off, or one image. */
export type SceneSurface = { readonly kind: 'builtin' } | { readonly kind: 'off' } | SceneImage

/** One audio asset with optional playback preferences. */
export interface SceneTrack {
  readonly fileId?: string
  readonly kind: 'asset'
  readonly path: string
  readonly volume?: number
  readonly loop?: boolean
}

/** A stored override for one tab or one session. */
export interface SceneObject {
  readonly surface?: SceneSurface
  readonly audio?: SceneTrack
}

/** Appearance and sound chosen for an individual conversation. */
export interface SessionScene extends SceneObject {
  readonly avatar?: string
  readonly avatarFileId?: string
}

/** The persisted workspace scene. */
export interface SceneDocument {
  readonly version: 2
  readonly revision: number
  readonly visual: {
    readonly view: AppearanceViewMode
    readonly visibility: number
  }
  readonly workspace: {
    readonly frame: SceneSurface
    readonly canvas: SceneSurface
    readonly conversation: SceneSurface
    readonly audio?: SceneTrack
    /** Workspace entrance film; plays full-screen when the user switches into this workspace. */
    readonly entrance?: string
    readonly entranceFileId?: string
  }
  readonly tabs: Readonly<Record<string, SceneObject>>
  readonly sessions: Readonly<Record<string, SessionScene>>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function onlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key))
}

const FOCI: readonly AppearanceFocus[] = ['center', 'top', 'bottom', 'left', 'right']
const MATERIALS: readonly AppearanceMaterial[] = ['auto', 'frosted', 'clear']
const INKS: readonly AppearanceInk[] = ['auto', 'light', 'dark']
function validFileId(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value))
}

const SURFACE_KEYS = ['kind', 'path', 'fileId', 'dim', 'veil', 'blur', 'focus', 'material', 'ink'] as const

/**
 * Read a background from either the stored room or a flat user choice.
 * @param value - Background selection to inspect.
 * @returns A recognized background, or undefined to inherit.
 */
export function parseSurface(value: unknown): SceneSurface | undefined {
  if (!isRecord(value) || !onlyKeys(value, SURFACE_KEYS)) return undefined
  if (value['kind'] === 'builtin' || value['kind'] === 'off') {
    return Object.keys(value).length === 1 ? { kind: value['kind'] } : undefined
  }
  if (value['kind'] !== 'image' || typeof value['path'] !== 'string' || value['path'] === '' || !validFileId(value.fileId)) return undefined
  const dim = value['dim']
  const veil = value['veil']
  const blur = value['blur']
  const focus = value['focus']
  const material = value['material']
  const ink = value['ink']
  if (dim !== undefined && (typeof dim !== 'number' || !Number.isFinite(dim) || dim < 0 || dim > 0.6)) return undefined
  if (veil !== undefined && (typeof veil !== 'number' || !Number.isFinite(veil) || veil < 0 || veil > 1)) return undefined
  if (blur !== undefined && (typeof blur !== 'number' || !Number.isFinite(blur) || blur < 0 || blur > 20)) return undefined
  if (focus !== undefined && !FOCI.includes(focus as AppearanceFocus)) return undefined
  if (material !== undefined && !MATERIALS.includes(material as AppearanceMaterial)) return undefined
  if (ink !== undefined && !INKS.includes(ink as AppearanceInk)) return undefined
  return {
    kind: 'image',
    path: value['path'],
    ...(value.fileId && { fileId: value.fileId }),
    ...(dim === undefined ? {} : { dim }),
    ...(veil === undefined ? {} : { veil }),
    ...(blur === undefined ? {} : { blur }),
    ...(focus === undefined ? {} : { focus: focus as AppearanceFocus }),
    ...(material === undefined ? {} : { material: material as AppearanceMaterial }),
    ...(ink === undefined ? {} : { ink: ink as AppearanceInk }),
  }
}

/**
 * Read the stored soundtrack and validate the same fields supplied at editing time.
 * @param value - Submitted or stored sound settings.
 * @returns A usable track or undefined for an absent or invalid choice.
 */
export function parseTrack(value: unknown): SceneTrack | undefined {
  if (!isRecord(value) || !onlyKeys(value, ['kind', 'path', 'fileId', 'volume', 'loop'])) return undefined
  if (value['kind'] !== 'asset' || typeof value['path'] !== 'string' || value['path'] === '' || !validFileId(value.fileId)) return undefined
  const volume = value['volume']
  const loop = value['loop']
  if (volume !== undefined && (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0 || volume > 1)) return undefined
  if (loop !== undefined && typeof loop !== 'boolean') return undefined
  return {
    kind: 'asset',
    path: value['path'],
    ...(value.fileId && { fileId: value.fileId }),
    ...(volume === undefined ? {} : { volume }),
    ...(loop === undefined ? {} : { loop }),
  }
}

function parseObject(value: unknown, keys: readonly string[]): SessionScene | undefined {
  if (!isRecord(value) || !onlyKeys(value, keys)) return undefined
  const surface = value['surface'] === undefined ? undefined : parseSurface(value['surface'])
  const audio = value['audio'] === undefined ? undefined : parseTrack(value['audio'])
  if (surface === undefined && value['surface'] !== undefined) return undefined
  if (audio === undefined && value['audio'] !== undefined) return undefined
  const avatar = value['avatar']
  if (avatar !== undefined && (typeof avatar !== 'string' || avatar === '')) return undefined
  if (!validFileId(value.avatarFileId) || (value.avatarFileId && !avatar)) return undefined
  if (surface === undefined && audio === undefined && avatar === undefined) return undefined
  return {
    ...(surface === undefined ? {} : { surface }),
    ...(audio === undefined ? {} : { audio }),
    ...(value.avatarFileId && { avatarFileId: value.avatarFileId }),
    ...(avatar === undefined ? {} : { avatar }),
  } as SceneObject
}

function sparseRecord<T>(value: unknown, parse: (entry: unknown) => T | undefined): Record<string, T> | undefined {
  if (!isRecord(value)) return undefined
  const result: Record<string, T> = {}
  for (const [key, entry] of Object.entries(value)) {
    const parsed = parse(entry)
    if (parsed === undefined) return undefined
    result[key] = parsed
  }
  return result
}

/**
 * Parse one stored scene document.
 * @param value - Parsed JSON from the workspace ledger.
 * @returns The current document, or undefined when any field is unsupported.
 */
export function parseSceneDocument(value: unknown): SceneDocument | undefined {
  if (!isRecord(value)) return undefined
  if (value['version'] !== 2 || !Number.isSafeInteger(value['revision']) || (value['revision'] as number) < 0) return undefined
  if (!onlyKeys(value, ['version', 'revision', 'visual', 'workspace', 'tabs', 'sessions'])) return undefined
  const visual = value['visual']
  if (!isRecord(visual) || !onlyKeys(visual, ['view', 'visibility'])) return undefined
  const view = visual['view']
  const visibility = visual['visibility']
  if (view !== 'light' && view !== 'dark') return undefined
  if (typeof visibility !== 'number' || !Number.isFinite(visibility) || visibility < 0 || visibility > 1) return undefined
  const workspace = value['workspace']
  if (!isRecord(workspace) || !onlyKeys(workspace, ['frame', 'canvas', 'conversation', 'audio', 'entrance', 'entranceFileId'])) return undefined
  const frame = parseSurface(workspace['frame'])
  const canvas = parseSurface(workspace['canvas'])
  const conversation = parseSurface(workspace['conversation'])
  const audio = workspace['audio'] === undefined ? undefined : parseTrack(workspace['audio'])
  if (frame === undefined || canvas === undefined || conversation === undefined) return undefined
  if (audio === undefined && workspace['audio'] !== undefined) return undefined
  const entrance = workspace['entrance']
  if (!validFileId(workspace.entranceFileId) || (workspace.entranceFileId && !entrance)) return undefined
  if (entrance !== undefined && (typeof entrance !== 'string' || entrance === '')) return undefined
  const tabs = sparseRecord(value['tabs'], entry => parseObject(entry, ['surface', 'audio']))
  const sessions = sparseRecord(value['sessions'], entry => parseObject(entry, ['surface', 'audio', 'avatar', 'avatarFileId']))
  if (tabs === undefined || sessions === undefined) return undefined
  return {
    version: 2,
    revision: value['revision'] as number,
    visual: { view, visibility },
    workspace: {
      frame,
      canvas,
      conversation,
      ...(audio === undefined ? {} : { audio }),
      ...(entrance === undefined ? {} : { entrance }),
      ...(workspace.entranceFileId && { entranceFileId: workspace.entranceFileId }),
    },
    tabs,
    sessions,
  }
}

/**
 * Create the initial scene without writing it to disk.
 * @returns An empty scene document at revision zero.
 */
export function emptySceneDocument(): SceneDocument {
  return {
    version: 2,
    revision: 0,
    visual: { view: 'light', visibility: 0.75 },
    workspace: { frame: { kind: 'builtin' }, canvas: { kind: 'builtin' }, conversation: { kind: 'builtin' } },
    tabs: {},
    sessions: {},
  }
}

/**
 * Upgrade a version-1 appearance document to a scene.
 *
 * The unified layer becomes the workspace default for frames that never set
 * their own image; the shared slot resolves to the one image it names; presets
 * and per-object foreground are dropped with the model that owned them.
 * @param value - Parsed version-1 document.
 * @returns The equivalent scene, or undefined when the document is unreadable.
 */
export function upgradeAppearanceDocument(value: unknown): SceneDocument | undefined {
  if (!isRecord(value) || value['version'] !== 1) return undefined
  const workspace = isRecord(value['workspace']) ? value['workspace'] : {}
  const shared = isRecord(workspace['shared']) && typeof workspace['shared']['path'] === 'string'
    ? workspace['shared']['path']
    : undefined
  const material = value['surface']
  const ink = value['foreground']
  const carry = (entry: unknown): SceneSurface => {
    const legacy = isRecord(entry) ? entry : undefined
    if (legacy === undefined) return { kind: 'builtin' }
    if (legacy['kind'] === 'transparent') return { kind: 'off' }
    if (legacy['kind'] === 'builtin') return { kind: 'builtin' }
    const path = legacy['kind'] === 'asset'
      ? (typeof legacy['path'] === 'string' ? legacy['path'] : undefined)
      : legacy['kind'] === 'shared' ? shared : undefined
    if (path === undefined) return { kind: 'builtin' }
    const dim = legacy['dim']
    const blur = legacy['blur']
    const focus = legacy['focus']
    return {
      kind: 'image',
      path,
      ...(typeof dim === 'number' ? { dim } : {}),
      ...(typeof blur === 'number' ? { blur } : {}),
      ...(typeof focus === 'string' ? { focus: focus as AppearanceFocus } : {}),
      ...(typeof legacy['material'] === 'string' ? { material: legacy['material'] as AppearanceMaterial } : {}),
      ...(typeof legacy['foreground'] === 'string' && legacy['foreground'] !== 'system'
        ? { ink: legacy['foreground'] as AppearanceInk }
        : {}),
    }
  }
  const unified = workspace['unified']
  const base = carry(unified)
  const layer = (entry: unknown): SceneSurface => {
    const own = entry === undefined ? undefined : carry(entry)
    if (own !== undefined && own.kind !== 'builtin') return own
    return base
  }
  const track = (entry: unknown): SceneTrack | undefined => {
    const legacy = isRecord(entry) ? entry : undefined
    if (legacy === undefined || legacy['kind'] !== 'asset' || typeof legacy['path'] !== 'string') return undefined
    const volume = legacy['volume']
    const loop = legacy['loop']
    return {
      kind: 'asset',
      path: legacy['path'],
      ...(typeof volume === 'number' ? { volume } : {}),
      ...(typeof loop === 'boolean' ? { loop } : {}),
    }
  }
  const tabs: Record<string, SceneObject> = {}
  const files = isRecord(value['files']) ? value['files'] : {}
  for (const [key, entry] of Object.entries(files)) {
    if (!isRecord(entry)) continue
    const surface = entry['canvas'] === undefined ? undefined : carry(entry['canvas'])
    const audio = track(entry['track'])
    if (surface === undefined && audio === undefined) continue
    tabs[key] = { ...(surface === undefined ? {} : { surface }), ...(audio === undefined ? {} : { audio }) }
  }
  const sessions: Record<string, SceneObject & { avatar?: string }> = {}
  const legacySessions = isRecord(value['sessions']) ? value['sessions'] : {}
  for (const [key, entry] of Object.entries(legacySessions)) {
    if (!isRecord(entry)) continue
    const surface = entry['conversation'] === undefined ? undefined : carry(entry['conversation'])
    const audio = track(entry['track'])
    const avatar = isRecord(entry['assistantAvatar']) && typeof entry['assistantAvatar']['path'] === 'string'
      ? entry['assistantAvatar']['path']
      : undefined
    if (surface === undefined && audio === undefined && avatar === undefined) continue
    sessions[key] = {
      ...(surface === undefined ? {} : { surface }),
      ...(audio === undefined ? {} : { audio }),
      ...(avatar === undefined ? {} : { avatar }),
    }
  }
  const withGlobalMaterial = (surface: SceneSurface): SceneSurface =>
    surface.kind === 'image' && material === 'frosted' || surface.kind === 'image' && material === 'clear'
      ? { ...surface, material: material as AppearanceMaterial }
      : surface
  const withGlobalInk = (surface: SceneSurface): SceneSurface =>
    surface.kind === 'image' && (ink === 'light' || ink === 'dark')
      ? { ...surface, ink: ink as AppearanceInk }
      : surface
  const view = value['view']
  const visibility = value['backgroundVisibility']
  return {
    version: 2,
    revision: typeof value['revision'] === 'number' ? value['revision'] : 0,
    visual: {
      view: view === 'dark' ? 'dark' : 'light',
      visibility: typeof visibility === 'number' && visibility >= 0 && visibility <= 1 ? visibility : 0.75,
    },
    workspace: {
      frame: withGlobalInk(withGlobalMaterial(layer(workspace['shell']))),
      canvas: withGlobalInk(withGlobalMaterial(layer(workspace['canvas']))),
      conversation: withGlobalInk(withGlobalMaterial(layer(workspace['conversation']))),
      ...(track(workspace['canvasTrack']) === undefined ? {} : { audio: track(workspace['canvasTrack']) as SceneTrack }),
    },
    tabs,
    sessions,
  }
}


/**
 * A file and a declared room can never share an override key.
 * @param fileId - Verified physical identity.
 * @param directory - Whether the owner is a folder.
 * @returns Stable lookup key for this override.
 */
export function sceneOwnerKey(fileId: string, directory: boolean): string {
  return (directory ? 'room:' : 'file:') + fileId
}

/**
 * Prefer the verified owner's settings to any saved under its old address.
 * @param document - Project appearance settings.
 * @param key - Physical owner key for this room or file.
 * @param path - Earlier project-relative address.
 * @returns The applicable override if one exists.
 */
export function sceneOverride(document: SceneDocument, key: string, path: string): SceneObject | undefined {
  return document.tabs[key] ?? (Object.hasOwn(document.tabs, path) ? document.tabs[path] : undefined)
}
