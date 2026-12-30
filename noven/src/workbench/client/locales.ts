/**
 * The gallery's copy, both shipped languages.
 * @module noven-workbench/client/locales
 */


/** Chinese controls and status messages for runnable workspace previews. */
export const programZh = {
  'spatial.focus.source': '源码',
  'spatial.focus.run': '运行',
  'spatial.focus.stop': '停止',
  'spatial.focus.idle': '点击运行后才会启动此页',
}
/** English controls and status messages for runnable workspace previews. */
export const programEn: Record<keyof typeof programZh, string> = {
  'spatial.focus.source': 'Source',
  'spatial.focus.run': 'Run',
  'spatial.focus.stop': 'Stop',
  'spatial.focus.idle': 'This page starts when you choose Run',
}

/** Chinese workbench messages and their stable keys. */
const zh = {
  ...programZh,
  'stage.exhibitionCount': '{groups} 个分组 · {documents} 篇文本 · {images} 张图片',
  'stage.groups': '分组',
  'stage.documents': '文本',
  'stage.images': '图像',
  'stage.empty': '暂无可展览内容',
  'stage.emptyHint': 'Markdown、文本和图片文件会自动出现在这里。',
  'stage.exhibition': '展览',
  'stage.treeSearch': '搜索文件…',
  'stage.treePin': '钉住资源树',
  'stage.treeUnpin': '取消钉住',
  'stage.project': '项目',
  'stage.frameHint': '请检查画框和文稿原件是否仍在原处。若要使用同名的新文件，请重新指定这两份文件。',
  'stage.oldView': '这条旧记录只保留了文件名，无法确认是否还是原件。',
  'stage.confirmView': '这次使用当前位置的文件',
  'stage.retry': '重试',
  'builtin.files': '文件',
  'frame.openCanvas': '在画布中打开',
  'loadFailed': '读取失败',
  'refresh': '刷新',
  'back': '返回',
  'pinned': '置顶',
  'docs': '文档',
  'mode.view': '浏览',
  'mode.annotate': '批注',
  'mode.pick': '取色',
  'annotate.hint': '在图上按住拖出一个框，松开后填写说明。',
  'annotate.editor': '批注说明',
  'annotate.save': '保存',
  'annotate.cancel': '取消',
  'annotate.delete': '删除',
  'annotate.empty': '还没有批注',
  'annotate.previous': '旧批注只记了文件名。请核对这些批注是否属于眼前的图片。旧记录会保留。',
  'annotate.restore': '取回这些批注',
  'annotate.start': '从空白开始',
  'annotate.saveFailed': '批注保存失败',
  'pick.hint': '点击图片任意位置取色。',
  'pick.copy': '复制',
  'pick.copied': '已复制',
  'pick.recent': '最近取色',
  'pick.unavailable': '这张图无法取色（SVG 矢量图）。',
} as const

/** A label or message supported by the workbench. */
export type NovenWorkbenchKey = keyof typeof zh

/** English counterparts of the shared workbench messages. */
const en: Record<NovenWorkbenchKey, string> = {
  ...programEn,
  'stage.exhibitionCount': '{groups} groups · {documents} documents · {images} images',
  'stage.groups': 'Groups',
  'stage.documents': 'Documents',
  'stage.images': 'Images',
  'stage.empty': 'Nothing to exhibit yet',
  'stage.emptyHint': 'Markdown, text, and image files appear here automatically.',
  'stage.exhibition': 'Exhibition',
  'stage.treeSearch': 'Search files…',
  'stage.treePin': 'Pin resource tree',
  'stage.treeUnpin': 'Unpin tree',
  'stage.project': 'Project',
  'stage.frameHint': 'Check that the original frame and source are still here. To use replacements, select both files again.',
  'stage.oldView': 'This older view saved only file names. The originals cannot be verified.',
  'stage.confirmView': 'Use the current files this time',
  'stage.retry': 'Retry',
  'builtin.files': 'Files',
  'frame.openCanvas': 'Open in canvas',
  'loadFailed': 'failed to load',
  'refresh': 'Refresh',
  'back': 'Back',
  'pinned': 'Pinned',
  'docs': 'Documents',
  'mode.view': 'View',
  'mode.annotate': 'Annotate',
  'mode.pick': 'Pick',
  'annotate.hint': 'Drag a box on the image, then write its note.',
  'annotate.editor': 'Annotation note',
  'annotate.save': 'Save',
  'annotate.cancel': 'Cancel',
  'annotate.delete': 'Delete',
  'annotate.empty': 'No annotations yet',
  'annotate.previous': 'These older notes used the file name only. Check that they belong to this image. The old record will be kept.',
  'annotate.restore': 'Use these notes',
  'annotate.start': 'Start fresh',
  'annotate.saveFailed': 'Failed to save annotation',
  'pick.hint': 'Click anywhere on the image to pick a color.',
  'pick.copy': 'Copy',
  'pick.copied': 'Copied',
  'pick.recent': 'Recent picks',
  'pick.unavailable': 'Color picking unavailable for this image (SVG).',
}

export { en, zh }
