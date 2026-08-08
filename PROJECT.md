# 英语PDF点读助手（English PDF Reader）

> 上传英语单词 PDF，点击单词即可听发音。纯本地解析、自动分区、带中文释义、离线可用。

## 项目目标

解决学生阅读英语 PDF 时遇到生词不会读、需要频繁复制到翻译软件的问题。

## 核心功能

- 上传英语学习 PDF
- 本地解析 PDF 内容
- 自动识别章节/分区结构
- 提取英文单词和短语
- 保留中文释义
- 过滤音标和词性干扰
- 自动合并折行单词和短语
- 点击播放英语发音
- 记录阅读位置
- 关闭重新打开后恢复进度
- 支持 PWA，可添加到主屏幕

## 技术特点

- 纯前端运行
- 无 DeepSeek API 依赖
- 无服务器依赖
- PDF 本地解析（pdf.js）
- 浏览器语音播放（speechSynthesis）

## 当前版本

**v1.5**（PWA 产品化）

## 部署地址

- 线上：<https://syy266313.github.io/pdf-reader/>
- 本地：`http://localhost:8000`（`sh start.sh` 启动）

## 目录结构

```
pdf-reader-pwa/
├── index.html           应用壳（上传区 + 点读界面）
├── app.js               主逻辑（pdf.js 解析 + 布局还原 + UI 渲染）
├── extract.js           核心提取算法（纯函数，结构识别 + 数据清洗）
├── pdf.min.js           pdf.js 解析库（本地化）
├── pdf.worker.min.js    pdf.js worker
├── sw.js                Service Worker（离线缓存 v2）
├── manifest.webmanifest PWA 清单
├── icons/               192/512/苹果 图标
├── start.sh             本地服务器启动脚本
├── PROJECT.md           项目总览（本文件）
├── USER_GUIDE.md        用户指南
└── DEVELOPMENT.md      开发者文档
```

## 项目演进

| 版本 | 内容 |
|---|---|
| v1.0 | Skill 创建：PDF → 可点击发音的单词列表页 |
| v1.1 | PDF 真实测试：表格识别，过滤音标碎片/词性标注 |
| v1.2 | 中文释义 + 阅读位置记忆 |
| v1.3 | 自动分区（阅读 B/C/D 篇、七选五） |
| v1.4 | 去除硬编码，结构性识别，支持不同老师/格式 |
| v1.5 | PWA 产品化：纯前端、跨平台、可添加到主屏幕 |
