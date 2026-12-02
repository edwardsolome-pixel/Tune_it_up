# Tune It Up

一个 Windows 桌面互动减压玩具：模拟木吉他琴头，六根弦随机跑调；点弦听音、点弦钮 + 滚轮调音，把六根弦调回标准音，或者调成自己喜欢的样子。

![Tune It Up](docs/screenshot.png)

## 玩法

- **点弦**：拨响该弦；按住拖过六根弦可以扫弦。
- **点弦钮 + 滚轮**：调音，5 音分/格；按住 `Shift` 精调 1 音分。
- **点调音器**：夹上 = 目标模式（显示音名 / 实际频率 / 高低箭头）；取下 = 自由模式。
- **右上按钮**：重新随机、置顶、静音、设置、关闭。
- **设置**：音量、静音、允许断弦、重新随机。

调音器指针会持续轻微摆动；拨弦后稳定，声音衰减后漂移。指针在中心保持约 0.8 秒，调音器屏幕变绿，代表这根弦调好了。六根弦都调好后只提示一次，不自动扫和弦。

## 特色

- 真实钢弦采样（Meta Open Sound，CC0），六根弦全调弦范围用 `playbackRate` 连续变调；弦正在响时滚轮调音为约 45ms 连续滑音。
- 24 帧前后翻转旋钮 sprite sheet：实体侧壁厚度、背面垂直镜像、下半阴影 / 上半金属高光，顺时针增亮 / 逆时针变暗。
- 六根弦精灵按自身路径裁剪，拨一根弦不会带动其他弦。
- 断弦时整根弦仍绑在弦钉上，琴桥端自由端甩飞成松弛曲线并随机落点；断弦爆响加强。
- 透明无边框、置顶、贴任务栏的 Tauri 桌面窗口。
- 设置面板内置"检查更新"：优先读取 Release 的 `update.json`，失败回退 GitHub API；只提示版本和下载页，不自动下载执行。

## 开发

需要 Node.js 20+ 和 Rust 工具链（Tauri 2）。

```bash
npm install
npm run dev            # 浏览器预览 http://127.0.0.1:5173
npx tauri dev          # 桌面窗口
npm run build          # 类型检查 + 前端构建
npx tauri build --no-bundle   # 便携 exe
```

exe 输出：`src-tauri/target/release/tune-it-up.exe`。

## 发布包

`release/Tune-It-Up-v0.1.0-win64.zip` 包含便携 exe、本 README 和素材许可。解压后直接运行 `tune-it-up.exe`，无需安装。

## 目录

- `src/main.ts` — Canvas 渲染、交互、调音器、断弦与旋钮动画
- `src/audio.ts` — Web Audio 采样播放、滑音、断弦 / 咔哒音效
- `src/style.css` / `index.html` — 窗口、控件、设置面板
- `src-tauri/` — Tauri 2 桌面壳与窗口定位
- `assets/` — 琴头底图、弦精灵、旋钮 sprite sheet
- `public/samples/acoustic/` — 六根空弦 OGG 采样
- `tools/` — 素材生成工具（抠图、拆分、sprite sheet、明暗预演）
- `docs/screenshot.png` — 应用截图

## 素材与许可

- 琴头原图、设置 / 静音 / 取消置顶图标：项目所有者提供。
- Meta Open Sound — Meta Steel Guitar v1.0.0：CC0 1.0，详见 `LICENSES.md`。
- Uiverse.io 3D 按钮（mahiatlinux / tricky-quail-34）：MIT。
- Lucide Animated refresh-ccw（dmytro / pqoqubbw）：MIT。

完整署名见 [LICENSES.md](LICENSES.md)。

## 文档

- [项目任务书](项目任务书.md) — 产品规格、行为细节、验收清单与变更记录
- [设计概念](设计概念.md) — 最初的创意与交互设想
