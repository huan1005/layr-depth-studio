# LAYR 层映 · 空间影像实验室

**[进入工作台](https://huan1005.github.io/layr-depth-studio/)**　·　[播放 22 秒演示](https://huan1005.github.io/layr-depth-studio/#scene=orbit&view=demo&path=orbit)　·　[查看演示动图](./docs/preview.webp)

![星环彼岸，一名宇航员站在山脊上，远处是河谷与环形行星](./docs/cover.jpg)

层映 LAYR 是一个基于单目深度估计、三维点云与 WebGL 的交互式空间影像实验室，直接在浏览器里运行。试着导入一张有前景和远景的照片，拖动画面观察视差，再从侧面看一看，原来平面上的像素落在了哪里。

### 试一次完整演示

1. 打开工作台，点 **一键演示** 或按 `D`。22 秒的短片从原始图像开始，依次展示相对深度、彩色点云和虚拟镜头。每个章节均可单独跳转。
2. 在 **深度图** 中开关 **对比原图**，沿前景轮廓拖动分割线。指针或手指停在图像上会显示相对深度。点 **深度选区**，分别试试近景、中景和远景。
3. 进入 **三维点云**，拖拽旋转、滚轮或双指缩放。对「星环彼岸」关闭 **补全遮挡区**，观察宇航员后方出现的缺口。原照片没有记录这部分景物。
4. 回到 **空间预览**，更换运镜轨迹，开启 **景深虚化**，点击想要对焦的物体。开启可选的 **头部追踪** 后，面对摄像头轻轻左右移动。
5. 拖入或粘贴自己的照片，重复以上步骤。**导出作品** 可生成无声循环短片、当前帧、灰度深度图和带颜色的三维点云。深度选区可以另存透明 PNG 或黑白蒙版。

### 本地运行

下载源码并解压。进入含有 `index.html` 的目录，用 Python 3 启动一个只监听本机的静态服务器。

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

在浏览器中打开 [本地工作台](http://127.0.0.1:4173/)。网页使用 ES 模块和 Web Worker，源码目录中的 `index.html` 通过 HTTP 访问。发布版的独立 HTML 可以单独保存，构建方法见下文。

本项目的静态文件已包括模型、运行时、字形、图标和六张场景。运行工作台无需安装 npm 包、申请密钥或启动推理服务器。

### 模型与隐私

- **用户图片** 在本机解码，最长边上限 2304 px。深度估计在独立线程内运行，使用 [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) 的 [8 位量化 ONNX 权重](https://huggingface.co/onnx-community/depth-anything-v2-small) 和 [ONNX Runtime Web](https://github.com/microsoft/onnxruntime/tree/v1.22.0)。首次导入按需读取约 25 MB 的模型和运行时，耗时随设备与网络而变。
- **内置样片** 预先使用 FP32 权重做多尺度、水平翻转融合。首张「星环彼岸」还使用 [BiRefNet Lite](https://github.com/ZhengPeng7/BiRefNet) 前景蒙版和一张单独补绘的背景。其他场景从相邻较远的区域延展颜色。所有镜头移动和视图切换均实时渲染。
- **头部追踪** 需要浏览器授权相机。使用 [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) 定位人脸中心的移动量，不做身份识别，不使用麦克风。关闭追踪、切换场景、切到后台或离开页面会释放视频流。导出内容不含相机影像。
- **数据边界** 页面只请求应用自身的静态文件。导入的图片、工作中的深度图及相机帧保留在设备内，刷新页面会清空已导入的场景。只有内置场景提供演示链接。链接仅包含场景标识和镜头参数。
- **局限** 深度值表示同一画面中相对的远近，无实际测距单位。透明物体、重复纹理、细发丝和遮挡边缘可能误判。点云从单一视角投影得到，背面不可观测。深度选区按距离分层，同一层可以包含多个物体。

### 能导出什么

| 输出 | 内容 |
| --- | --- |
| 循环短片 | 当前路径的一整轮运镜或点云转动，长边上限 1280 或 1920 px |
| 视觉演示 | 四章节讲解，桌面 1920 × 1080，窄屏 1280 × 720，22 秒 |
| 当前画面 | 当前视图 PNG，不含按钮、字幕和对比线 |
| 原始灰度深度图 | 8 位相对深度，近白远黑，不受显示色表和反色影响 |
| 深度选区 | 带透明度的 PNG 和对应的黑白蒙版，可调整边缘过渡 |
| 彩色点云 | 小端二进制 PLY，XYZ 浮点坐标和 RGB 颜色，可在 MeshLab 或 CloudCompare 中打开 |

优先使用 WebCodecs 逐帧编码，目标帧率为 30 fps。编码器由浏览器提供，支持时输出 MP4，其他环境尝试 WebM 或实时录制。实时录制时请保持页面可见。没有视频编码器的浏览器仍可使用图片与 PLY 导出。

### 快捷键

| 按键 | 操作 | 按键 | 操作 |
| --- | --- | --- | --- |
| `1` / `2` / `3` | 空间、深度、点云 | `D` | 视觉演示 |
| `Space` | 播放或暂停 | `S` | 深度选区 |
| `C` | 对比原图 | `F` | 全屏预览 |
| `R` | 恢复当前视图的参数 | `?` | 使用指南 |
| 方向键 | 聚焦画布后调整视角或取样点 | `Esc` | 关闭浮层、退出全屏或退出对比 |

### 开发与验证

推荐 Node.js 20 或更新版本。测试使用 Node.js 自带的测试套件，无第三方测试依赖。

```sh
node --test tests/*.test.mjs
```

重新生成独立 HTML 时才需要安装开发依赖。输出的 `LAYR.html` 含模型与全部资源，约 37 MiB，可以拷贝到演示电脑。

```sh
npm ci
npm run standalone
```

更多实现细节和样片预处理命令见 [实现说明](docs/engineering.md)，场景的图像生成提示词和文件对应关系见 [素材记录](docs/visuals.md)，第三方组件及许可见 [NOTICE](licenses/NOTICE.txt)。

### GitHub Pages

静态入口放在仓库根目录。将 Pages 设为从 `main` 的 `/ (root)` 发布即可，保留 `.nojekyll` 、完整的 `models` 和 `vendor` 目录。部署生效后的入口如下。

- [打开工作台](https://huan1005.github.io/layr-depth-studio/)
- [播放星环彼岸的 22 秒演示](https://huan1005.github.io/layr-depth-studio/#scene=orbit&view=demo&path=orbit)
- [查看霓虹雨夜的深度图](https://huan1005.github.io/layr-depth-studio/#scene=city&view=depth)
- [从点云看海风列车](https://huan1005.github.io/layr-depth-studio/#scene=coast&view=cloud)
