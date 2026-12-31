# 实现说明

## 浏览器内的数据流

```text
图片文件 → Canvas 解码与缩放 → 深度推理 Worker → 相对深度图
  │                                  │
  └─────────── RGB 颜色 ──────────────┤
                                     ├─ 自适应三角网格 → 空间预览 / 运镜 / 景深
                                     ├─ 三维反投影 → 点云预览 / 彩色 PLY
                                     └─ 三档阈值 + 引导滤波 → 透明图 / 蒙版
```

### 估计相对深度

`js/vision.worker.js` 在 Web Worker 中加载 ONNX Runtime Web 的 WASM 后端。单线程配置方便部署到不提供跨源隔离响应头的静态站点。图片长边缩放到 518，短边按比例取最近的 14 的倍数。彩色输入按 RGB 通道分别做归一化，排列为 NCHW。对预测结果取 0.3% 和 99.7% 分位数，裁剪离群值后映射到 0–255。

输入图片始终留在当前页面。网络读取的对象是站点中的程序、内置素材和模型。连续导入时短暂复用模型会话，闲置 90 秒后释放推理线程。相机追踪使用独立的 YuNet 会话，仅处理最新一帧并丢弃上一帧。通过当前脸框中心相对校准点的位移生成相机偏移。

### 投影、遮挡与虚化

`js/geometry.js` 以归一化像素坐标 `u, v` 和相对逆深度 `d` 构造投影。点云先用 `z = 1 / (0.82 + d^0.64 × 0.012 × depth)` 将视线缩放到虚拟深度，再把样本放到三维坐标中。坐标的 X 轴向右、Y 轴向上，近处 Z 值较大。这里的参数只定义展示比例。

空间预览使用右三角不规则网络（RTIN）。深度变化小的区域合并三角形，深度跃变处细分并切断跨物体的面。边界像素会参考附近的 RGB 与相对深度。光栅化前先生成远景的填补层，避免移动视角时把前景边缘拉成长条。WebGL 2 在独立帧缓冲区存储颜色和相对深度，后处理根据焦点与局部深度差计算虚化。无 WebGL 2 的环境可使用精度较低的 Canvas 2D 逆向采样预览。

「星环彼岸」是一组演示专用的分层数据。通过补绘的背景与其深度、原图的主体蒙版和主体深度网格分别投影，处理宇航员背后的大面积遮挡。点云中的「补全遮挡区」控制是否包含这些额外采样点，PLY 顶点数和导出说明也随之改变。其他输入仅使用单张图片的信息，缺失部分无法精确恢复。

### 自动分层

`js/matte.js` 对 64 档深度直方图枚举两个切分点，使用多级 Otsu 方法选取类间方差较大的三组范围。近景占比很小而中景集中在画面中央时，优先展示中景。局部线性引导滤波利用照片的亮度将深度边缘对齐到颜色边缘。两个边界以连续过渡生成透明度。为控制内存，选区计算网格最长边 1536 px、最多 150 万像素。透明度会插值到工作图尺寸，RGB 颜色取自工作图。

### 复现与导出

- `js/studio.js` 调度播放、手动拖动、对比、焦点和资源寿命。
- `js/mesh.worker.js` 为内置场景和导入照片准备同一格式的网格。
- `js/render.js` 包含 WebGL 2 着色器，`js/software.js` 提供 Canvas 2D 兼容模式。
- `js/story.js` 用同一时间轴绘制预览和视频。横构图用下方字幕，竖构图让文字与照片并排。
- `js/output.js` 优先使用 WebCodecs 与 [Mediabunny](https://github.com/Vanilagy/mediabunny) 逐帧输出，最后一帧避开与首帧重复的周期端点。PLY 每个点有三个 32 位浮点数和三个颜色字节，按小端存储。点云预览加入微小的采样抖动减轻条纹，导出使用稳定的网格中心。
- `tools/standalone.mjs` 在构建期捆绑主模块和 Worker，把模型、字体、图像和许可证写入一个 HTML。网页运行时以 Blob URL 读取内嵌资源。

## 重新计算样片

仅修改程序、运行测试或使用工作台时无须执行此步骤。重新准备样片需要 Python 环境和两份额外权重。开发时使用 Python 3.14、NumPy 2.6、OpenCV 5.1 和 ONNX Runtime 1.32。

```sh
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install numpy opencv-python-headless onnxruntime
python3 tools/prepare_depth.py /path/to/model.onnx scenes --edge 1036
python3 tools/prepare_matte.py /path/to/model_fp16.onnx scenes
```

预计算脚本对每张原图和背景分别推理三次。长边 1036 px 的正向、水平翻转结果各占 40%，较小分辨率的结果占 20%。脚本会覆盖样片目录内对应的深度图与蒙版。分割模型仅参与宇航员场景的离线准备。

| 用途 | 上游权重 | SHA-256 |
| --- | --- | --- |
| 用户图片 | [ONNX Community · model_quantized.onnx](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/main/onnx) | `fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d` |
| 本机人脸定位 | [YuNet · 2023mar](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` |
| 样片深度 | [ONNX Community · model.onnx](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/main/onnx) | `afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c` |
| 样片主体蒙版 | [BiRefNet Lite · model_fp16.onnx](https://huggingface.co/onnx-community/BiRefNet_lite/tree/main/onnx) | `d39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402` |

仓库只包含前两项。量化深度模型分为 `models/depth-v2.01.bin` 至 `models/depth-v2.08.bin`，每段单独用 gzip 无损压缩。Worker 使用浏览器的 `DecompressionStream` 读取，按序写入 27,258,801 字节的缓冲区。推理引擎 `vendor/ort-simd.bin` 同样经过 gzip 压缩，解压后直接传给 ONNX Runtime。测试会校验模型与引擎的 SHA-256。服务器应以 JavaScript 类型提供 `.mjs`，按普通二进制文件提供 `.bin`。

## 验证清单

1. 运行 `node --test tests/*.test.mjs`，检查模型、投影、网格、分层与导出格式。
2. 从工作台进入三种视图，拖动分割线和点云，检查触控布局与全屏退出。
3. 导入一张非内置照片，在「视觉原理」核对输入张量尺寸和本机推理时间。
4. 依次导出透明 PNG 和相同选区的蒙版。透明度通道应等同于蒙版的灰度。
5. 导出「一键演示」并播放。使用逐帧编码时，22 秒、30 fps 应产生 660 帧。
6. 静态部署在子路径时，从深度图和点云直达链接测试资源定位。
