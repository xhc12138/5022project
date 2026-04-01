# 部署与开发指南（Mac / Windows）

本项目包含两部分：

- Web 可视化 App（Next.js 15 + React 19）：展示 3D 场景图、视频输入窗口、以及 YOLO-World 推理结果
- Python 推理引擎（FastAPI + YOLO-World）：对视频帧进行开放词汇检测，并返回实体列表给 Web App

默认端口：

- Web App：`http://localhost:3000`
- 推理引擎（Orchestrator 兼容）：`http://127.0.0.1:19080`

## 需要的配置（先配这个）

### 1) Web App 环境变量

Web App 通过本地代理 `/api/plecto/*` 转发到 `PLECTO_ORCHESTRATOR_URL`。

在项目根目录创建 `.env.local`（可选；不创建也能用默认值）：

```
PLECTO_ORCHESTRATOR_URL=http://127.0.0.1:19080
```

### 2) 测试视频资源

测试视频放在：

- `public/test-assets/living_room_test.mp4`

Web App 会从该路径读取视频并抓帧发送到推理引擎。

## 依赖安装

### A. Web App（Mac / Windows）

前置：

- Node.js（建议 18+，本仓库在 Node 22 上验证通过）
- npm（随 Node 自带）

安装依赖（项目根目录）：

```bash
npm install
```

### B. Python 推理引擎（Mac / Windows）

前置：

- Python（建议 3.10+；Windows 上更推荐 3.10/3.11）
- Git（用于安装 CLIP：`git+https://...`）

建议使用虚拟环境（Windows PowerShell / macOS zsh 均适用）：

```bash
python -m venv .venv
```

激活虚拟环境：

- macOS / Linux：

```bash
source .venv/bin/activate
```

- Windows（PowerShell）：

```powershell
.\.venv\Scripts\Activate.ps1
```

安装依赖（CPU 版本，适合无 CUDA 的 Windows / macOS）：

```bash
pip install --upgrade pip
pip install ultralytics opencv-python numpy
pip install fastapi uvicorn python-multipart
pip install git+https://github.com/openai/CLIP.git ftfy
```

备注：

- Apple Silicon（M 系列）会自动尝试使用 `mps`，否则使用 `cpu`
- 如果你处在企业网络/自签证书环境，脚本中已包含下载时的 SSL 兼容处理

## 启动方式（按顺序）

### 1) 启动 Python 推理引擎（必须一直开着）

在项目根目录运行：

```bash
python inference_engine.py
```

健康检查（可选）：

- 打开 `http://127.0.0.1:19080/health` 应返回 `{"status":"ok", ...}`

### 2) 启动 Web 可视化 App

在项目根目录运行：

```bash
npm run dev
```

打开：

- `http://localhost:3000/visualize`

### 3) 进行 YOLO-World 实时推理演示

- 在 `/visualize` 页面看到 “Live Camera Ingest” 视频窗口
- 点击右上角 `Try YOLO-World`
- 3D 视图右上角显示 `REAL-TIME YOLO INFERENCE`，并随视频内容变化更新检测实体

## 常见问题排查

### 1) 点击 Try YOLO-World 没有实时结果

检查推理引擎是否启动：

- `http://127.0.0.1:19080/health`

检查 Web App 是否能连到推理引擎：

- `http://localhost:3000/api/plecto/health`

### 2) 视频窗口黑屏/不显示

- 确认 `public/test-assets/living_room_test.mp4` 存在且能被浏览器解码（H.264 MP4 最稳）
- 访问 `http://localhost:3000/test-assets/living_room_test.mp4` 看是否能直接播放

### 3) Windows 上安装 torch 很慢或失败

优先使用官方 CPU wheels（无 CUDA 时）：

```bash
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
```

