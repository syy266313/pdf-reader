# 英语PDF点读助手 · 开发者文档

## 项目架构

```
PDF文件
   ↓
pdf.js 解析（浏览器本地）
   ↓
extract.js 文本提取（布局还原：按 y 聚类成行、按 x 对齐）
   ↓
结构识别算法（数据行/表头/分区标题/续行分类）
   ↓
数据清洗（音标过滤、词性剥离、折行合并、去重）
   ↓
HTML 界面渲染（分区、释义、搜索、语速、位置记忆）
   ↓
浏览器 TTS 发音（speechSynthesis）
```

**技术栈**：纯前端（HTML + CSS + 原生 JS），pdf.js 解析，Web Speech API 发音，localStorage + IndexedDB 存储，Service Worker 离线缓存。

## 核心算法

### 1. 分区识别（结构性，不依赖关键词）

- 数据行 = 顶格 + 英文字母开头 + 含中文释义或 IPA 音标
- 分区标题 = 顶格 + 中/英文开头 + 无表格标记 + ≤30 字 + **后随数据行**（前瞻确认）
- 英文标题额外要求前有空行（否则是折行单词续写，如 `negotiations`）
- 标题名裁剪尾部冗余词（生词&短语 / Vocabulary 等，取最早出现的后缀词截断）
- 表格表头（含列名 音标/释义/meaning/ipa 等）自动跳过

### 2. 表格识别

- 第一列优先作为英文内容（单词/短语）
- 音标列（`/.../`，含 IPA 字符）不进入词库
- 词性标注（v. / adj. / n. 等）随释义保留显示，不误识别为单词

### 3. 折行处理

- 合并跨行短语：`ongoing` + `negotiations` → `ongoing negotiations`
- 合并中文释义续行：`对立面` 并入 `opposite` 的释义
- 未闭合音标折行残留（`pmənt/`）自动剥离

### 4. 数据保存

- localStorage：阅读位置（按文件名隔离）、最近文件
- IndexedDB：PDF 文件本体（刷新/重开自动恢复，无需重新上传）
- Service Worker：应用壳离线缓存

## 关键文件说明

| 文件 | 职责 |
|---|---|
| `extract.js` | 纯函数提取算法（无 DOM 依赖，可独立测试） |
| `app.js` | pdf.js 调用、布局还原、UI 渲染、存储、发音 |
| `index.html` | 应用壳 + 样式 |
| `sw.js` | 离线缓存（改代码后需 bump `CACHE` 版本） |

## 已解决的问题

- 音标碎片误识别（`dju`/`tr` 被当单词）→ 表格结构识别，只取第一列
- 词性误识别（`adj`/`adv`）→ 释义列整体保留显示
- 折行短语/释义合并 → 续行识别规则
- 换页符（`\f`）误判 → 空行/页首处理
- pdf.js 行文本缩进失真 → 取每页最小 x 为左边界
- ArrayBuffer 被 pdf.js transfer 清空 → 持久化前 `buf.slice(0)` 复制
- IndexedDB keyPath 缺失 / 版本不一致（VersionError）→ 统一 keyPath=name、版本 3
- CSS `display:flex` 覆盖 `hidden` 属性 → 界面切换统一用 classList

## 本地运行与测试

```sh
sh start.sh                 # 启动 http://localhost:8000
```

- 浏览器 `execute_js`：`fetch('test.pdf') → arrayBuffer → PDR.parsePdf` 验证解析
- 算法一致性：`extract.js` 与 Python 版 `build_reader.py` 逻辑对齐，改算法需回归
  真实 PDF（Z20：113 条 / 4 分区）

## 未来规划

**v1.6**
- 更多 PDF 格式测试
- 提升解析稳定性
- 优化手机体验

**v2.0**
- 单词收藏
- 生词本
- 学习记录

**v3.0**
- 可选 DeepSeek API
- AI 解释
- 例句生成
- 发音评分
