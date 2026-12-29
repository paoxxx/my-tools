# my-tools

老Bob 的个人工具源码统一备份（纯本地归档 + GitHub 私有仓库同步，脱离 iCloud）。

## 一、近期主力 Mac 工具（2026-12）

| 文件夹 | 说明 |
|---|---|
| 笔记软件-NotePro-Next | 线上授课/申论面试批改板书软件（当前 `2.50.0-next.0`，双窗口 + 外置侧边栏 + 思维导图重构 + 考场场景手势 + PDF 资料库超清阅读器 + 上课留存） |
| 多巴胺排课表 | 桌面排课表小工具（macOS Swift + Web，含财务统计概览与流水账本迭代） |
| 剪贴板记忆-ClipMemory | 原生 macOS 菜单栏剪贴板历史管理工具（Swift Package，支持全局快捷键与预览粘贴） |
| 视频转文字-VideoTranscript | 音视频链接下载与豆包语音转文字、智能分段文稿库工具（Python FastAPI + 原生启动器；密钥见 `config.example.json`） |
| 双轨剪辑助手 | 多人访谈/腾讯会议视频双轨音轨分离、同名逐字稿自动匹配与剪辑工具（Python + Web + macOS 壳） |
| 考场视频采集器-SceneClipper | 社交媒体/考场参考视频原画采集与裁剪工具（Node.js + Chrome 扩展，直连 NotePro-Next 场景库） |
| XHSNotes | 小红书笔记制作与排版小工具 |
| TimeTyper | 快捷时间输入与格式学习工具 |
| SnapCraft | 截图与图像处理工具（Swift Package） |
| 鼠标荧光笔 | 讲课演示用鼠标荧光高亮工具（MouseHighlighter） |
| 答完切回 | 答题演示后自动切回窗口工具 |
| 轻截 | 轻量级截图、标注与图片翻译工具（含最新源码与使用说明） |
| Chrome无痕启动器 | Chrome 无痕模式一键启动器源码 |
| 抖音循环-DouyinLoop | 抖音循环控制工具（Swift 原生菜单栏版源码 + `hook.py`） |

## 二、Obsidian 自研插件（`Obsidian插件/`）

| 文件夹 | 说明 |
|---|---|
| Obsidian插件/cursor-beacon | 编辑器光标高亮追踪指示器（Cursor Beacon） |
| Obsidian插件/copy-absolute-path | 文件列表 `⌘C` 一键复制系统绝对路径 |
| Obsidian插件/sidebar-color-sort | 左侧文件列表彩虹分级着色与自由拖拽排序 |
| Obsidian插件/vault-xmind | 类 XMind 思维导图式浏览与管理仓库文件 |
| Obsidian插件/chroma-tree | 彩序 · 文件列表分层渐变与彩色引导线 |
| Obsidian插件/zhitu-vault-map | 枝图 · 括号图/树形图浏览文件夹与笔记 |

## 三、早期工具归档

| 文件夹 | 说明 |
|---|---|
| 分句录音器 | 分句录音 + 提词器 |
| 快捷粘贴 | 点击窗口粘贴剪贴板文字 |
| 笔记软件-NotePro | 板书 / 申论批改笔记软件（旧版） |
| 贴图剪辑器 | 表情包、字幕快速插入 |
| 链接扒稿器 | 抖音/小红书/B站链接转逐字稿 |
| 随身记 | iPhone 语音转文字随身记（Xcode 工程） |
| 录音转文字录音机 | 学生答题录音转文字（豆包语音识别） |
| 脚本（rmrp.py、rmsp.py） | 公众号批量提取脚本（Python） |
| ElevenLabs语音脚本 | ElevenLabs 答题音频生成脚本（各版本；API Key 从环境变量读取，不在代码里） |
