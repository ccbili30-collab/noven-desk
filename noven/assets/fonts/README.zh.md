# 随包字体

[English](README.md) | 中文

两款 OFL 字体随外壳一起提供，让首屏在任何平台都呈现已确认的字形，而不依赖
用户本机是否安装。

- `../source-han-sans-650.woff2` — 思源黑体 SC 2.005R，可变字体在 650 字重
  实例化，并按创作标题用字子集化（17 KB，源文件 36 MB）。用于打字机标题。
  许可证：`OFL-SourceHanSans.txt`。
- `../wenkai-quote.woff2` — 霞鹜文楷 v1.530 Regular，按输入框灵感句池用字
  子集化（99 KB，源文件 25 MB）。OFL 允许这种仅用于网页的子集转换。用于
  轮换灵感句与小说轮播。许可证：`OFL-LXGWWenKai.txt`。

由 `/api/noven-assets` 以 `font/woff2` 提供；两款字体都以
`font-display: swap` 加载。
