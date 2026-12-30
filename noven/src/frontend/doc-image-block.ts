/** 文稿插图用正文占比排版。保留编辑器自带的预览、拖柄、文件解析和导出。 */
import {
  type ExtensionOptions, BlockNoteSchema, createBlockSpec, createExtension, defaultBlockSpecs,
  imageRender, imageToExternalHTML,
} from '@blocknote/core'
import { Plugin } from 'prosemirror-state'
import { imageWidthPercent, pxToPercent } from './doc-image-width.ts'

// [设计意图] 文稿保存每张图的正文占比。原生拖柄只在松手时交出像素值，
// 在同一次编辑中换成占比并清掉像素。之后改字、改变窗口和撤销都不重新量图。
const imageResize = createExtension(({ editor }: ExtensionOptions) => ({
  key: 'documentImageResize',
  prosemirrorPlugins: [new Plugin({
    appendTransaction(_changes, previous, current) {
      if (previous.doc === current.doc) return null
      const start = previous.doc.content.findDiffStart(current.doc.content)
      if (start === null) return null
      const end = previous.doc.content.findDiffEnd(current.doc.content)
      if (!end || end.b <= start) return null
      const tr = current.tr
      current.doc.nodesBetween(start, end.b, (node, position) => {
        if (node.type.name !== 'image' || typeof node.attrs.previewWidth !== 'number') return
        const width = editor.domElement?.firstElementChild?.clientWidth
        if (!width) return
        let widthPercent = pxToPercent(node.attrs.previewWidth, width)
        if (typeof node.attrs.widthPercent === 'number' && position < previous.doc.content.size
          && previous.doc.nodeAt(position)?.type === node.type) {
          // 拖柄只在移动时把当前显示改成像素。单击也可能上报上一次拖动的值。
          const root = editor.prosemirrorView.nodeDOM(position)
          const preview = root instanceof Element ? root.querySelector<HTMLElement>('[data-nv-image]') : null
          if (preview && preview.style.width.endsWith('%')) widthPercent = node.attrs.widthPercent
          // 取整后比例未变时编辑器会沿用这个元素，撤掉临时像素。
          if (preview && widthPercent === node.attrs.widthPercent) preview.style.width = widthPercent + '%'
        }
        tr.setNodeMarkup(position, undefined, { ...node.attrs, widthPercent, previewWidth: undefined })
      })
      return tr.docChanged ? tr : null
    },
  })],
}))

const { config, implementation } = defaultBlockSpecs.image
const renderImage = imageRender()
const image = createBlockSpec(config, {
  ...implementation,
  parse(element) {
    const props = implementation.parse?.(element)
    if (!props || element.tagName !== 'IMG') return props
    const widthPercent = imageWidthPercent(element.title)
    if (widthPercent === undefined) return props
    const { previewWidth: _pixels, ...imageProps } = props
    return { ...imageProps, widthPercent }
  },
  toExternalHTML: imageToExternalHTML(),
  render(block, editor) {
    const view = renderImage(block, editor)
    const { props } = block
    if (!props.showPreview || !('widthPercent' in props) || typeof props.widthPercent !== 'number') return view
    view.dom.dataset.nvImage = ''
    view.dom.style.width = props.widthPercent + '%'
    return view
  },
}, [imageResize()])()

const propSchema = { ...config.propSchema, widthPercent: { type: 'number', default: undefined } } as const
/** 文稿的图片块携带可选正文占比，未调过的图片可以没有宽度。 */
export const documentSchema = BlockNoteSchema.create({
  blockSpecs: { ...defaultBlockSpecs, image: { ...image, config: { ...config, propSchema } } },
})
