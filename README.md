# 英语PDF点读助手 · PWA 版使用说明

一个完全本地运行的网页应用：上传英语单词 PDF，点击单词即可发音。
无任何服务器依赖、无 API、离线可用。

## 功能

- 上传 PDF（点击选择 / 拖拽）→ 本地解析（pdf.js）
- 自动分区（结构性识别任意老师格式的章节标题）
- 中文释义显示、音标过滤、折行短语合并
- 点击单词发音（浏览器原生语音，支持短语）
- ▶ 全部朗读 / 搜索（单词+释义）/ 慢/标准/快 语速
- ↩ 上次位置：自动记住并恢复（关闭应用重开也能回到原位）
- 刷新/重开自动恢复上次打开的 PDF（IndexedDB 本地存储）

## 部署方式（三选一）

### 方式一：手机本地（推荐，PWA 安装）
```sh
sh /var/minis/workspace/pdf-reader-pwa/start.sh
```
然后用手机 Safari 打开 http://localhost:8000 →
分享按钮 → 「添加到主屏幕」→ 桌面图标启动，离线可用。

### 方式二：局域网（电脑访问）
手机和电脑连同一 Wi-Fi，手机浏览器打开 http://localhost:8000 后，
电脑访问 http://<手机IP>:8000（如 http://192.168.1.5:8000）。
电脑端功能完整（无 SW 离线，但页面可用）。

### 方式三：公网托管（全平台完整 PWA）
整个目录是纯静态文件，直接推到 GitHub Pages / Netlify / Vercel /
Cloudflare Pages 即可获得 https + Service Worker 完整 PWA。

## 项目结构

```
pdf-reader-pwa/
├── index.html           应用壳（上传区 + 点读界面）
├── app.js               主逻辑（pdf.js 解析 + 布局还原 + UI）
├── extract.js           核心提取算法（纯函数，与 Python 版一致）
├── pdf.min.js           pdf.js 库（本地化）
├── pdf.worker.min.js    pdf.js worker
├── sw.js                Service Worker（离线缓存 v2）
├── manifest.webmanifest PWA 清单
├── icons/               192/512/苹果 图标
└── start.sh             本地服务器启动脚本
```
