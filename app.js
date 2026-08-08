/* app.js — 英语PDF点读助手 PWA 主逻辑
 * 本地解析 PDF（pdf.js）→ extractEntries 提取 → 渲染点读界面。
 * 功能：自动分区、中文释义、音标过滤、折行合并、点击发音、位置记忆、离线可用。
 */
(function () {
  'use strict';

  /* ---------- 全局状态 ---------- */
  var ENTRIES = [];
  var SECTIONS = [];
  var fileName = '';
  var rate = 0.9, voice = null, lastIdx = null;
  var LAST_FILE_KEY = 'pdr_file';
  var DB_NAME = 'pdf-reader-db', STORE = 'files';

  /* ---------- DOM ---------- */
  var uploadEl = document.getElementById('upload');
  var readerEl = document.getElementById('reader');
  var fileInput = document.getElementById('file');
  var pickBtn = document.getElementById('pickBtn');
  var dropZone = document.getElementById('dropZone');
  var parseInfo = document.getElementById('parseInfo');
  var docTitle = document.getElementById('docTitle');
  var metaEl = document.getElementById('meta');
  var searchEl = document.getElementById('search');
  var listEl = document.getElementById('list');
  var chipsEl = document.getElementById('chips');

  /* ---------- pdf.js 配置 ---------- */
  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
  }

  /* ---------- IndexedDB：PDF 文件持久化（刷新/重开不丢） ---------- */
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 3);  // files store 使用 name 作为 keyPath
      req.onupgradeneeded = function () {
        var db = req.result;
        if (db.objectStoreNames.contains(STORE)) db.deleteObjectStore(STORE);
        db.createObjectStore(STORE, { keyPath: 'name' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbPut(name, data) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ name: name, data: data });
        tx.oncomplete = resolve;
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function idbGet(name) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction(STORE).objectStore(STORE).get(name);
        req.onsuccess = function () { resolve(req.result ? req.result.data : null); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  /* ---------- 布局保持：pdf.js 文本项 → 行文本（还原 -layout 效果） ---------- */
  function layoutLines(items) {
    // 页左边界：本页所有文本项的最小 x（数据行顶格，释义续行保留缩进）
    var left = Infinity;
    for (var li = 0; li < items.length; li++) {
      if (items[li].str) {
        var lx = items[li].transform[4];
        if (lx < left) left = lx;
      }
    }
    if (left === Infinity) left = 0;
    var rows = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.str) continue;
      var x = it.transform[4], y = it.transform[5];
      var row = null;
      for (var r = 0; r < rows.length; r++) {
        if (Math.abs(rows[r].y - y) < 3) { row = rows[r]; break; }
      }
      if (!row) { row = { y: y, parts: [] }; rows.push(row); }
      row.parts.push({ x: x, str: it.str, w: it.width || 0 });
    }
    rows.sort(function (a, b) { return b.y - a.y; });
    return rows.map(function (row) {
      row.parts.sort(function (a, b) { return a.x - b.x; });
      var out = '', cursor = left;
      for (var p = 0; p < row.parts.length; p++) {
        var part = row.parts[p];
        var gap = Math.round(part.x - cursor);
        if (gap > 1) out += new Array(Math.min(gap, 60) + 1).join(' ');
        out += part.str;
        cursor = part.x + part.w;
      }
      return out;
    });
  }

  /* ---------- PDF → 条目+分区 ---------- */
  function parsePdf(buffer) {
    return pdfjsLib.getDocument({ data: buffer }).promise.then(function (pdf) {
      var lines = [];
      var pages = [];
      for (var p = 1; p <= pdf.numPages; p++) pages.push(p);
      return pages.reduce(function (chain, p) {
        return chain.then(function () {
          return pdf.getPage(p).then(function (page) {
            return page.getTextContent().then(function (tc) {
              lines.push.apply(lines, layoutLines(tc.items));
              if (p < pdf.numPages) lines.push(''); // 页分隔
            });
          });
        });
      }, Promise.resolve()).then(function () {
        return extractEntries(lines.join('\n'));
      });
    });
  }

  /* ---------- 发音 ---------- */
  function pickVoice() {
    if (!window.speechSynthesis) return;
    var vs = speechSynthesis.getVoices();
    for (var i = 0; i < vs.length; i++) {
      var lang = (vs[i].lang || '').toLowerCase();
      if (lang.indexOf('en-us') === 0) { voice = vs[i]; return; }
    }
    for (var j = 0; j < vs.length; j++) {
      if ((vs[j].lang || '').toLowerCase().indexOf('en') === 0) { voice = vs[j]; return; }
    }
  }
  if (window.speechSynthesis) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }
  function newUtterance(text) {
    var u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = rate;
    if (voice) u.voice = voice;
    return u;
  }
  var keepAliveTimer = null;
  function keepAlive() {
    clearTimeout(keepAliveTimer);
    keepAliveTimer = setTimeout(function () {
      speechSynthesis.pause(); speechSynthesis.resume();
    }, 14000);
  }
  function speak(text) {
    if (!window.speechSynthesis) { alert('当前环境不支持语音朗读'); return; }
    speechSynthesis.cancel();
    var u = newUtterance(text);
    u.onend = keepAlive;
    speechSynthesis.speak(u);
  }

  /* ---------- 匹配（搜索：单词+释义） ---------- */
  function matches(it, q) {
    return !q || (it.w + ' ' + (it.m || '')).toLowerCase().indexOf(q) >= 0;
  }

  /* ---------- 位置记忆 ---------- */
  function posKey() { return 'pdr_idx_' + encodeURIComponent(fileName); }
  function markLast(i, el) {
    lastIdx = i;
    var rows = listEl.querySelectorAll('.row.last');
    for (var r = 0; r < rows.length; r++) rows[r].classList.remove('last');
    if (el) el.classList.add('last');
    try { localStorage.setItem(posKey(), String(i)); } catch (e) {}
    try { history.replaceState(null, '', '#w' + i); } catch (e) {}
  }
  function restoreLast() {
    var idx = null;
    var hm = (location.hash || '').match(/^#w(\d+)$/);
    if (hm) idx = parseInt(hm[1], 10);
    if (idx === null) {
      try {
        var v = localStorage.getItem(posKey());
        if (v !== null) idx = parseInt(v, 10);
      } catch (e) {}
    }
    if (idx !== null && idx >= 0 && idx < ENTRIES.length) {
      lastIdx = idx;
      var el = listEl.querySelector('.row[data-i="' + idx + '"]');
      if (el) {
        el.classList.add('last');
        el.scrollIntoView({ block: 'center' });
        setTimeout(function () { el.classList.add('flash'); }, 300);
      }
    }
  }

  /* ---------- 渲染 ---------- */
  function makeRow(it, i) {
    var b = document.createElement('button');
    b.className = 'row';
    b.dataset.i = String(i);
    var w = document.createElement('span');
    w.className = 'w';
    w.textContent = it.w;
    b.appendChild(w);
    if (it.m) {
      var m = document.createElement('span');
      m.className = 'm';
      m.textContent = it.m;
      b.appendChild(m);
    }
    b.addEventListener('click', function () { speak(it.w); markLast(i, b); });
    return b;
  }

  function render() {
    listEl.innerHTML = '';
    var q = searchEl.value.trim().toLowerCase();
    var total = 0;
    if (!SECTIONS.length) {
      ENTRIES.forEach(function (it, i) {
        if (!matches(it, q)) return;
        total++;
        listEl.appendChild(makeRow(it, i));
      });
    } else {
      SECTIONS.forEach(function (sec, si) {
        var frag = document.createDocumentFragment();
        var shown = 0;
        for (var k = sec.start; k < sec.start + sec.count; k++) {
          var it = ENTRIES[k];
          if (!matches(it, q)) continue;
          shown++;
          frag.appendChild(makeRow(it, k));
        }
        if (!shown) return;
        var h = document.createElement('div');
        h.className = 'sec-head';
        h.id = 'sec-' + si;
        var n = document.createElement('span');
        n.className = 'sec-name';
        n.textContent = sec.t;
        var c = document.createElement('span');
        c.className = 'sec-count';
        c.textContent = shown + ' 个';
        h.appendChild(n);
        h.appendChild(c);
        listEl.appendChild(h);
        listEl.appendChild(frag);
        total += shown;
      });
    }
    if (!total) {
      var d = document.createElement('div');
      d.className = 'empty';
      d.textContent = '没有匹配的单词';
      listEl.appendChild(d);
    }
    if (!q && lastIdx !== null) {
      var el2 = listEl.querySelector('.row[data-i="' + lastIdx + '"]');
      if (el2) { el2.classList.add('last'); el2.scrollIntoView({ block: 'center' }); }
    }
  }

  function renderChips() {
    chipsEl.innerHTML = '';
    if (!SECTIONS.length) { chipsEl.style.display = 'none'; return; }
    chipsEl.style.display = 'flex';
    SECTIONS.forEach(function (sec, si) {
      var c = document.createElement('button');
      c.className = 'chip';
      c.textContent = sec.t + ' ' + sec.count;
      c.addEventListener('click', function () {
        var el = listEl.querySelector('#sec-' + si);
        if (el) el.scrollIntoView({ block: 'start' });
      });
      chipsEl.appendChild(c);
    });
  }

  /* ---------- 进入点读界面 ---------- */
  function showReader(name, entries, sections) {
    fileName = name;
    ENTRIES = entries;
    SECTIONS = sections;
    lastIdx = null;
    docTitle.textContent = '📖 ' + name;
    metaEl.textContent = ENTRIES.length + ' 个单词/短语 · ' +
      (SECTIONS.length ? SECTIONS.length + ' 个分区' : '未分区') +
      ' · 点击播放发音 · 自动记住上次位置';
    uploadEl.classList.add('hidden');
    readerEl.classList.remove('hidden');
    searchEl.value = '';
    renderChips();
    render();
    restoreLast();
  }

  /* ---------- 上传处理 ---------- */
  function handleFile(file) {
    if (!file || !/\.pdf$/i.test(file.name)) {
      parseInfo.textContent = '请选择 PDF 文件';
      return;
    }
    parseInfo.innerHTML = '<span class="spinner"></span> 正在解析 ' + file.name + ' …';
    var reader = new FileReader();
    reader.onload = function () {
      var buf = reader.result;
      // pdf.js 会 transfer 该 ArrayBuffer 给 worker（原 buffer 会被 detach），
      // 所以先复制一份用于 IndexedDB 持久化
      var storeBuf = buf.slice(0);
      parsePdf(buf).then(function (result) {
        idbPut(file.name, storeBuf).catch(function () {});
        try { localStorage.setItem(LAST_FILE_KEY, file.name); } catch (e) {}
        if (!result.entries.length) {
          parseInfo.textContent = '未能从 PDF 提取到单词——可能是扫描件/图片型 PDF。';
          return;
        }
        parseInfo.textContent = '';
        showReader(file.name, result.entries, result.sections);
      }).catch(function (err) {
        parseInfo.textContent = '解析失败：' + (err && err.message ? err.message : err);
        console.error(err);
      });
    };
    reader.onerror = function () { parseInfo.textContent = '文件读取失败'; };
    reader.readAsArrayBuffer(file);
  }

  /* ---------- 启动：自动恢复上次文件 ---------- */
  function autoResume() {
    var last;
    try { last = localStorage.getItem(LAST_FILE_KEY); } catch (e) {}
    if (!last) return;
    idbGet(last).then(function (buf) {
      if (!buf) return;
      parseInfo.innerHTML = '<span class="spinner"></span> 正在恢复上次的 ' + last + ' …';
      parsePdf(buf).then(function (result) {
        if (!result.entries.length) return;
        parseInfo.textContent = '';
        showReader(last, result.entries, result.sections);
      }).catch(function () {});
    }).catch(function () {});
  }

  /* ---------- 事件绑定 ---------- */
  pickBtn.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    if (fileInput.files.length) handleFile(fileInput.files[0]);
    fileInput.value = '';
  });
  document.getElementById('rePick').addEventListener('click', function () { fileInput.click(); });
  document.getElementById('gotoLast').addEventListener('click', restoreLast);
  document.getElementById('playAll').addEventListener('click', function () {
    if (!window.speechSynthesis) { alert('当前环境不支持语音朗读'); return; }
    speechSynthesis.cancel();
    var q = searchEl.value.trim().toLowerCase();
    ENTRIES.forEach(function (it) {
      if (!matches(it, q)) return;
      var u = newUtterance(it.w);
      u.onend = keepAlive;
      speechSynthesis.speak(u);
    });
  });

  var rateBtns = document.querySelectorAll('.rate');
  for (var rb = 0; rb < rateBtns.length; rb++) {
    rateBtns[rb].addEventListener('click', function () {
      for (var x = 0; x < rateBtns.length; x++) rateBtns[x].classList.remove('active');
      this.classList.add('active');
      rate = parseFloat(this.dataset.rate);
    });
  }

  var searchTimer = null;
  searchEl.addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 150);
  });

  /* 拖放上传 */
  if (dropZone) {
    ['dragenter', 'dragover'].forEach(function (ev) {
      dropZone.addEventListener(ev, function (e) {
        e.preventDefault();
        dropZone.classList.add('drag');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dropZone.addEventListener(ev, function (e) {
        e.preventDefault();
        dropZone.classList.remove('drag');
      });
    });
    dropZone.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files.length) {
        handleFile(e.dataTransfer.files[0]);
      }
    });
  }

  /* 供调试/测试：全局暴露 */
  window.PDR = {
    parsePdf: parsePdf,
    extractEntries: window.extractEntries,
    handleFile: handleFile
  };

  autoResume();
})();
