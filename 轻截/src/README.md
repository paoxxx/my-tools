# 轻截源码

在安装 Xcode 与 macOS 15 或更高版本 SDK 的 Apple 芯片 Mac 上，从此目录执行 `./build.sh`。默认生成 `build/轻截.app`。仅依赖系统框架。构建脚本使用钥匙串中的 Apple Development 签名身份，可通过 SIGN_IDENTITY 指定同一证书的指纹。请为后续更新保留相同的 bundle ID 和签名身份。缺少指定证书时签名步骤会失败，不会自动切回临时签名。不要安装未通过签名验证的构建。

在本目录执行以下命令验证合成练习图、选区、拖动排序、绘图、裁剪、仓库时间排序、打开与新增时滚到底部、多选与过期清理、独立剪贴板多图读写、文字识别和翻译语言可用状态。可在命令末尾额外传入一张本地图片用于 OCR 验证。测试不读取真实桌面，也不下载语言包。

```sh
mkdir -p build/check
build/轻截.app/Contents/MacOS/QingJie --test "$PWD/build/check"
```

- App.swift 管理菜单栏、全局快捷键、ScreenCaptureKit 截取、贴图和结果窗口。
- Library.swift 管理截图仓库。先按新到旧计算保留范围，再以从旧到新的顺序显示和全选。打开仓库和成功入库时定位到底部，手动选择仍按编号复制。
- Overlay.swift 处理选框和固定尺寸，Editing.swift 与 Marks.swift 实现标注、拖动、样式及文字编辑。
- Mosaic.swift 负责颗粒采样、涂抹和框选、笔径光标和矩形角点。
- PictureTranslation.swift 负责译文在识别位置的合成、原图预览及 Esc 关闭。
- Shortcut.swift 负责快捷键录入、保存和 Carbon 全局热键注册。
- Bar.swift 实现可拖动工具栏。
- Views.swift 提供设置、OCR 结果和 Apple Translation 翻译界面。
- Model.swift 负责坐标换算、偏好、图片处理和 Vision 识别。
- Art.swift 绘制应用图标和离线练习图。Checks.swift 提供自测入口。

在已安装中英翻译语言包的 Mac 上可给测试命令追加 `--inline`，用练习图验证框内系统翻译、单击确认、原图恢复，并输出 inline.png。Inline.swift 将翻译任务挂在当前截图面板，Overlay.swift 负责将译图绘制在原选区，并在选区或马赛克变化时使旧结果失效。
