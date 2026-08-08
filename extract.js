/* extract.js — 英语PDF点读助手核心提取算法（纯函数，无 DOM 依赖）
 * 与 build_reader.py v1.4.0 的 extract_entries 逻辑一致：
 * 输入：类 pdftotext -layout 的逐行文本（由 app.js 用 pdf.js 坐标组装）
 * 输出：{ entries: [{w, m}], sections: [{t, start, count}] }
 * 支持任意老师格式：自动分区（结构性识别）、中文释义、音标过滤、折行合并。
 */
(function (global) {
  'use strict';

  var TOKEN_RE = /[A-Za-z]+(?:['\u2019-][A-Za-z]+)*/g;
  var ENTRY_RE = /^[A-Za-z][A-Za-z'’.\-]*(?:\s+[A-Za-z][A-Za-z'’.\-]*)*$/;
  var CHINESE_RE = /[\u4e00-\u9fff]/;
  var PHONETIC_CHARS = new Set('ˌˈːɹɜəʊʌæɒθðʃʒŋɡɑɔɛɪɚ̃'.split(''));

  // 表格表头行的列名（排除用，不当作分区标题）
  var HEADER_WORDS = ['音标', '释义', '中文', '词义', '意思', '发音', '翻译',
    'meaning', 'ipa', 'translation', 'pronunciation', 'phonetic',
    'chinese', 'definition', 'definitions', 'explanation'];
  // 分区标题尾部冗余词（裁剪用）
  var SECTION_SUFFIXES = ['生词', '单词', '短语', '词汇', '汇总', '总结', '复习',
    '资料', '重点', '清单', '列表',
    'vocabulary', 'vocab', 'words', 'phrases', 'review'];

  function hasPhonetic(str) {
    for (var i = 0; i < str.length; i++) {
      if (PHONETIC_CHARS.has(str[i])) return true;
    }
    return false;
  }

  /* 最后一个音标字符之后的索引（无则 -1） */
  function lastPhoneticEnd(str) {
    var end = -1;
    for (var i = 0; i < str.length; i++) {
      if (PHONETIC_CHARS.has(str[i])) end = i + 1;
    }
    return end;
  }

  /* 第一个 "/" 或 "—"(U+2014) 之前的文本 */
  function cutAtMarker(s) {
    var a = s.indexOf('/');
    var b = s.indexOf('\u2014');
    if (a < 0) a = 1e9;
    if (b < 0) b = 1e9;
    var i = Math.min(a, b);
    return i >= 1e9 ? s : s.slice(0, i);
  }

  function modeOf(arr) {
    if (!arr.length) return null;
    var freq = {}, best = arr[0], max = 0;
    for (var i = 0; i < arr.length; i++) {
      freq[arr[i]] = (freq[arr[i]] || 0) + 1;
      if (freq[arr[i]] > max) { max = freq[arr[i]]; best = arr[i]; }
    }
    return best;
  }

  /* 裁剪标题尾部冗余词（取最早出现的后缀词截断） */
  function cleanSectionName(s) {
    var name = s.replace(/^[\s&·|\-—:：;；]+|[\s&·|\-—:：;；]+$/g, '').trim();
    var low = name.toLowerCase();
    var cut = -1;
    for (var i = 0; i < SECTION_SUFFIXES.length; i++) {
      var idx = low.indexOf(SECTION_SUFFIXES[i]);
      if (idx > 0 && (cut < 0 || idx < cut)) cut = idx;
    }
    if (cut > 0) name = name.slice(0, cut);
    name = name.replace(/^[\s&·|\-—:：;；]+|[\s&·|\-—:：;；]+$/g, '').trim();
    return name || s.trim();
  }

  function extractEntries(text) {
    var lines = text.split('\n').map(function (l) { return l.replace(/\s+$/g, ''); });
    var n = lines.length;

    // 单词列起始位置：ASCII 字母开头且含 "/"、"—" 或中文的行，取最左侧缩进众数
    var indents = [];
    for (var i = 0; i < n; i++) {
      var l = lines[i];
      if (/^\s*[A-Za-z]/.test(l) &&
          (l.indexOf('/') >= 0 || l.indexOf('\u2014') >= 0 || CHINESE_RE.test(l))) {
        indents.push(l.length - l.replace(/^\s+/, '').length);
      }
    }
    var word_col = modeOf(indents) || 0;

    function info(idx) {
      var line = lines[idx];
      return [line.trim(), line.length - line.replace(/^\s+/, '').length];
    }

    /* 表格数据行（条目）：顶格 + 英文字母开头 + 含中文/音标 */
    function isData(idx) {
      var s = info(idx)[0];
      return !!s && info(idx)[1] <= word_col && /^[A-Za-z]/.test(s) &&
        (CHINESE_RE.test(s) || hasPhonetic(s));
    }

    /* 表格表头行：含常见列名，或含 "/" 且非字母开头 */
    function isHeaderRow(idx) {
      var s = info(idx)[0];
      if (!s || isData(idx)) return false;
      var low = s.toLowerCase();
      for (var i = 0; i < HEADER_WORDS.length; i++) {
        if (low.indexOf(HEADER_WORDS[i]) >= 0) return true;
      }
      return s.indexOf('/') >= 0 && !/^[A-Za-z]/.test(s);
    }

    /* 分区标题候选：顶格 + 无表格标记 + 较短。
     * 中文开头：顶格非数据行只可能是标题/表头/续行（续行缩进深）→ 候选；
     * 英文开头：紧邻上一行须为空行或文档开头，否则是折行单词续写。 */
    function isTitleCandidate(idx) {
      var info0 = info(idx);
      var s = info0[0], indent = info0[1];
      if (!s || indent > word_col) return false;
      if (s.indexOf('/') >= 0 || s.indexOf('\u2014') >= 0 || hasPhonetic(s)) return false;
      var low = s.toLowerCase();
      for (var i = 0; i < HEADER_WORDS.length; i++) {
        if (low.indexOf(HEADER_WORDS[i]) >= 0) return false;
      }
      if (s.length > 30) return false;
      var first = s.charAt(0);
      if (CHINESE_RE.test(first)) return true;
      if (!/^[A-Za-z]/.test(first)) return false;
      return idx === 0 || !lines[idx - 1].trim();
    }

    /* 标题之后第一个非空、非表头行是否为数据行 */
    function nextDataAfter(idx) {
      var j = idx + 1;
      while (j < n) {
        if (!lines[j].trim()) { j++; continue; }
        if (isHeaderRow(j)) { j++; continue; }
        return isData(j);
      }
      return false;
    }

    // 文档是否为表格型（≥2 个数据行）——纯散文 PDF 不做分区
    var dataCount = 0;
    for (var k = 0; k < n; k++) if (isData(k)) dataCount++;
    var allowSections = dataCount >= 2;

    var rows = [];
    var pending = null;
    var prevBlank = true;
    var rowCount = 0;
    var currentSection = '';

    function closePending() {
      if (pending !== null) rows.push(pending);
      pending = null;
    }

    for (var i = 0; i < n; i++) {
      var line = lines[i];
      var s = line.trim();
      if (!s) { closePending(); prevBlank = true; continue; }
      var indent = line.length - line.replace(/^\s+/, '').length;
      var hasMarker = CHINESE_RE.test(s) || hasPhonetic(s);

      // 0) 分区标题（结构性识别）
      if (allowSections && isTitleCandidate(i) && nextDataAfter(i)) {
        closePending();
        currentSection = cleanSectionName(s);
        prevBlank = false;
        continue;
      }

      // 0.5) 表格表头行 → 跳过
      if (isHeaderRow(i)) { prevBlank = false; continue; }

      // 1) 新行：单词列起始 + ASCII 开头 + 含中文/音标标记
      if (indent <= word_col && /^[A-Za-z]/.test(s) && hasMarker) {
        var cut = cutAtMarker(s).trim();
        if (cut && !CHINESE_RE.test(cut) && !hasPhonetic(cut) && ENTRY_RE.test(cut)) {
          closePending();
          var w = cut.replace(/\.+$/, '');
          var m = '';
          var slash = s.indexOf('/');
          if (slash >= 0) {
            var after = s.slice(slash + 1);
            var close = after.indexOf('/');
            if (close >= 0) {
              m = after.slice(close + 1).trim();
            } else {
              // IPA 未闭合（折行）：去掉尾部音标字符残留
              var e = lastPhoneticEnd(after);
              m = (e >= 0 ? after.slice(e) : after).trim();
            }
          } else if (s.indexOf('\u2014') >= 0) {
            m = s.slice(s.indexOf('\u2014') + 1).trim();
          }
          pending = { w: w, m: m, s: currentSection };
          rowCount++;
          prevBlank = false;
          continue;
        }
      }

      // 2) 中文行：释义续行（跟在行后）或表头/标题
      if (CHINESE_RE.test(s)) {
        if (pending !== null && !prevBlank) {
          pending.m = (pending.m + s).trim();
        } else {
          closePending();
        }
        prevBlank = false;
        continue;
      }

      // 3) IPA 折行残留 → 跳过
      if (hasPhonetic(s)) { prevBlank = false; continue; }

      // 4) 纯英文行 → 表格模式下并入上一行单词（折行短语），否则逐词提取
      if (pending !== null && !prevBlank &&
          (rowCount >= 2 || (allowSections && i > 0 && isData(i - 1)))) {
        TOKEN_RE.lastIndex = 0;
        var toks = s.match(TOKEN_RE) || [];
        if (toks.length >= 1 && toks.length <= 3) {
          pending.w = (pending.w + ' ' + s).trim();
          prevBlank = false;
          continue;
        }
      }
      TOKEN_RE.lastIndex = 0;
      var toks2 = s.match(TOKEN_RE) || [];
      for (var t = 0; t < toks2.length; t++) {
        pending = { w: toks2[t], m: '', s: currentSection };
        rows.push(pending);
      }
      prevBlank = false;
    }
    closePending();

    // 去重（保留首次出现及其释义/分区）
    var seen = {};
    var out = [];
    for (var r = 0; r < rows.length; r++) {
      var key = rows[r].w.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      out.push({ w: rows[r].w, m: rows[r].m, s: rows[r].s });
    }

    // 分区归组
    var sections = [];
    for (var oi = 0; oi < out.length; oi++) {
      var sn = out[oi].s;
      if (!sn) continue;
      if (sections.length && sections[sections.length - 1].t === sn) {
        sections[sections.length - 1].count++;
      } else {
        sections.push({ t: sn, start: oi, count: 1 });
      }
    }

    return { entries: out.map(function (e) { return { w: e.w, m: e.m }; }),
             sections: sections };
  }

  global.extractEntries = extractEntries;
  global.cleanSectionName = cleanSectionName;
})(typeof window !== 'undefined' ? window : this);
