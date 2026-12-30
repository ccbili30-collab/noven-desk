import { illustrationArt } from './sticker-faces.ts'

/** One parameter description for the built-in tools and the bundled external adapters. */
export const workspaceToolSpecs = {
  create_theme: {
    external: 'noven_workspace_theme',
    description: '仅在用户要独立房间时创建主题，主题文件夹本身是尾页，展示直属内容。可指定子目录作为前面的工作台。添加一个人物或一段简介只需在当前工作台新建笔记。',
    parameters: {
      name: { type: 'string', required: true, description: '主题名称，直接作为项目根目录下的文件夹名' },
      title: { type: 'string', description: '可选：主题页上显示的名称（默认同 name）' },
      spokes: { type: 'array', items: { type: 'string' }, description: '可选：主题里要建的辐条子文件夹名' },
    },
  },
  inspect_workspace: {
    external: 'noven_canvas_get_state',
    description: '按真实目录查看房间、已连线的工作台和画面中的贴纸位置。未指定房间时取本次用户发话时的工作台。可单独列出一个目录。只返回对象摘要，正文按需读取。',
    parameters: {
      room: { type: 'string', description: '独立目录或主题相对路径，空字符串表示项目主页' },
      desk: { type: 'string', description: '工作台的完整相对路径，普通文件夹使用自身路径' },
      folder: { type: 'string', description: '另列出此目录的直接子项' },
    },
  },
  arrange_canvas: {
    external: 'noven_canvas_arrange',
    description: '对同一画布内的真实贴纸进行一批排版或配图。先查看工作台取得编号。链接与原件共用卡面，移除只适用于链接。新建和连线请使用真实目录操作。',
    parameters: {
      room: { type: 'string', description: '独立目录或主题相对路径，空字符串表示项目主页' },
      desk: { type: 'string', description: '目标工作台完整相对路径' },
      ops: { type: 'array', required: true, items: {
        type: 'object', additionalProperties: true, properties: {
          kind: { type: 'string', required: true, description: 'compose（自动分组整理本页，只传 kind 和可选的 cap，锁定贴纸保持原位） | move | resize | place | label | face（图文卡面） | portal | web | retarget | remove' },
          art: { type: 'string', enum: [...illustrationArt, 'reset'], description: '仅 face 用。按用途配图：studio 创作空间、desktop 桌面应用、browser 浏览器、layout 界面排版、gallery 图库、chat 对话、certificate 证书或许可、folder 文件夹、reading 阅读、sound 音乐、movie 视频、code 代码、map 地图、calendar 日程、game 游戏、portrait 人物。reset 去掉图文卡面恢复原样，不传 caption。' },
          caption: { type: 'string', description: '仅 face 用，配图时必填。用一句口语说打开能看见或做什么，尽量 8 到 16 字，最多 48 字。不要照抄标题、路径、指令或网页代码。' },
          cap: { type: 'string', description: '可选的工作台编号' },
          id: { type: 'string', description: '现有贴纸编号。新建链接或网页时省略' },
          source: { type: 'string', description: '链接或改挂目标，文件用 file- 相对路径，目录用 dir- 相对路径，网页用原件编号' },
          url: { type: 'string', description: '网页地址' },
          title: { type: 'string', description: '独立显示名' },
          col: { type: 'number', description: '网格列，从零开始' },
          row: { type: 'number', description: '网格行，从零开始' },
          w: { type: 'number', description: '占用列数，最多十二' },
          h: { type: 'number', description: '占用行数，最多二十四' },
        },
      } },
    },
  },
  workspace_action: {
    external: 'noven_workspace_action',
    description: '对一个真实目录或文件执行一次操作。新内容优先在当前工作台新建笔记，给出 name 和 content 即可在发话时的工作台新建文稿，指定 path 可另选位置。提升目录时保留层级和所有直属内容，断开连线或取消主题均保留原件。只用相对项目根目录的完整路径。',
    parameters: {
      op: { type: 'string', required: true, description: 'create_document | create_dir | promote_theme | rename_theme | demote_theme | create_spoke | set_spoke | reorder_spoke | duplicate | move_into_folder | rename | present | promote_to_folder | demote_folder' },
      path: { type: 'string', description: '原件或新建文件的相对路径' },
      kind: { type: 'string', description: '文稿类型 text（文本）要求提供正文。note（笔记）和 page（网页）仅在省略正文时生成初始内容。' },
      content: { type: 'string', description: '原样保存的完整正文，包括空字符串。类型为 text（文本）时必填。' },
      title: { type: 'string', description: '主题显示名' },
      connected: { type: 'boolean', description: '目录连线或取消连线' },
      before: { type: 'string', description: '辐条排序时插入到哪个兄弟目录之前，省略则放到末尾' },
      from: { type: 'string', description: '移动时用 from 指定来源，其他操作用 path' },
      toDir: { type: 'string', description: '移动或复制的目标目录，空字符串表示项目根目录' },
      targetParent: { type: 'string', description: '升为辐条的目标主题' },
      name: { type: 'string', description: '原件的新名称，含扩展名。新建文稿时可只给文件名，默认 .md' },
      view: { type: 'string', description: '大厅或工作台用 tree 从原桌面收起并保留树中条目，hidden 隐藏，file 恢复显示。' },
    },
  },
} as const
