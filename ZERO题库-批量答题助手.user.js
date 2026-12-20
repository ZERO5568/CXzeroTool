// ==UserScript==
// @name         ZERO题库 · 批量答题助手（油猴版本）
// @namespace    https://zeroanswer.local
// @version      1.9.32
// @author       ZeroAnswer
// @description  从课程任务点批量提取题目，结合第三方题库接口给出答案文本与选项，自动勾选或填写，支持自动提交与章节推进。面板可随时暂停、查看进度。
// @license      MIT
// @icon         https://pan-yz.chaoxing.com/favicon.ico
// @match        *://*.chaoxing.com/*
// @match        *://*.edu.cn/*
// @match        *://*.nbdlib.cn/*
// @match        *://*.hnsyu.net/*
// @match        *://*.gdhkmooc.com/*
// @match        *://onlineexamh5new.zhihuishu.com/*
// @match        *://*.zhihuishu.com/*
// @require      https://lib.baomitu.com/blueimp-md5/2.19.0/js/md5.min.js
// @resource     ttf https://www.forestpolice.org/ttf/2.0/table.json
// @connect      cha.gomooc.net
// @connect      pan-yz.chaoxing.com
// @connect      www.forestpolice.org
// @connect      lib.baomitu.com
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_getResourceText
// @grant        unsafeWindow
// @run-at       document-start
// ==/UserScript==

/* ZERO题库 批量答题助手 v1.9.32 · MIT · (c) ZeroAnswer */
(function () {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  function installVueHook() {
    try {
      let host = '';
      try { host = String(location.hostname || ''); } catch (e) {}
      if (!/(^|\.)zhihuishu\.com$/i.test(host)) return;
      if (WIN.__ZERO_VUE_HOOK__) return;
      WIN.__ZERO_VUE_HOOK__ = true;

      const realms = [];
      try { realms.push(Function.prototype); } catch (e) {}
      try {
        if (WIN && WIN.Function && WIN.Function.prototype !== Function.prototype) {
          realms.push(WIN.Function.prototype);
        }
      } catch (e) {}

      realms.forEach((proto) => {
        try {
          if (!proto || proto.__zeroPatched) return;
          const originCall = proto.call;
          if (typeof originCall !== 'function') return;
          const patched = function (...args) {
            const result = originCall.apply(this, args);
            try {

              const ex = args && args[2];
              if (ex) {
                const mod = ex.default;
                if (mod && typeof mod.mixin === 'function' &&
                    /^2\.\d+\.\d+$/.test(String(mod.version || '')) &&
                    !mod.__zeroMixin) {
                  mod.__zeroMixin = true;
                  mod.mixin({
                    mounted() {
                      try { if (this.$el) this.$el['__Ivue__'] = this; } catch (e) {}
                    }
                  });
                }
              }
            } catch (e) {}
            return result;
          };
          proto.__zeroPatched = true;
          proto.call = patched;
        } catch (e) {}
      });
    } catch (e) {}
  }

  installVueHook();

  let IS_TOP = true;
  try { IS_TOP = window === window.top; } catch (e) { IS_TOP = false; }

  const md5hex = (s) => {
    try { return typeof md5 === 'function' ? md5(String(s)) : ''; } catch (e) { return ''; }
  };

  const sleep = (sec) => new Promise((r) => setTimeout(r, Math.max(0, Number(sec) || 0) * 1000));

  const VERSION = '1.9.32';

  const BUILTIN_API = 'https://cha.gomooc.net/cx/search.php';

  const DEFAULT_CONFIG = {
    apiUrl: BUILTIN_API,
    apiToken: '',
    apiNum: 3,
    interval: 1.2,
    similarity: true,
    similarityThreshold: 60,
    letterAnswer: true,
    autoRun: false,
    autoSubmit: true,
    autoSaveDraft: true,
    examAutoSubmit: false,
    submitRate: 85,
    autoNextChapter: true,
    chapterSkipVideo: true,
    chapterAdvance: true
  };

  const CONFIG_FIELDS = [
    {
      key: 'apiToken', label: '题库密钥', type: 'text',
      tip: '填自己的 token 走专属独立服务器（改完自动生效；若仍未生效请手动刷新页面）',
      link: 'https://api.gomooc.net', linkText: '免费获取独立token'
    },
    { key: 'apiNum', label: '输出答案条数', type: 'number', tip: '接口带 &num=N 返回多条答案，逐条匹配选项，1 表示只取一条' },
    { key: 'interval', label: '答题间隔(秒)', type: 'number' },
    { key: 'similarity', label: '相似度匹配', type: 'checkbox' },
    { key: 'similarityThreshold', label: '相似度阈值', type: 'number' },
    { key: 'letterAnswer', label: '兼容字母答案', type: 'checkbox' },
    { key: 'autoRun', label: '进页面自动开始', type: 'checkbox' },
    { key: 'autoSubmit', label: '自动提交（作业/测验）', type: 'checkbox' },
    { key: 'autoSaveDraft', label: '低于阈值时暂存草稿', type: 'checkbox', tip: '填写率不到提交阈值时点「暂存/保存」保住已填答案' },
    { key: 'examAutoSubmit', label: '考试也自动交卷', type: 'checkbox', tip: '考试误交不可回退，默认关闭；勾选后考试场景答完直接交卷' },
    { key: 'submitRate', label: '提交最低填写率(%)', type: 'number' },
    { key: 'autoNextChapter', label: '章节测验后下一节', type: 'checkbox' },
    { key: 'chapterSkipVideo', label: '章节页跳过视频任务点', type: 'checkbox', tip: '开启后完全不播放视频，遇到视频任务点只记一条日志就跳过；关掉则连视频框架也不碰' }
  ];

  let CONFIG = Object.assign({}, DEFAULT_CONFIG, loadConfig());

  function loadConfig() {
    try {
      const raw = GM_getValue('za_config', '');
      if (raw) return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (e) {   }
    try {
      const raw = localStorage.getItem('za_config');
      if (raw) return JSON.parse(raw);
    } catch (e) {   }
    return {};
  }

  function saveConfig() {
    const raw = JSON.stringify(CONFIG);
    try { GM_setValue('za_config', raw); } catch (e) {   }
    try { localStorage.setItem('za_config', raw); } catch (e) {   }
  }

  const STATE = {
    running: false,
    stop: false,
    scene: '',
    records: [],
    logs: [],
    tipActive: false,
    stats: { total: 0, filled: 0, done: 0 }
  };

  function log(text, level) {
    const item = { time: new Date().toLocaleTimeString('zh-CN', { hour12: false }), text, level: level || 'info' };
    STATE.logs.push(item);
    if (STATE.logs.length > 300) STATE.logs.shift();
    if (UI && UI.logBox) {
      try {
        UI.renderLogs();
      } catch (e) {

        try { UI.logBox.textContent = '日志渲染失败：' + (e && e.message ? e.message : e); } catch (x) {   }
      }
    }
    console.log('[ZERO]', text);

    if (!IS_TOP) {
      try { postUp({ __zero: 'log', level: item.level, text: String(text) }); } catch (e) {   }
    }
  }

  const THINK_TIPS = ['正在思考…', '请稍等…', '不要着急…', '马上有结果…', '快了快了…', '很快的…'];
  const NO_MATCH_TIP = '哦豁…这次真没找到，相信下次来我会让你满意的';

  function setTip(text) {
    try {
      STATE.tipActive = true;
      if (UI && UI.statusBox) {
        UI.statusBox.textContent = String(text == null ? '' : text);
        UI.statusBox.classList.add('za-thinking');
      }
    } catch (e) {   }
  }

  function startThinkingTip(prefix) {
    const head = prefix ? prefix + ' ' : '';
    let i = 0;
    setTip(head + THINK_TIPS[0]);

    if (!(UI && UI.statusBox)) log(head + '正在思考…请稍等，马上有结果', 'primary');
    let timer = null;
    try {
      timer = setInterval(() => {
        i = (i + 1) % THINK_TIPS.length;
        setTip(head + THINK_TIPS[i]);
      }, 1800);
    } catch (e) {   }
    return function stopThinkingTip(tail) {
      try { if (timer) clearInterval(timer); } catch (e) {   }
      setTip(tail == null ? head + '完成' : tail);
      STATE.tipActive = false;
      try { if (UI && UI.statusBox) UI.statusBox.classList.remove('za-thinking'); } catch (e) {   }
    };
  }

  function decodeEntities(s) {
    return String(s == null ? '' : s)
      .replace(/&#x([0-9a-f]+);/gi, (m, h) => {
        try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return m; }
      })
      .replace(/&#(\d+);/g, (m, d) => {
        try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return m; }
      })
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&amp;/gi, '&');
  }

  function removeHtml(html) {
    if (html == null) return '';
    return decodeEntities(String(html))
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<((?!img|sub|sup)[^>]+)>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeText(s) {
    return removeHtml(s)
      .replace(/^[A-ZＡ-Ｚa-z][.、．:：)）]\s*/, '')
      .replace(/[\s\u00a0]+/g, '')
      .replace(/[，。；、：""''（）()《》【】!！?？,.;:'"\[\]<>]/g, '')
      .toLowerCase();
  }

  function cleanTitle(s) {
    return String(s || '')
      .replace(/^\s*【[^】]{1,8}】\s*/, '')
      .replace(/\s*（\s*\d+(\.\d+)?\s*分\s*）\s*$/, '')
      .trim();
  }

  function normalizeType(text) {
    const t = String(text || '').replace(/[【】\[\]\s]/g, '');
    if (/多选|X型|多项|不定项/.test(t)) return 'multi';
    if (/判断/.test(t)) return 'judge';
    if (/填空/.test(t)) return 'fill';
    if (/简答|论述|名词解释|计算|问答|分析|综合|材料/.test(t)) return 'essay';
    return 'single';
  }

  const TYPE_CN = { single: '单选', multi: '多选', judge: '判断', fill: '填空', essay: '简答' };

  const API_TYPE_CN = { single: '单选题', multi: '多选题', judge: '判断题', fill: '填空题', essay: '问答题' };
  const API_TYPE_ID = { judge: 10, single: 20, multi: 25, fill: 30, essay: 40 };

  function apiMetaOf(q) {
    return {
      typeCn: API_TYPE_CN[q.type] || String(q.typeText || TYPE_CN[q.type] || '').trim(),
      typeId: API_TYPE_ID[q.type] != null ? API_TYPE_ID[q.type] : ''
    };
  }

  function similarity(a, b) {
    const s1 = String(a || '');
    const s2 = String(b || '');
    if (s1 === s2) return 100;
    if (!s1.length || !s2.length) return 0;
    const m = [];
    for (let i = 0; i <= s1.length; i++) m[i] = [i];
    for (let j = 0; j <= s2.length; j++) m[0][j] = j;
    for (let i = 1; i <= s1.length; i++) {
      for (let j = 1; j <= s2.length; j++) {
        m[i][j] = s1[i - 1] === s2[j - 1]
          ? m[i - 1][j - 1]
          : Math.min(m[i - 1][j - 1] + 1, m[i][j - 1] + 1, m[i - 1][j] + 1);
      }
    }
    const dist = m[s1.length][s2.length];
    const max = Math.max(s1.length, s2.length);
    return Math.round((max - dist) / max * 100);
  }

  function judgeSymbolOf(text) {
    const s = String(text == null ? '' : text);
    if (!s.trim()) return '';

    const hasRight = /[√✓✔☑]/.test(s);
    const hasWrong = /[×✗✘✕╳☒]/.test(s);
    if (hasRight && !hasWrong) return 'true';
    if (hasWrong && !hasRight) return 'false';

    const strip = (v) => v
      .replace(/^[（(【\[{"'“”]+/, '')
      .replace(/[）)】\]}"'“”]+$/, '')
      .trim()
      .toLowerCase();
    const whole = strip(s.replace(/[\s\u00a0]+/g, ''));
    const core = strip(whole.replace(/^[a-z][.、．:：)）]/, ''));

    const bare = strip(String(core).replace(/^[a-z][.、．:：)），,、]?\s*/, '').replace(/^[（(【\[]+/, '').replace(/[）)】\]]+$/, ''));
    const YES = /^(√|✓|✔|☑|对|对的|正确|正确的|是|是的|真|t|true|y|yes|a|1)$/;
    const NO = /^(×|✗|✘|✕|╳|☒|x|错|错的|错误|错误的|否|假|假的|不对|不正确|不是|f|false|n|no|b|0)$/;
    if (YES.test(whole) || YES.test(core) || YES.test(bare)) return 'true';
    if (NO.test(whole) || NO.test(core) || NO.test(bare)) return 'false';

    if (bare.length && bare.length <= 6) {
      if (/不对|不正确|错误|错的|不是|否/.test(bare)) return 'false';
      if (/[√✓✔☑]/.test(bare)) return 'true';
      if (/[×✗✘✕╳☒]/.test(bare)) return 'false';
      if (/[对正确是]/.test(bare)) return 'true';
      if (/[错]/.test(bare)) return 'false';
    }

    const tokens = s.toLowerCase().split(/[^a-z]+/).filter(Boolean);
    for (const t of tokens) {
      if (/^(dui|right|correct|true|yes|ok|zhengque|zheng|tick|check|gou)$/.test(t)) return 'true';
      if (/^(cuo|wrong|error|false|no|cha|cuowu|cuo1|fork|cross|cha1)$/.test(t)) return 'false';
    }
    return '';
  }

  function judgeValue(answer) {
    const s = String(answer || '');

    const sym = judgeSymbolOf(s.replace(/[，,。.;；:：]/g, ' ').trim());
    if (sym) return sym === 'true';

    const wrongSym = /[×✗✘✕╳]/.test(s);
    const rightSym = /[√✓✔☑]/.test(s);
    if (wrongSym && !rightSym) return false;
    if (rightSym && !wrongSym) return true;
    if (/不正确|不对|错误|错的|非|否/.test(s)) return false;
    if (/正确|对的|对$|^对|√/.test(s)) return true;
    if (/(^|[,，])(非|否|错|错误|×|X|不对|不正确|不是|false|False|F|no|0)([,，]|$)/.test(s)) return false;
    if (/(^|[,，])(是|对|正确|确定|√|对的|是的|正确的|true|True|T|yes|1)([,，]|$)/.test(s)) return true;

    return !/错|否|不对|不正确|不是/.test(s);
  }

  const STRONG_SEP_RE = /#{1,}|[;；]|[\r\n]|-{3,}|={3,}|\*{3,}|\+{3,}|\s\|\s/;
  const STRONG_SEP_SPLIT = /#{1,}|[;；]|[\r\n]+|-{3,}|={3,}|\*{3,}|\+{3,}|\s+\|\s+/g;

  function splitAnswer(text, type) {

    let s = decodeEntities(String(text == null ? '' : text)).trim();
    if (!s) return [];

    if (/^\[[\s\S]*\]$/.test(s)) {
      try {
        const arr = JSON.parse(s);
        if (Array.isArray(arr)) {
          const flat = arr.map((x) => String(x).trim()).filter(Boolean);
          if (flat.length === 1) return [flat[0]];
          if (flat.length > 1 && flat.length <= 6) return flat;
        }
      } catch (e) {   }
      const stripped = s.replace(/^\s*\[|\]\s*$/g, '').trim();

      if (!stripped) return [s];
      s = stripped;
    }

    if (type === 'single' || type === 'judge' || type === 'fill' || type === 'essay') return [s];

    if (STRONG_SEP_RE.test(s)) {
      const arr = s.split(STRONG_SEP_SPLIT)
        .map((x) => x.replace(/^[\s"'“”‘’\[\]]+|[\s"'“”‘’\[\]]+$/g, ''))
        .filter((x) => x && matchKey(x) !== '');
      if (arr.length > 1 && arr.length <= 6) return arr;
    }

    if (/\s/.test(s)) {
      let arr = s.split(/\s{2,}/).map((x) => x.trim()).filter(Boolean);
      if (arr.length < 2) arr = s.split(/\s+/).map((x) => x.trim()).filter(Boolean);
      arr = arr.filter((x) => x && matchKey(x) !== '');
      if (arr.length > 1 && arr.length <= 6 && arr.every((x) => x.length <= 30)) return arr;
    }

    if (/[，,、=]/.test(s)) {
      const arr = s.split(/[，,、=]+/)
        .map((x) => x.replace(/^[\s"'“”‘’\[\]]+|[\s"'“”‘’\[\]]+$/g, ''))
        .filter(Boolean);
      const allShort = arr.every((x) => x.length <= 12);
      if (arr.length > 1 && arr.length <= 6 && allShort) return arr;
    }
    return [s];
  }

  function widenFix(s) {
    return decodeEntities(s).replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  }

  function rawKey(s) {
    return widenFix(String(s == null ? '' : s)).replace(/[\s\u00a0\u3000]+/g, '');
  }

  function symbolKey(s) {
    return widenFix(String(s == null ? '' : s))
      .replace(/[\s\u00a0\u3000]+/g, '')
      .replace(/[0-9a-zA-Z\u4e00-\u9fa5]/g, '');
  }

  function isSymbolOnly(s) {
    const k = matchKey(s);
    return k === '' && symbolKey(s).length > 0;
  }

  const NEG_RE = /(^|[^a-z])(not|no|none|neither|never|non|except|exclude|excluding|without|isnt)(?![a-z])|不为|不是|不等|不包含|不含|不属于|不存在|不能|没有|非(?![常法])|未(?![来知])|无(?![法论])/;
  function hasNeg(s) {
    return NEG_RE.test(widenFix(String(s == null ? '' : s)).toLowerCase());
  }

  function containsAtBoundary(hay, needle) {
    if (!hay || !needle || needle.length > hay.length) return false;
    let i = 0;
    while ((i = hay.indexOf(needle, i)) >= 0) {
      const prev = i > 0 ? hay[i - 1] : '';
      const next = hay[i + needle.length] || '';
      if (!/[a-z0-9]/.test(prev) && !/[a-z0-9]/.test(next)) return true;
      i += 1;
    }
    return false;
  }

  function charCoverage(a, b) {
    if (!a || !b) return 0;
    const setB = new Set(Array.from(b));
    if (setB.size < 4) return 0;
    const setA = new Set(Array.from(a));
    let hit = 0;
    setB.forEach((c) => { if (setA.has(c)) hit++; });
    return hit / setB.size;
  }

  const CONNECTORS = ['中的', '之内', '之外', '之间', '之上', '之下', '之前', '之后', '以上', '以下', '除外'];
  function connectorPenalty(a, b) {
    let miss = 0;
    for (const c of CONNECTORS) if (b.indexOf(c) >= 0 && a.indexOf(c) < 0) miss++;
    return miss * 25;
  }

  function matchKey(s) {
    return decodeEntities(s)
      .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/^\s*(参考答案|正确答案|答案|答)\s*[:：]/, '')
      .replace(/^\s*[A-Za-z]\s*[.、．:：)）]\s*/, '')
      .replace(/[\s\u00a0]+/g, '')
      .replace(/[，。；、：""''（）()《》【】!！?？,.;:'"\[\]<>~—\-_/\\|]/g, '')

      .replace(/除去|除掉|删去|去掉|清除/g, '去除')
      .replace(/成份/g, '成分')
      .replace(/其它/g, '其他')
      .toLowerCase();
  }

  function tokensOf(s) {
    const out = [];
    const seen = new Set();
    const push = (t) => {
      if (t && !seen.has(t)) { seen.add(t); out.push(t); }
    };
    String(s || '').replace(/[a-z0-9]+/g, (m) => { push(m); return ' '; });
    const cn = String(s || '').replace(/[^\u4e00-\u9fa5]/g, '');
    for (let i = 0; i + 1 < cn.length; i++) push(cn.slice(i, i + 2));
    if (cn.length === 1) push(cn);
    return out.slice(0, 200);
  }

  function keywordCoverage(a, b) {
    const ta = tokensOf(a);
    if (!ta.length) return 0;
    let hit = 0;
    for (let i = 0; i < ta.length; i++) if (b.indexOf(ta[i]) >= 0) hit++;
    return hit / ta.length;
  }

  function lcsRatio(a, b) {
    const s1 = String(a || '').slice(0, 160);
    const s2 = String(b || '').slice(0, 160);
    if (!s1 || !s2) return 0;
    const prev = new Array(s2.length + 1).fill(0);
    let best = 0;
    for (let i = 1; i <= s1.length; i++) {
      let last = 0;
      for (let j = 1; j <= s2.length; j++) {
        const tmp = prev[j];
        prev[j] = s1[i - 1] === s2[j - 1] ? last + 1 : 0;
        if (prev[j] > best) best = prev[j];
        last = tmp;
      }
    }
    return best / Math.max(s1.length, s2.length);
  }

  function lcsSeqRatio(a, b) {
    const s1 = String(a || '').slice(0, 200);
    const s2 = String(b || '').slice(0, 200);
    if (!s1 || !s2) return 0;
    const m = s2.length;
    let prev = new Array(m + 1).fill(0);
    let cur = new Array(m + 1).fill(0);
    for (let i = 1; i <= s1.length; i++) {
      cur[0] = 0;
      for (let j = 1; j <= m; j++) {
        cur[j] = s1[i - 1] === s2[j - 1]
          ? prev[j - 1] + 1
          : Math.max(prev[j], cur[j - 1]);
      }
      const t = prev; prev = cur; cur = t;
    }
    return prev[m] / Math.max(s1.length, s2.length);
  }

  function looseKey(s) {
    return matchKey(s).replace(/[的地得]/g, '');
  }

  const WEAK_CHAR = /[的地得着过是了在和与或及也就都而并其该这那]/;

  const NOISE_CHAR = /[时中上下内外的之]/;
  function strongTokensOf(s) {
    return tokensOf(s).filter((t) => t.length >= 2 && !WEAK_CHAR.test(t));
  }

  function tokenPrecision(a, b) {
    const all = tokensOf(b).filter((t) => t.length >= 2 && !WEAK_CHAR.test(t));
    if (!a || all.length < 2) return 0;

    const score = (list) => {
      if (list.length < 2) return 0;
      let hit = 0;
      for (const t of list) if (a.indexOf(t) >= 0) hit++;
      return hit / list.length;
    };
    return Math.max(score(all), score(all.filter((t) => !NOISE_CHAR.test(t))));
  }

  function factsOf(text) {
    const s = decodeEntities(String(text == null ? '' : text))
      .toLowerCase()
      .replace(/[“”"'‘’]/g, '')
      .replace(/\s+/g, '');
    const f = new Set();
    if (!s) return f;

    (s.match(/\d+(?:\.\d+)?/g) || []).forEach((n) => f.add('num:' + Number(n)));

    const ge = /大于等于|不小于|不低于|不少于|至少|以上|及以上|≥|>=/.test(s);
    const le = /小于等于|不大于|不超过|不多于|至多|以下|及以下|≤|<=/.test(s);
    if (ge) f.add('cmp:ge');
    if (le) f.add('cmp:le');
    if (!ge && !le && /大于|超过|高于|多于|>/.test(s)) f.add('cmp:gt');
    if (!ge && !le && /小于|低于|少于|不足|</.test(s)) f.add('cmp:lt');
    if (!ge && !le && /等于|相等|==|=/.test(s)) f.add('cmp:eq');

    if (/男/.test(s)) f.add('sex:m');
    if (/女/.test(s)) f.add('sex:f');
    if (/所有|全部|任意|任一|一切|都|每个|均/.test(s)) f.add('quant:all');
    if (/没有|不含|不存在|不包含|不为|不是|无/.test(s) || hasNeg(s)) f.add('neg');

    ['身高', '体重', '年龄', '成绩', '分数', '长度', '宽度', '面积', '体积', '温度', '人数', '次数', '时间', '距离', '速度', '数量', '金额', '比例', '频率']
      .forEach((k) => { if (s.indexOf(k) >= 0) f.add('dim:' + k); });

    if (/记录|行|元组|条目|字段值|列值|数据/.test(s)) f.add('ent:data');
    if (/字段|列名|属性/.test(s)) f.add('ent:field');
    if (/表|关系|视图/.test(s)) f.add('ent:table');
    if (/查询|检索|select|语句|命令/.test(s)) f.add('ent:query');

    ['出生', '入职', '毕业', '及格', '合格', '通过', '上限', '下限', '平均', '最大', '最小']
      .forEach((k) => { if (s.indexOf(k) >= 0) f.add('attr:' + k); });

    return f;
  }

  function factScore(a, b) {
    const fa = factsOf(a);
    if (fa.size < 3) return 0;
    const fb = factsOf(b);
    if (!fb.size) return 0;

    const dirs = ['cmp:ge', 'cmp:le', 'cmp:gt', 'cmp:lt'];
    const hasA = dirs.filter((d) => fa.has(d));
    const hasB = dirs.filter((d) => fb.has(d));
    const up = (list) => list.includes('cmp:ge') || list.includes('cmp:gt');
    const down = (list) => list.includes('cmp:le') || list.includes('cmp:lt');

    if (hasA.length && hasB.length && ((up(hasA) && down(hasB)) || (down(hasA) && up(hasB)))) return 0;

    let hit = 0;
    fa.forEach((f) => { if (fb.has(f)) hit++; });
    let cov = hit / fa.size;

    const nums = [];
    fa.forEach((f) => { if (f.indexOf('num:') === 0) nums.push(f); });
    const numAll = nums.length > 0 && nums.every((n) => fb.has(n));
    if (numAll && cov >= 0.5) cov = Math.max(cov, 0.7);

    if (cov < 0.6) return 0;
    return 60 + 40 * cov;
  }

  function matchScore(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 100;
    let best = 0;
    const short = Math.min(a.length, b.length);
    if (short >= 2 && (containsAtBoundary(b, a) || containsAtBoundary(a, b))) {
      best = Math.max(best, 82 + 18 * (short / Math.max(a.length, b.length)));
    }
    const cov = keywordCoverage(a, b);
    if (cov >= 0.6) best = Math.max(best, 60 + 38 * cov);
    const lcs = lcsRatio(a, b);
    if (lcs >= 0.45) best = Math.max(best, 55 + 40 * lcs);
    const seq = lcsSeqRatio(a, b);
    if (seq >= 0.5) best = Math.max(best, 55 + 40 * seq);
    const sim = similarity(a, b);
    if (sim >= 55) best = Math.max(best, sim * 0.95);
    return Math.min(100, Math.round(best));
  }

  const TIER_CN = { exact: '精准', contain: '包含', keyword: '关键词', pattern: '模式', letter: '字母', semantic: '语义', similar: '近似', symbol: '符号', order: '顺序' };

  function pickOptions(answerText, options, cfg) {
    const list = options || [];
    if (!list.length) return [];

    if (cfg.letterAnswer) {
      const rawAns = widenFix(String(answerText == null ? '' : answerText)).trim();
      const letters = rawAns.replace(/[\s,，;；、.。\[\]{}"'“”‘’]/g, '').toUpperCase();
      const optionsAreLetters = list.some((o) => /^[A-H]$/.test(matchKey(o.text)));
      const lowerAns = letters.toLowerCase();

      const appearedInOption = list.some((o) => matchKey(o.text).indexOf(lowerAns) >= 0);

      const noDup = new Set(letters).size === letters.length;
      const upperOnly = letters === rawAns.replace(/[\s,，;；、.。\[\]{}"'“”‘’]/g, '');

      const dotStart = rawAns.charAt(0) === '.';
      const likeLetterRun = /^[A-H]{1,8}$/.test(letters) && noDup && !appearedInOption && !optionsAreLetters;
      if (likeLetterRun && !dotStart && (upperOnly || letters.length <= 2)) {
        const picked = [];
        for (const ch of letters) {
          const idx = ch.charCodeAt(0) - 65;
          if (list[idx]) picked.push(list[idx]);
        }
        if (picked.length) {
          picked.tier = 'letter';
          return picked;
        }
      }
    }

    const target = matchKey(answerText);

    if (!target) {
      const rk = rawKey(answerText);
      if (!rk) return [];

      let same = list.filter((o) => rawKey(o.text) === rk);

      if (!same.length) {
        const sk = symbolKey(answerText);
        if (sk) same = list.filter((o) => matchKey(o.text) === '' && symbolKey(o.text) === sk);
      }

      if (!same.length) {
        const symbolOpts = list.filter((o) => isSymbolOnly(o.text));
        if (symbolOpts.length === 1) same = symbolOpts;
      }
      if (same.length) {
        same.tier = 'exact';
        return same;
      }
      return [];
    }

    const exact = list.filter((o) => matchKey(o.text) === target);
    if (exact.length) {
      exact.tier = 'exact';
      return exact;
    }

    const threshold = Number(cfg.similarityThreshold) || 60;
    const targetLoose = looseKey(answerText);
    const negAnswer = hasNeg(answerText);
    let best = null;
    for (const opt of list) {
      const key = matchKey(opt.text);
      if (!key) continue;
      const kl = looseKey(opt.text);

      if (negAnswer !== hasNeg(opt.text)) continue;

      let score = matchScore(target, key);
      let tier = 'pattern';
      if (keywordCoverage(target, key) >= 0.7) tier = 'keyword';

      if (targetLoose && kl && (containsAtBoundary(kl, targetLoose) || containsAtBoundary(targetLoose, kl))) {
        const ratio = Math.min(targetLoose.length, kl.length) / Math.max(targetLoose.length, kl.length);
        const s = 82 + 18 * ratio;
        if (s > score) { score = s; tier = 'contain'; }
      }

      const prec = tokenPrecision(targetLoose, kl);
      if (prec >= 0.66) {
        const s = 66 + 30 * prec;
        if (s > score) { score = s; tier = prec >= 0.85 ? 'keyword' : 'pattern'; }
      }

      const semScore = factScore(answerText, opt.text);
      if (semScore > score) { score = semScore; tier = 'semantic'; }

      const cc = charCoverage(target, key);
      if (cc >= 0.8) {
        const s = 70 + 25 * cc;
        if (s > score) { score = s; tier = 'similar'; }
      }

      score = Math.max(0, score - connectorPenalty(target, key));

      if (!best || score > best.score) best = { opt, score, tier };
    }
    if (best && best.score >= threshold) {
      const out = [best.opt];
      out.tier = best.tier;
      out.score = best.score;
      return out;
    }

    return [];
  }

  function request(opts) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({
          method: opts.method || 'GET',
          url: opts.url,
          headers: opts.headers || {},
          data: opts.data,
          timeout: opts.timeout || 30000,
          onload: (res) => resolve({ status: res.status, text: res.responseText, headers: res.responseHeaders || '' }),
          onerror: () => reject(new Error('网络错误')),
          ontimeout: () => reject(new Error('请求超时'))
        });
      } else {
        fetch(opts.url, { method: opts.method || 'GET', headers: opts.headers, body: opts.data })
          .then(async (r) => resolve({ status: r.status, text: await r.text(), headers: '' }))
          .catch((e) => reject(e));
      }
    });
  }

  const API_COOL_MS = 5000;
  const PUBLIC_GAP_MS = 3200;
  let API_COOL_UNTIL = 0;
  let API_LAST_AT = 0;
  let API_LIMIT_UNTIL = 0;
  let API_LIMIT_TEXT = '';

  function buildApiUrl(base, question, meta) {
    const typeCn = (meta && meta.typeCn) || '';
    const typeId = meta && meta.typeId != null ? String(meta.typeId) : '';
    const num = Math.max(1, Math.min(10, Number(CONFIG.apiNum) || 1));
    const token = String(CONFIG.apiToken || '').trim();
    try {
      const u = new URL(base);
      if (token) u.searchParams.set('token', token);
      u.searchParams.set('question', question);
      if (num > 1) u.searchParams.set('num', String(num));
      if (typeCn) u.searchParams.set('type', typeCn);
      if (typeId) u.searchParams.set('typeid', typeId);
      return u.toString();
    } catch (e) {
      return base + (base.includes('?') ? '&' : '?') +
        (token ? 'token=' + encodeURIComponent(token) + '&' : '') +
        'question=' + encodeURIComponent(question) +
        (num > 1 ? '&num=' + num : '') +
        (typeCn ? '&type=' + encodeURIComponent(typeCn) : '') +
        (typeId ? '&typeid=' + encodeURIComponent(typeId) : '');
    }
  }

  function parseApiJson(text) {
    const raw = String(text == null ? '' : text).replace(/^\uFEFF/, '').trim();
    try { return JSON.parse(raw); } catch (e) {   }
    const a = raw.indexOf('{');
    const b = raw.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try { return JSON.parse(raw.slice(a, b + 1)); } catch (e) {   }
    }
    return null;
  }

  function retryAfterSec(headers) {
    const m = /retry-after:\s*(\d+)/i.exec(String(headers || ''));
    return m ? Math.max(0, parseInt(m[1], 10) || 0) : 0;
  }

  function plainText(s) {
    return String(s == null ? '' : s)
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function limitTextOf(json) {
    if (!json) return '';
    const msg = json.msg || {};
    const title = plainText(msg.title);
    const tips = plainText(msg.tips);
    const more = plainText(json.data && json.data[0] && json.data[0].more);
    let text = '';
    if (title) text += title;
    if (tips && tips !== title) text += (text ? '：' : '') + tips;

    const redundant = !more || /^限流提示/.test(more) || more.indexOf(tips) >= 0 || more.indexOf(title) >= 0;
    if (!redundant) text += (text ? '（' : '（') + more + '）';
    return text.trim();
  }

  function markLimited(sec, text) {
    const wait = Math.max(1, Math.min(600, Number(sec) || 0));
    API_LIMIT_UNTIL = Date.now() + wait * 1000;
    API_LIMIT_TEXT = String(text || '').trim() || ('服务器繁忙中，约 ' + wait + ' 秒后重试');
    return { limited: true, waitSec: wait, msg: API_LIMIT_TEXT };
  }

  function apiLimitState() {
    const left = Math.ceil((API_LIMIT_UNTIL - Date.now()) / 1000);
    if (left > 0) return { limited: true, waitSec: left, msg: API_LIMIT_TEXT };
    return { limited: false, waitSec: 0, msg: '' };
  }

  let CONFIG_STORE_RAW = '';
  function syncConfigFromStore() {
    let raw = '';
    try { raw = String(GM_getValue('za_config', '') || ''); } catch (e) { raw = ''; }
    if (!raw) {
      try { raw = String(localStorage.getItem('za_config') || ''); } catch (e) { raw = ''; }
    }
    if (!raw || raw === CONFIG_STORE_RAW) return false;
    let obj = null;
    try { obj = JSON.parse(raw); } catch (e) { obj = null; }
    if (!obj || typeof obj !== 'object') return false;
    CONFIG_STORE_RAW = raw;
    let changed = false;
    ['apiToken', 'apiNum', 'interval', 'similarity', 'similarityThreshold', 'letterAnswer'].forEach((k) => {
      let v = obj[k];
      if (k === 'apiToken' && typeof v === 'string') v = v.trim();
      if (v !== undefined && CONFIG[k] !== v) {
        CONFIG[k] = v;
        changed = true;
      }
    });
    return changed;
  }

  async function callApi(base, question, meta) {
    syncConfigFromStore();

    let wait = API_COOL_UNTIL - Date.now();
    if (!String(CONFIG.apiToken || '').trim()) {
      wait = Math.max(wait, API_LAST_AT + PUBLIC_GAP_MS - Date.now());
    }
    if (wait > 0) await sleep(Math.min(650000, wait) / 1000);
    API_LAST_AT = Date.now();

    let res;
    try {
      res = await request({ url: buildApiUrl(base, question, meta) });
    } catch (e) {
      API_COOL_UNTIL = Date.now() + API_COOL_MS;
      return { ok: false, limited: true, msg: '接口连不上（' + e.message + '），稍后自动重试' };
    }
    if (res.status === 429) {
      const after = Math.min(600, retryAfterSec(res.headers) || 60);
      const body = parseApiJson(res.text);
      const text = limitTextOf(body);
      API_COOL_UNTIL = Date.now() + after * 1000;
      markLimited(after, text || '服务器繁忙中，约 ' + after + ' 秒后重试');
      return { ok: false, limited: true, msg: text || '服务器繁忙中，约 ' + after + ' 秒后重试', waitSec: after };
    }
    if (res.status && res.status >= 500) {
      API_COOL_UNTIL = Date.now() + API_COOL_MS;
      return { ok: false, limited: true, msg: '接口返回 HTTP ' + res.status + '（服务端异常），稍后自动重试' };
    }
    const json = parseApiJson(res.text);
    if (!json) {
      API_COOL_UNTIL = Date.now() + API_COOL_MS;
      return { ok: false, limited: true, msg: '接口返回内容异常（服务器繁忙中），稍后自动重试' };
    }
    if (json.code === 200) return { ok: true, json };
    if (json.code === 429) {

      let after = retryAfterSec(res.headers);
      const more = String((json.data && json.data[0] && json.data[0].more) || '');
      if (!after) {
        const m = /(\d+)\s*秒/.exec(more) || /(\d+)\s*秒/.exec(String((json.msg && json.msg.tips) || ''));
        if (m) after = parseInt(m[1], 10) || 0;
      }
      after = Math.min(600, after || 60);
      const text = limitTextOf(json);
      API_COOL_UNTIL = Date.now() + after * 1000;
      markLimited(after, text);
      return { ok: false, limited: true, msg: text, waitSec: after };
    }
    const msg = (json.msg && (json.msg.title || json.msg)) || '题库未命中';
    return { ok: false, limited: false, msg: String(msg), json };
  }

  async function queryAnswer(question, meta) {

    const base = String(
      (typeof BUILTIN_API === 'string' && BUILTIN_API) || CONFIG.apiUrl || ''
    ).trim();
    if (!base) return { ok: false, msg: '未配置题库接口' };

    const r = await callApi(base, question, meta);
    if (!r.ok) return { ok: false, msg: r.msg, limited: !!r.limited, waitSec: r.waitSec || 0 };

    const json = r.json;
    if (Array.isArray(json.data) && json.data.length) {

      const cands = json.data
        .map((d) => (d && d.answer != null ? String(d.answer).trim() : ''))
        .filter(Boolean);
      if (cands.length) {
        return {
          ok: true,
          raw: cands[0],
          cands,
          answers: splitAnswer(cands[0], ''),
          msg: (json.msg && (json.msg.title || json.msg)) || '命中'
        };
      }
    }
    const msg = (json.msg && (json.msg.title || json.msg)) || '题库未命中';
    return { ok: false, msg: String(msg) };
  }

  let TTF_TABLE = null;
  const FONT_CACHE = new Map();

  function getTtfTable() {
    if (TTF_TABLE) return TTF_TABLE;
    try {
      TTF_TABLE = JSON.parse(GM_getResourceText('ttf') || '{}');
    } catch (e) {
      TTF_TABLE = {};
    }
    if (!Object.keys(TTF_TABLE).length) {

      try {
        const cached = GM_getValue('za_ttf', '');
        if (cached) TTF_TABLE = JSON.parse(cached);
      } catch (e) {   }
    }
    return TTF_TABLE;
  }

  async function ensureTtfTable() {
    if (Object.keys(getTtfTable()).length) return true;
    try {
      const res = await request({ url: 'https://www.forestpolice.org/ttf/2.0/table.json' });
      const obj = JSON.parse(res.text);
      if (obj && Object.keys(obj).length) {
        TTF_TABLE = obj;
        try { GM_setValue('za_ttf', res.text); } catch (e) {   }
        return true;
      }
    } catch (e) {   }
    return false;
  }

  function base64ToBuffer(b64) {
    const data = atob(b64);
    const buf = new ArrayBuffer(data.length);
    const view = new Uint8Array(buf);
    for (let i = 0; i < data.length; i++) view[i] = data.charCodeAt(i);
    return buf;
  }

  function decryptFont(doc) {
    if (!doc) return;
    const els = doc.querySelectorAll('.font-cxsecret');
    if (!els.length) return;
    if (typeof Font_1 !== 'function' || !md5hex('probe')) return;

    let styleEl = null;
    for (const s of doc.querySelectorAll('style')) {
      if (s.textContent && s.textContent.includes('font-cxsecret')) { styleEl = s; break; }
    }
    if (!styleEl) return;

    const m = styleEl.textContent.match(/base64,([\w\W]+?)'/);
    if (!m) return;
    const b64 = m[1];

    let font = FONT_CACHE.get(b64);
    if (!font) {
      try {
        font = new Font_1(base64ToBuffer(b64));
        FONT_CACHE.set(b64, font);
      } catch (e) {
        log('字体解析失败：' + e, 'danger');
        return;
      }
    }

    const table = getTtfTable();
    if (!table || !Object.keys(table).length) {
      log('字体映射表未加载，跳过解密', 'warn');
      return;
    }

    const codes = new Set();
    els.forEach((el) => {
      const t = el.textContent || '';
      for (let i = 0; i < t.length; i++) codes.add(t.charCodeAt(i));
    });

    const map = new Map();
    for (const code of codes) {
      try {
        const glyph = font.codeToGlyph(code);
        if (!glyph) continue;
        const hash = md5hex(JSON.stringify(font.glyphToPath(glyph))).slice(24);
        const real = table[hash];
        if (real != null && real !== code) map.set(code, String.fromCharCode(real));
      } catch (e) {   }
    }

    if (!map.size) {
      log('字体解密未命中映射（可能字体已更新）', 'warn');
      return;
    }

    els.forEach((el) => {
      const html = el.innerHTML;
      let out = '';
      for (let i = 0; i < html.length; i++) {
        const code = html.charCodeAt(i);
        out += map.has(code) ? map.get(code) : html[i];
      }
      el.innerHTML = out;
      el.classList.remove('font-cxsecret');
    });

    log('字体解密完成（映射 ' + map.size + ' 个字符）', 'success');
  }

  function titleOf(el, selector) {
    const node = el.querySelector(selector);
    if (!node) return '';
    const clone = node.cloneNode(true);
    clone.querySelectorAll('.colorShallow, .newZy_TItle, .subject_type').forEach((n) => n.remove());
    return removeHtml(clone.innerHTML);
  }

  function imgUrlOf(node) {
    if (!node) return '';
    let img = null;
    try {
      img = node.tagName === 'IMG' ? node : node.querySelector('img');
    } catch (e) { img = null; }
    if (!img) return '';
    let src = String(
      img.getAttribute('src') || img.getAttribute('data-src') ||
      img.getAttribute('data-original') || img.getAttribute('data-echo') || ''
    ).trim();
    if (!src || /^data:/i.test(src)) return '';
    try { src = new URL(src, (typeof location !== 'undefined' && location.href) || 'https://x/').href; } catch (e) {   }
    return src;
  }

  function readOptionText(container, selector) {
    const node = container.querySelector(selector);
    if (!node) return '';
    const clone = node.cloneNode(true);
    clone.querySelectorAll('.check_answer, .check_answer_dx, .mark_answer, .num_option, img, script, style').forEach((n) => {
      try { n.remove(); } catch (e) {   }
    });
    return removeHtml(clone.innerHTML).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function textOf(node) {
    if (!node) return '';
    const v = node.innerText;
    return String(v != null && v !== '' ? v : (node.textContent || ''));
  }

  function fallbackChoiceOptions(el, titleNodes) {
    const out = [];
    const nodes = titleNodes.filter(Boolean);
    el.querySelectorAll('li').forEach((li) => {
      if (nodes.some((n) => n === li || n.contains(li))) return;
      if (li.querySelector('li')) return;
      const inner = li.querySelector('a.fl.after, a, .fl.after, span');
      const t = removeHtml(textOf(inner || li));
      const img = imgUrlOf(li);
      if (!img && (!t || t.length > 200)) return;
      out.push({ el: li, text: t || '', img });
    });
    return out;
  }

  function cxOptionsOf(el, titleNodes) {
    let opts = [];
    const push = (node, opt) => { if (opt) opts.push(Object.assign({ el: node }, opt)); };

    el.querySelectorAll('[class*="before-after"]').forEach((o) => {
      const t = readOptionText(o, '.fl.after');
      const img = imgUrlOf(o);
      if (t || img) push(o, { text: t || '', label: readOptionText(o, '.fl.before') || '', img });
    });
    if (opts.length) return opts;

    let lis = [];
    try {
      lis = Array.from(el.querySelectorAll('ul.Zy_ulTop > li, ul.Zy_ulTop2 > li, ul[class*="ulTop"] > li'));
    } catch (e) { lis = []; }
    if (!lis.length) {
      try { lis = Array.from(el.querySelectorAll('li')).filter((li) => !li.querySelector('li')); } catch (e) { lis = []; }
    }
    lis.forEach((li) => {
      const body = li.querySelector('.answer_p, .after, div.fl, .option, .option-content');
      let t = body ? readOptionText(li, '.answer_p') || removeHtml(textOf(body)) : '';
      if (!t) t = removeHtml(textOf(li));
      const label = readOptionText(li, 'i.fl, .num_option, .before, .answer_num') || '';
      const img = imgUrlOf(li);

      if (label && t.indexOf(label) === 0) t = t.slice(label.length).replace(/^[、.．:：\s]+/, '');
      if (t || img) push(li.querySelector('a') || li, { text: t || '', label, img });
    });
    if (opts.length) return opts;

    let inputs = [];
    try { inputs = Array.from(el.querySelectorAll('input[type=radio], input[type=checkbox]')); } catch (e) { inputs = []; }
    inputs.forEach((inp) => {
      let node = inp;
      try {
        node = inp.closest('label') || inp.closest('li') || inp.closest('.answerBg') ||
          inp.closest('[class*="before-after"]') || inp.parentElement || inp;
      } catch (e) {   }
      const t = removeHtml(textOf(node));
      push(node, { text: t || '', label: '', img: imgUrlOf(node), input: inp });
    });
    if (opts.length) return opts;

    return fallbackChoiceOptions(el, titleNodes);
  }

  function extractCxTiMu(doc) {
    const list = [];
    doc.querySelectorAll('.TiMu').forEach((el, index) => {
      const titleNode = el.querySelector('.fontLabel') || el.querySelector('.Zy_TItle');
      let title = cleanTitle(titleOf(el, '.fontLabel') || titleOf(el, '.Zy_TItle'));
      if (!title && titleNode) title = cleanTitle(removeHtml(textOf(titleNode)));

      let typeText = removeHtml((el.querySelector('.newZy_TItle') || {}).innerHTML || '');
      if (!typeText) typeText = removeHtml((el.querySelector('.colorShallow') || {}).innerHTML || '');
      if (!typeText) {
        const m = String(title).match(/^\s*【([^】]{1,8})】/);
        if (m) typeText = '【' + m[1] + '】';
      }

      const options = cxOptionsOf(el, [titleNode, el.querySelector('.Zy_TItle')]);

      if (!title) return;
      const type = normalizeType(typeText || title);
      list.push({
        index: index + 1,
        kindOf: 'timu',
        platform: 'cx',
        el,
        doc,
        win: doc.defaultView,
        type,
        typeText,
        title,
        images: zhsImages(el),
        options
      });
    });
    return list;
  }

  function extractCxQuestionLi(doc) {
    const list = [];
    doc.querySelectorAll('.questionLi').forEach((el, index) => {
      let typeText = el.getAttribute('typename') || '';
      if (!typeText) {
        const cs = el.querySelector('.colorShallow');
        typeText = cs ? removeHtml(cs.innerHTML) : '';
      }
      const titleNode = el.querySelector('h3') || el.querySelector('.mark_name');
      let title = cleanTitle(titleOf(el, 'h3') || titleOf(el, '.mark_name'));
      if (!title && titleNode) title = cleanTitle(removeHtml(textOf(titleNode)));

      let options = [];
      el.querySelectorAll('.answerBg').forEach((o) => {
        const t = readOptionText(o, '.answer_p');
        const img = imgUrlOf(o);
        if (t || img) {
          options.push({ el: o, text: t || '', label: readOptionText(o, '.num_option, .before, .answer_num') || '', img });
        }
      });
      if (!options.length) options = cxOptionsOf(el, [titleNode]);

      if (!title) return;
      list.push({
        index: index + 1,
        kindOf: 'li',
        platform: 'cx',
        el,
        doc,
        win: doc.defaultView,
        type: normalizeType(typeText || title),
        typeText,
        title,
        images: zhsImages(el),
        options
      });
    });
    return list;
  }

  let ZHS_EMPTY = [];

  let ZHS_DIAG = [];

  function shadowDomText(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v.trim();
    try {
      if (typeof v.textContent === 'string' && v.textContent.trim()) return v.textContent.trim();
    } catch (e) {   }
    try {
      if (typeof v.innerText === 'string' && v.innerText.trim()) return v.innerText.trim();
    } catch (e) {   }
    try {
      if (typeof v.data === 'string' && v.data.trim()) return v.data.trim();
    } catch (e) {   }
    return '';
  }

  function zhsStemText(el) {

    const nodeA = el.querySelector('.subject_describe div, .smallStem_describe p');
    const tryIvue = (node) => {
      if (!node) return '';
      try {
        const inst = node.__Ivue__;
        const sd = inst && inst._data && inst._data.shadowDom;
        const t = shadowDomText(sd);
        if (t) return t;
      } catch (e) {   }
      return '';
    };
    const t0 = tryIvue(nodeA);
    if (t0) return t0;

    const holders = el.querySelectorAll(
      '.subject_describe, .smallStem_describe, [class*="subject_describe"], [class*="stem_describe"]'
    );
    for (const h of holders) {
      const cand = [h].concat(Array.prototype.slice.call(h.querySelectorAll('*'), 0, 30));
      for (const n of cand) {
        const t = tryIvue(n);
        if (t.length >= 2) return t;
        try {
          if (n.shadowRoot && (n.shadowRoot.textContent || '').trim().length >= 2) {
            return n.shadowRoot.textContent;
          }
        } catch (e) {   }
      }
    }

    const shadows = [];
    collectShadowText(el, shadows, 0);
    if (shadows.length) {
      const t = shadows.join(' ').replace(/\s+/g, ' ').trim();
      if (t.length >= 2) return t;
    }

    const box = holders[0] || el;
    let text = '';
    try {
      const clone = box.cloneNode(true);
      clone.querySelectorAll(
        'ul, ol, li, .nodeLab, .nodeLab2, .node_detail, .label, .option, [class*="option"]'
      ).forEach((n) => { try { n.parentNode.removeChild(n); } catch (e) {   } });
      text = String(clone.textContent || '').replace(/\s+/g, ' ').trim();
    } catch (e) {   }

    if (text.length >= 2 && stripZhsHeader(text).length >= 2) return text;

    let rest = String(textOf(el) || '');
    el.querySelectorAll('[class*="label"], .node_detail, li').forEach((o) => {
      const t = (textOf(o) || '').trim();
      if (t && t.length <= 120) rest = rest.split(t).join(' ');
    });
    return rest.replace(/\s+/g, ' ').trim();
  }

  function collectShadowText(root, out, depth) {
    if (!root || depth > 8) return;
    let kids = [];
    try { kids = Array.from(root.children || []); } catch (e) { return; }
    for (const k of kids) {
      let sr = null;
      try { sr = k.shadowRoot; } catch (e) { sr = null; }
      if (sr) {
        const t = String(sr.textContent || '').trim();
        if (t) out.push(t);
        collectShadowText(sr, out, depth + 1);
      }
      collectShadowText(k, out, depth + 1);
    }
  }

  const ZHS_TYPE_WORD = '(?:单选|多选|判断|填空|简答|论述|不定项|名词解释|计算|综合|材料分析|连线|排序)';

  function stripZhsHeader(text) {
    let t = String(text || '').replace(/\s+/g, ' ').trim();
    let prev;
    do {
      prev = t;
      t = t

        .replace(new RegExp('^(?:第\\s*)?\\d{1,3}(?!\\d)\\s*(?:[.、．]|题)\\s*'), '')

        .replace(new RegExp('^\\d{1,3}(?!\\d)\\s*(?=[【\\[(（]\\s*' + ZHS_TYPE_WORD + ')'), '')

        .replace(new RegExp('^[【\\[(（]\\s*' + ZHS_TYPE_WORD + '[^】\\])）]{0,10}[】\\])）]\\s*'), '')

        .replace(/^[(（]\s*(?:共\s*)?\d+(?:\.\d+)?\s*分\s*[)）]\s*/, '')
        .trim();
    } while (t && t !== prev);
    return t;
  }

  function zhsHeaderType(text) {
    const m = String(text || '').match(
      /[【\[(（]\s*(单选|多选|判断|填空|简答|论述|不定项|名词解释|计算|综合|材料分析|连线|排序)/
    );
    return m ? m[1] : '';
  }

  function zhsOptionText(el) {
    const nodes = el.querySelectorAll('[class*="label"], .node_detail, .answer_item, label, li');
    const out = [];
    const seenText = new Set();
    const seenEl = new Set();
    nodes.forEach((o) => {
      let t = readOptionText(o, '.node_detail');
      if (!t || t.length > 300) t = textOf(o);
      t = cleanTitle(removeHtml(t || '')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

      const img = imgUrlOf(o);

      const hintParts = [];
      try {
        if (o.getAttribute) {
          hintParts.push(o.getAttribute('title') || '', o.getAttribute('aria-label') || '');
          hintParts.push(o.getAttribute('data') || '', o.getAttribute('data-value') || '');
          Array.from(o.attributes || []).forEach((a) => { if (/^data-/i.test(a.name)) hintParts.push(a.value || ''); });
        }
        if (typeof o.className === 'string') hintParts.push(o.className);
        const ic = o.querySelector('[class*="icon"], [class*="ic-"], i, em');
        if (ic && typeof ic.className === 'string') hintParts.push(ic.className);

        o.querySelectorAll('svg, use').forEach((n) => {
          if (!n.getAttribute) return;
          hintParts.push(n.getAttribute('href') || '', n.getAttribute('xlink:href') || '', n.getAttribute('class') || '');
        });
        o.querySelectorAll('[style]').forEach((n) => {
          const st = n.getAttribute('style') || '';
          if (/background|url\(/i.test(st)) hintParts.push(st);
        });
        const ip = o.querySelector('input[type=radio], input[type=checkbox]');
        if (ip) hintParts.push(String(ip.value || ''));
      } catch (e) {   }
      const hint = hintParts.filter(Boolean).join(' ');
      if ((!t || t.length > 300) && !img && !hint) return;
      const key = (t && t.length <= 300) ? t : (img || hint);
      if (seenText.has(key)) return;

      const input = (o.querySelector && o.querySelector('input[type=radio], input[type=checkbox]')) ||
        (o.parentNode && o.parentNode.querySelector ? o.parentNode.querySelector('input[type=radio], input[type=checkbox]') : null);
      const target = (input && input.closest && (input.closest('li, label, .label'))) ||
        (o.closest && o.closest('li, label, .label')) || o;
      if (seenEl.has(target)) return;
      seenText.add(key);
      seenEl.add(target);
      out.push({ el: target, input, text: (t && t.length <= 300) ? t : '', img, hint });
    });
    return out;
  }

  function extractZhs(doc) {
    const list = [];
    ZHS_EMPTY = [];
    ZHS_DIAG = [];
    let blocks = doc.querySelectorAll('.examPaper_subject');
    if (!blocks.length) {
      blocks = doc.querySelectorAll('[class*="examPaper_subject"], [class*="examPaper"], .subject_node');
    }
    if (!blocks.length) {

      const stems = doc.querySelectorAll('[class*="subject_describe"], [class*="stem_describe"]');
      const uniq = [];
      stems.forEach((s) => {
        const b = s.closest('[class*="examPaper"], [class*="subject"], li') || s;
        if (uniq.indexOf(b) < 0) uniq.push(b);
      });
      blocks = uniq;
    }
    blocks.forEach((el, index) => {
      const raw = removeHtml(zhsStemText(el) || '');
      const headerType = zhsHeaderType(raw);
      let title = cleanTitle(stripZhsHeader(raw));
      const typeEl = el.querySelector('.subject_type span, .subject_type, [class*="subject_type"]');
      const typeText = typeEl ? textOf(typeEl) : '';
      let options = zhsOptionText(el);
      if (options.length > 8) options = options.slice(0, 8);

      if (!title || title.length < 2) {
        const sibling = zhsStemFromNearby(el);
        if (sibling) title = cleanTitle(stripZhsHeader(sibling));
      }

      let imgOnly = false;
      if (!title || title.length < 2) {
        const img = el.querySelector('img[alt], img[title]');
        const alt = img ? String(img.getAttribute('alt') || img.getAttribute('title') || '').trim() : '';
        if (alt.length >= 2) title = cleanTitle(alt);
        else imgOnly = !!el.querySelector('img');
      }

      const images = zhsImages(el);
      const stemImages = zhsImages(el.querySelector('.subject_describe, .smallStem_describe') || el);

      const stemless = !title || title.length < 2;
      if (stemless) ZHS_DIAG.push(Object.assign({ index: index + 1, opts: options.length }, zhsBlockInfo(el)));
      if (stemless && options.length < 2 && !images.length) {
        ZHS_EMPTY.push({
          index: index + 1, raw: raw.slice(0, 60), opts: options.length,
          img: imgOnly, skel: zhsBlockSkeleton(el)
        });
        return;
      }
      list.push({
        index: index + 1,
        kindOf: 'zhs',
        platform: 'zhs',
        el,
        doc,
        win: doc.defaultView,
        type: normalizeType(typeText || headerType || title),
        typeText: (typeText || headerType || '').trim(),
        title: stemless ? '' : title,
        stemless,
        images,
        stemImages,

        imageOnly: stemless && !options.length,
        options
      });
    });
    return list;
  }

  function zhsImages(scope) {
    const out = [];
    try {
      scope.querySelectorAll('img').forEach((img) => {
        const src = String(img.getAttribute('src') || img.getAttribute('data-src') || '').trim();
        const alt = String(img.getAttribute('alt') || img.getAttribute('title') || '').trim();
        if (!src && !alt) return;
        if (out.some((x) => x.src === src && x.alt === alt)) return;
        out.push({ src, alt });
      });
    } catch (e) {   }
    return out;
  }

  function zhsBlockInfo(el) {
    const nodeA = el.querySelector('.subject_describe div, .smallStem_describe p') ||
      el.querySelector('.subject_describe, [class*="stem_describe"]');
    let hasIvue = false;
    let sdType = '无';
    let sdLen = -1;
    if (nodeA) {
      try {
        const d = nodeA.__Ivue__ && nodeA.__Ivue__._data;
        hasIvue = !!d;
        const sd = d && d.shadowDom;
        if (sd) {
          sdType = sd.nodeType ? ('节点<' + String(sd.tagName || '').toLowerCase() + '>') : typeof sd;
          sdLen = String(sd.textContent || '').length;
        }
      } catch (e) {   }
    }
    const img = el.querySelector('img');
    let imgSrc = '';
    try { imgSrc = String((img && img.getAttribute('src')) || '').split('/').pop().slice(0, 30); } catch (e) {   }
    return {
      iv: hasIvue ? '有' : '无',
      sdType,
      sdLen,
      img: img ? 1 : 0,
      imgSrc,
      html: zhsBlockHtml(el)
    };
  }

  function zhsBlockHtml(el) {
    try {
      const c = el.cloneNode(true);
      c.querySelectorAll('ul, ol, li, [class*="label"], .node_detail').forEach((n) => {
        try { n.parentNode.removeChild(n); } catch (e) {   }
      });
      return String(c.outerHTML || '').replace(/\s+/g, ' ').slice(0, 300);
    } catch (e) {
      return '';
    }
  }

  function zhsBlockSkeleton(el) {
    const part = [];
    let kids = [];
    try { kids = Array.from(el.querySelectorAll('*')).slice(0, 60); } catch (e) { return ''; }
    for (const k of kids) {
      const tag = String(k.tagName || '').toLowerCase();
      const cls = (typeof k.className === 'string' ? k.className : '').trim().split(/\s+/).slice(0, 2).join('.');
      let shadow = '';
      try { if (k.shadowRoot) shadow = '#open'; } catch (e) { shadow = ''; }

      if (tag.indexOf('-') > 0 || cls || tag === 'img' || tag === 'textarea') {
        part.push(tag + (cls ? '.' + cls : '') + shadow);
      }
      if (part.length >= 12) break;
    }
    return part.join('>');
  }

  function zhsStemFromNearby(el) {
    const pick = (node) => {
      if (!node || !node.tagName) return '';
      let rest = String(textOf(node) || '');
      node.querySelectorAll('[class*="label"], .node_detail, li, .option').forEach((o) => {
        const t = (textOf(o) || '').trim();
        if (t && t.length <= 200) rest = rest.split(t).join(' ');
      });
      const t = stripZhsHeader(rest.replace(/\s+/g, ' ').trim());

      return t.length >= 2 && t.length <= 300 ? t : '';
    };
    const sibs = [el.previousElementSibling, el.nextElementSibling];
    for (const s of sibs) {
      const cls = String((s && s.className) || '');
      if (!s) continue;

      if (!/(stem|describe|title|timu|question|text|content)/i.test(cls)) continue;
      if (/examPaper|nodeLab|option|answer|label/i.test(cls)) continue;
      const t = pick(s);
      if (t) return t;
    }
    const parent = el.parentElement;
    const pCls = String((parent && parent.className) || '');
    if (parent && parent.tagName !== 'BODY' && parent.tagName !== 'HTML' &&
      /(stem|describe|title|timu|question|item)/i.test(pCls) &&
      parent.children && parent.children.length <= 4) {
      const t = pick(parent);
      if (t && t.length <= 300) return t;
    }
    return '';
  }

  function optionTextNear(inp, box) {
    const candidates = [];
    const lb = inp.closest ? inp.closest('label') : null;
    if (lb) candidates.push(lb);
    if (inp.id) {
      try {
        const byFor = inp.ownerDocument.querySelector('label[for="' + String(inp.id).replace(/["\\]/g, '') + '"]');
        if (byFor) candidates.push(byFor);
      } catch (e) {   }
    }
    if (inp.nextElementSibling) candidates.push(inp.nextElementSibling);
    if (inp.parentElement && inp.parentElement !== box) candidates.push(inp.parentElement);

    for (const c of candidates) {
      const t = cleanTitle(removeHtml(textOf(c)));
      if (t && t.length <= 200) return { el: c, text: t };
    }

    const t2 = cleanTitle(removeHtml(inp.parentNode === box ? '' : textOf(inp.parentNode)));
    return t2 && t2.length <= 200 ? { el: inp.parentElement || inp, text: t2 } : null;
  }

  function extractByInputs(doc) {
    const list = [];
    let inputs = [];
    try {
      inputs = Array.from(doc.querySelectorAll('input[type=radio], input[type=checkbox]'));
    } catch (e) { return list; }
    if (inputs.length < 2) return list;

    const byName = new Map();
    inputs.forEach((inp) => {
      const n = inp.getAttribute('name');
      if (!n) return;
      if (!byName.has(n)) byName.set(n, []);
      byName.get(n).push(inp);
    });

    const groups = [];
    byName.forEach((inps) => { if (inps.length >= 2) groups.push(inps); });

    if (!groups.length) {
      const buckets = new Map();
      inputs.forEach((inp) => {
        let box = inp.parentElement;
        let found = null;
        for (let i = 0; i < 8 && box; i++) {
          const n = box.querySelectorAll('input[type=radio], input[type=checkbox]').length;
          if (n >= 2 && textOf(box).length > 4) { found = box; break; }
          box = box.parentElement;
        }
        if (!found) return;
        if (!buckets.has(found)) buckets.set(found, []);
        buckets.get(found).push(inp);
      });
      buckets.forEach((inps) => { if (inps.length >= 2) groups.push(inps); });
    }

    let idx = 0;
    groups.forEach((inps) => {

      let box = inps[0].parentElement;
      while (box && !inps.every((n) => box.contains(n))) box = box.parentElement;
      if (!box) return;

      try {
        if (box.querySelector('input[type=text], input[type=password], select, textarea, button[type=submit]')) return;
        if (box.querySelectorAll('input').length > inps.length * 2) return;
      } catch (e) {   }

      for (let i = 0; i < 4 && box.parentElement; i++) {
        const p = box.parentElement;
        const nP = p.querySelectorAll('input[type=radio], input[type=checkbox]').length;
        if (nP > inps.length) break;
        if (textOf(p).length > textOf(box).length + 300) break;
        box = p;
      }

      const options = [];
      inps.forEach((inp) => {
        const got = optionTextNear(inp, box);
        if (got && options.every((o) => o.el !== got.el)) options.push(got);
      });
      if (options.length < 2) return;

      let title = textOf(box);
      options.forEach((o) => { title = title.split(o.text).join(' '); });
      title = cleanTitle(removeHtml(title));
      if (!title || title.length < 6) return;
      if (/https?:\/\//.test(title)) return;
      if (title.length > 300) title = title.slice(0, 300);

      idx++;
      list.push({
        index: idx,
        kindOf: 'li',
        platform: 'cx',
        el: box,
        doc,
        win: doc.defaultView,
        type: inps[0].type === 'checkbox' || inps[0].getAttribute('type') === 'checkbox' ? 'multi' : 'single',
        typeText: '',
        title,
        options
      });
    });
    return list;
  }

  function extractCxCard(doc) {
    const list = [];
    doc.querySelectorAll('.trans-question-box').forEach((el, index) => {
      const stemNode = el.querySelector('.question-content, .subject, .stem, .question-title, .title, p, div');
      const title = cleanTitle(removeHtml(textOf(stemNode)));
      let typeText = '';
      const m = String(title).match(/^\s*【([^】]{1,8})】/);
      if (m) typeText = '【' + m[1] + '】';

      const options = [];
      el.querySelectorAll('ul.options > li, ul.option > li, .options li').forEach((li) => {
        if (li.querySelector('li')) return;
        const labelEl = li.querySelector('.option-label, .label, em, i');
        const label = labelEl ? String(labelEl.textContent || '').replace(/\s+/g, '') : '';
        const body = li.querySelector('.option-content, .content, .txt, .val, .option-item');
        let rawText = body ? removeHtml(textOf(body)).trim() : removeHtml(textOf(li)).trim();
        if (!body && label && rawText.indexOf(label) === 0) rawText = rawText.slice(label.length);
        const text = rawText.replace(/^[、.．:：\s]+/, '');
        const img = imgUrlOf(li);
        if (!text && !img) return;
        options.push({ el: li, text, label, img });
      });
      if (!title || options.length < 2) return;

      list.push({
        index: index + 1,
        kindOf: 'timu',
        platform: 'cx',
        card: true,
        el,
        doc,
        win: doc.defaultView,
        type: normalizeType(typeText || title),
        typeText,
        title,
        images: zhsImages(el),
        options
      });
    });
    return list;
  }

  function extractQuestions(doc) {
    if (!doc) return [];
    ZHS_EMPTY = [];
    ZHS_DIAG = [];
    const tries = [
      ['.TiMu', extractCxTiMu],
      ['.questionLi', extractCxQuestionLi],
      ['.trans-question-box', extractCxCard],
      ['.examPaper_subject', extractZhs],
      ['[class*="examPaper_subject"], [class*="subject_describe"], [class*="stem_describe"]', extractZhs]
    ];
    for (const [sel, fn] of tries) {
      let has = false;
      try { has = !!doc.querySelector(sel); } catch (e) { has = false; }
      if (!has) continue;
      const got = fn(doc);
      if (got.length) return got;
    }

    const byInput = extractByInputs(doc);
    if (byInput.length) return byInput;
    return [];
  }

  function clickOption(q, opt) {
    const el = opt.el;
    try {
      if (q.kindOf === 'timu') {

        if (el.getAttribute('aria-checked') === 'true') return true;
        el.click();
        return true;
      }
      if (q.kindOf === 'li') {

        if (el.querySelector('.check_answer, .check_answer_dx')) return true;
        el.click();
        return true;
      }
      if (q.kindOf === 'zhs') {
        const input = opt.input ||
          (el.querySelector && el.querySelector('input[type=radio], input[type=checkbox]'));
        const isOn = () => (input
          ? !!input.checked
          : /(^|\s)(active|selected|checked|cur|on)(\s|$)/.test(String(el.className || '')));
        if (isOn()) return true;
        try { el.click(); } catch (e) {   }

        if (input && !input.checked) {
          try {
            input.checked = true;
            const w = el.ownerDocument.defaultView || window;
            input.dispatchEvent(new w.Event('change', { bubbles: true }));
          } catch (e) {   }
        }
        return true;
      }
      el.click();
      return true;
    } catch (e) {
      return false;
    }
  }

  let LAST_TIER = '';

  function judgeHintOf(opt) {
    if (!opt) return '';
    const el = opt.el;
    const parts = [opt.text, opt.hint, opt.img];
    try {
      if (el && el.getAttribute) {
        parts.push(el.getAttribute('aria-label') || '');
        parts.push(el.getAttribute('title') || '');
        parts.push(el.getAttribute('data-value') || '');
      }
      if (el && typeof el.className === 'string') parts.push(el.className);

      if (el && el.querySelectorAll) {
        el.querySelectorAll('img, i, em, [class*="icon"], [class*="ic-"]').forEach((n) => {
          if (n.getAttribute) {
            parts.push(n.getAttribute('src') || '', n.getAttribute('alt') || '', n.getAttribute('title') || '');
          }
          if (typeof n.className === 'string') parts.push(n.className);
        });

        el.querySelectorAll('svg, use').forEach((n) => {
          if (!n.getAttribute) return;
          parts.push(n.getAttribute('href') || '', n.getAttribute('xlink:href') || '');
          parts.push(n.getAttribute('class') || '');
        });

        el.querySelectorAll('[style]').forEach((n) => {
          const st = n.getAttribute('style') || '';
          if (/background|url\(/i.test(st)) parts.push(st);
        });

        Array.from(el.attributes || []).forEach((a) => {
          if (/^data-/i.test(a.name)) parts.push(a.value || '');
        });
      }
      if (opt.input) {
        parts.push(String(opt.input.value || ''));
        const p = opt.input.parentNode;
        if (p && typeof p.className === 'string') parts.push(p.className);
      }
    } catch (e) {   }
    return parts.filter(Boolean).join(' ');
  }

  function judgeOptsOf(q, answer) {
    const want = judgeValue(answer) ? 'true' : 'false';
    for (const opt of (q.options || [])) {
      if (judgeSymbolOf(judgeHintOf(opt)) === want) return [opt];
    }
    return [];
  }

  function matchAnswers(q, answers) {
    if (q.type === 'judge') {
      return (answers || []).map((ans) => ({ ans, opts: judgeOptsOf(q, ans) }));
    }
    return (answers || []).map((ans) => ({ ans, opts: pickOptions(ans, q.options, CONFIG) }));
  }

  function applyMatches(q, matched) {
    const picked = new Set();
    for (const m of matched || []) {
      if (m.opts && m.opts.tier) LAST_TIER = m.opts.tier;
      for (const opt of (m.opts || [])) {
        if (picked.has(opt.el)) continue;
        if (clickOption(q, opt)) picked.add(opt.el);
        if (q.type === 'single') break;
      }
      if (q.type === 'single' && picked.size) break;
    }
    return picked.size;
  }

  function fillChoice(q, answers) {
    return applyMatches(q, matchAnswers(q, answers));
  }

  function judgeOptionsFromDom(q) {
    const el = q.el;
    if (!el || !el.querySelectorAll) return [];
    const mini = (s) => removeHtml(String(s || '')).trim();

    let radios = [];
    try { radios = Array.from(el.querySelectorAll('input[type=radio], input[type=checkbox]')); } catch (e) { radios = []; }
    if (radios.length === 2) {
      return radios.map((r, i) => {
        let node = r;
        try {
          node = r.closest('label') || r.closest('li') || r.closest('.answerBg') ||
            r.closest('[class*="before-after"]') || r.parentElement || r;
        } catch (e) {   }
        return { el: node, input: r, text: mini(textOf(node)) || (i === 0 ? '对' : '错') };
      });
    }

    let nodes = [];
    try {
      nodes = Array.from(el.querySelectorAll('ul > li, [class*="before-after"], .answerBg'));
    } catch (e) { nodes = []; }
    nodes = nodes.filter((n) => {
      if (!n || (n.children && n.children.length > 4)) return false;
      if (n.querySelector && n.querySelector('ul > li')) return false;
      const t = mini(textOf(n));
      return t.length > 0 && t.length <= 24;
    });
    if (nodes.length >= 2) {
      return nodes.slice(0, 2).map((n) => ({ el: n, text: mini(textOf(n)) }));
    }

    let leaves = [];
    try { leaves = Array.from(el.querySelectorAll('span, div, a, label, li, p, em, i')); } catch (e) { leaves = []; }
    const cands = [];
    leaves.forEach((n) => {
      if (n.children && n.children.length) return;
      const t = (n.textContent || '').replace(/\s+/g, '');
      if (!t || t.length > 4) return;
      if (/^[A-Da-d]$/.test(t)) return;
      if (!judgeSymbolOf(t)) return;
      cands.push({ el: n, text: t });
    });
    if (cands.length >= 2) return cands.slice(0, 2);
    return [];
  }

  function fillJudge(q, answers) {
    const truth = judgeValue(answers[0]);
    const want = truth ? '对' : '错';

    if (!q.options || q.options.length < 2) {
      const extra = judgeOptionsFromDom(q);
      const have = new Set((q.options || []).map((o) => o.el));
      const add = (extra || []).filter((o) => o && !have.has(o.el));
      if (add.length) {
        q.options = (q.options || []).concat(add);
        log('第' + q.index + '题判断题选项不全，已从页面补出 ' + add.length + ' 个候选（现共 ' +
          q.options.length + ' 个）', 'warn');
      }
      if (!q.options || !q.options.length) {
        log('第' + q.index + '题判断题页面上找不到对/错选项，需手动作答', 'danger');
        return 0;
      }
    }

    if (q.kindOf === 'timu') {
      for (const opt of q.options) {
        const label = opt.el.getAttribute('aria-label') || '';
        if (label.includes(want + '选择')) return clickOption(q, opt) ? 1 : 0;
      }
    }

    if (q.kindOf === 'li') {
      const flag = truth ? 'true' : 'false';
      for (const opt of q.options) {
        const span = opt.el.querySelector("span[data='" + flag + "']");
        if (!span) continue;
        if (span.classList.contains('check_answer')) return 1;
        const box = span.closest('.answerBg') || opt.el;
        if (box.querySelector('.check_answer')) return 1;
        span.click();
        return 1;
      }
    }

    const flag = truth ? 'true' : 'false';
    for (const opt of q.options) {
      let hit = null;
      try {
        const own = opt.el.getAttribute ? (opt.el.getAttribute('data') || opt.el.getAttribute('data-value') || '') : '';
        if (String(own).toLowerCase() === flag) hit = opt.el;
        if (!hit) hit = opt.el.querySelector("[data='" + flag + "'], [data-value='" + flag + "']");
      } catch (e) { hit = null; }
      if (!hit && opt.input) {
        const v = String(opt.input.value || '').toLowerCase();
        if (v === flag || (flag === 'true' && v === '1') || (flag === 'false' && v === '0')) hit = opt.input;
      }
      if (hit && clickOption(q, opt)) {
        LAST_TIER = 'symbol';
        return 1;
      }
    }

    for (const opt of q.options) {
      if (judgeSymbolOf(judgeHintOf(opt)) !== (truth ? 'true' : 'false')) continue;
      if (clickOption(q, opt)) {
        LAST_TIER = 'symbol';
        return 1;
      }
    }

    const strictZhs = q.platform === 'zhs' || q.kindOf === 'zhs';
    if (!strictZhs && q.options && q.options.length === 2) {
      const opt = q.options[truth ? 0 : 1];
      if (opt && clickOption(q, opt)) {
        LAST_TIER = 'order';
        log('第' + q.index + '题判断题选项认不出对/错（文字与图标都没有标记），按顺序兜底：选第 ' +
          (truth ? 1 : 2) + ' 项「' + String((opt.text || '').slice(0, 6)) + '」', 'warn');
        return 1;
      }
    }

    if (strictZhs) {

      const wantTexts = truth ? ['对', '正确', '是', '√', 'true', 't'] : ['错', '错误', '否', '×', 'false', 'f', '不对', '不正确'];
      for (const opt of q.options) {
        const t = String(opt.text || '').replace(/^[A-Za-z][.、．:：)）]?\s*/, '').replace(/\s+/g, '').trim();
        if (wantTexts.indexOf(t) >= 0 && clickOption(q, opt)) {
          LAST_TIER = 'symbol';
          return 1;
        }
      }
      const seen = (q.options || []).map((o) => '「' + String(o.text || '').slice(0, 8) +
        '」' + String(judgeHintOf(o) || '').slice(0, 30)).join(' / ');
      log('第' + q.index + '题智慧树判断题认不出对/错选项，为免答错这次不点，请手动选一下（选项：' +
        (seen || '无') + '）', 'danger');
      return 0;
    }

    const matched = pickOptions(want, q.options, Object.assign({}, CONFIG, { similarity: false }));
    if (matched.length) return clickOption(q, matched[0]) ? 1 : 0;
    return 0;
  }

  function setEditorValue(win, doc, textarea, value) {
    if (value == null) return false;
    try {
      if (win && win.UE && textarea.name) {
        const editor = win.UE.getEditor(textarea.name);
        if (editor && typeof editor.setContent === 'function') {
          editor.setContent(String(value));
          return true;
        }
      }
    } catch (e) {   }

    try {
      textarea.value = String(value);
      const view = textarea.ownerDocument.defaultView || window;
      textarea.dispatchEvent(new view.Event('input', { bubbles: true }));
      textarea.dispatchEvent(new view.Event('change', { bubbles: true }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function fillText(q, answers) {

    let areas = Array.from(q.el.querySelectorAll('textarea'));
    if (q.platform === 'zhs') {
      const blanks = Array.from(q.el.querySelectorAll('input.blankInput, .blankInput input, input[type="text"]'));
      if (blanks.length) areas = blanks;
    }
    if (!areas.length) return 0;
    let n = 0;
    areas.forEach((ta, i) => {
      const val = answers[i] != null ? answers[i] : answers[0];
      if (val == null) return;

      if (isSymbolOnly(val)) return;
      if (ta.tagName === 'INPUT') {
        ta.focus();
        ta.value = String(val);
        ta.dispatchEvent(new q.win.Event('input', { bubbles: true }));
        ta.dispatchEvent(new q.win.Event('change', { bubbles: true }));
        n++;
        return;
      }
      if (setEditorValue(q.win, q.doc, ta, val)) n++;
    });
    return n;
  }

  function fillQuestion(q, answers) {
    if (!answers || !answers.length) return 0;
    if (q.type === 'single' || q.type === 'multi') return fillChoice(q, answers);
    if (q.type === 'judge') return fillJudge(q, answers);
    if (q.type === 'fill' || q.type === 'essay') return fillText(q, answers);
    return 0;
  }

  function collectIframes(rootDoc, crossInfo) {
    const out = [];
    const walk = (doc, depth) => {
      if (depth > 4) return;
      let frames = [];
      try { frames = Array.from(doc.querySelectorAll('iframe')); } catch (e) { return; }
      for (const f of frames) {
        let d = null;
        let w = null;
        try {
          d = f.contentDocument;
          w = f.contentWindow;
        } catch (e) {   }
        if (!d || !w) {
          if (crossInfo) crossInfo.push(f.getAttribute('src') || '(无src)');
          continue;
        }
        out.push({ el: f, doc: d, win: w });
        walk(d, depth + 1);
      }
    };
    walk(rootDoc, 0);
    return out;
  }

  function isWorkFrame(frame) {
    try {
      if (frame.doc.querySelector('.TiMu, .questionLi, .examPaper_subject')) return true;

      if (frame.doc.querySelector('[class*="examPaper"], [class*="subject_describe"], [class*="stem_describe"], .answerCard, [class*="answerCard"]')) return true;

      if (frame.doc.querySelectorAll('input[type=radio], input[type=checkbox]').length >= 2) return true;
    } catch (e) {   }
    const src = frame.el.getAttribute('src') || '';
    return /(api\/work|work\/doHomeWork|work\/dowork|work\/view|exam-ans|exam\/test|stuExamWeb|onlineexam)/.test(src);
  }

  function frameFinished(frame) {
    try {
      const parent = frame.el.parentElement;
      if (parent && /ans-job-finished/.test(String(parent.className || ''))) return true;
      if (frame.el.closest && frame.el.closest('[class*="ans-job-finished"]')) return true;
    } catch (e) {   }
    const doc = frame.doc;
    let marks = 0;
    let hasQ = false;
    try {
      marks = doc.querySelectorAll('.check_answer, .check_answer_dx').length;
      hasQ = !!doc.querySelector('.TiMu, .questionLi');
    } catch (e) {   }

    const text = textOf(doc.body);
    const progLike = /已完成\s*\d+\s*(\/|题|个)/.test(text);
    const statusDone = /已交卷|已批阅|待批阅|已提交|提交成功/.test(text) ||
      (!progLike && /已完成|已通过/.test(text));
    if (hasQ && !marks) {
      return statusDone && /查看解析|正确答案|参考答案|我的答案|你的答案|得分|成绩/.test(text);
    }
    return statusDone;
  }

  async function waitForDocReady(doc, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        if (doc.readyState === 'complete') {
          await sleep(0.8);
          return true;
        }
      } catch (e) { return false; }
      await sleep(0.3);
    }
    return false;
  }

  function srcOfFrame(frame) {
    try { return String((frame.el && frame.el.getAttribute && frame.el.getAttribute('src')) || ''); } catch (e) { return ''; }
  }

  function mediaKindOf(frame) {
    const src = srcOfFrame(frame);
    try {
      if (frame.doc && frame.doc.querySelector('video')) return 'video';
      if (frame.doc && frame.doc.querySelector('#panView')) return 'ppt';
    } catch (e) {   }
    if (/(ananas\/modules\/video|insertcourseware|multimedia|\.mp4|video\/index)/i.test(src)) return 'video';
    if (/(ananas\/modules\/(doc|ppt)|#panView|office|pdfjs)/i.test(src)) return 'ppt';
    return '';
  }

  function skipVideo(frame) {
    const src = srcOfFrame(frame);
    const hasVideo = (() => {
      try { return !!frame.doc.querySelector('video'); } catch (e) { return false; }
    })();
    log('跳过视频任务点' + (hasVideo ? '（播放器已加载，未播放）' : '（播放器没加载也直接跳过）'), 'primary');
    return true;
  }

  function finishPpt(frame) {
    try {
      const doc = frame.doc;
      const pan = doc.querySelector('#panView');
      const tdoc = (pan && pan.contentDocument) || doc;
      const twin = (pan && pan.contentWindow) || frame.win;
      const h = Math.max(
        (tdoc.body && tdoc.body.scrollHeight) || 0,
        (tdoc.documentElement && tdoc.documentElement.scrollHeight) || 0
      );
      try { twin.scrollTo({ top: h, behavior: 'smooth' }); } catch (e) {   }
      try {
        if (tdoc.documentElement) tdoc.documentElement.scrollTop = h;
        if (tdoc.body) tdoc.body.scrollTop = h;
      } catch (e) {   }
      log('PPT/文档任务点：已翻到最后一页', 'primary');
      return true;
    } catch (e) {
      log('PPT/文档任务点处理失败：' + (e && e.message ? e.message : e), 'warn');
      return false;
    }
  }

  function clearMediaTimers() {
    STATE.mediaTimers = [];
  }

  const JUNK_FRAME_RE = /(captcha|gtimg|gstatic|google|doubleclick|googlesyndication|beacon|analytics|turing\.)/i;

  function crossFrames() {
    const out = [];
    let frames = [];
    try { frames = Array.from(document.querySelectorAll('iframe')); } catch (e) { return out; }
    frames.forEach((f) => {
      const src = String((f.getAttribute && f.getAttribute('src')) || '');
      if (JUNK_FRAME_RE.test(src)) return;
      let ok = false;
      try { ok = !!(f.contentDocument && f.contentDocument.body); } catch (e) { ok = false; }
      if (!ok) out.push(f);
    });
    return out;
  }

  async function delegateToCrossFrames(opts) {
    const frames = crossFrames();
    if (!frames.length) return;

    STATE.frameReady = 0;
    STATE.frameDone = 0;
    STATE.frameTotal = 0;
    STATE.frameFilled = 0;

    frames.forEach((f) => {
      try { f.contentWindow.postMessage({ __zero: 'cmd', action: 'ping' }, '*'); } catch (e) {   }
    });
    await sleep(1.5);
    if (!STATE.frameReady) return;

    log('发现 ' + STATE.frameReady + ' 个跨域框架已就绪，已下发指令（由框架内实例作答）', 'primary');
    frames.forEach((f) => {
      try {
        f.contentWindow.postMessage({ __zero: 'cmd', action: 'run', dryRun: !!opts.dryRun }, '*');
      } catch (e) {   }
    });

    await sleep(1);
    const expect = Math.max(0, STATE.frameReady || 0);
    const deadline = Date.now() + 120000;
    let lastChange = Date.now();
    let lastDone = STATE.frameDone;

    while (!STATE.stop && Date.now() < deadline) {
      if (expect > 0 && STATE.frameDone >= expect) break;
      if (STATE.frameDone !== lastDone) { lastDone = STATE.frameDone; lastChange = Date.now(); }
      if (Date.now() - lastChange > (expect > 0 ? 20000 : 8000)) break;
      await sleep(1);
    }

    if (STATE.frameTotal) {
      STATE.stats.total += STATE.frameTotal;
      STATE.stats.filled += STATE.frameFilled;
      log('跨域框架汇总：识别 ' + STATE.frameTotal + ' 题，填写 ' + STATE.frameFilled + ' 题',
        STATE.frameFilled ? 'success' : 'warn');
    } else if (STATE.frameDone) {
      log('跨域框架内未发现题目（' + STATE.frameDone + ' 个框架已回报）', 'warn');
    } else {
      log('跨域框架未回报结果（可能它没加载到脚本，或页面已刷新）', 'warn');
    }
    if (UI && UI.renderStatus) UI.renderStatus();
  }

  function pushRecord(q, answers, status) {
    const shown = String(q.title || '').trim() || ('（无题干）' + queryTextOf(q));
    STATE.records.push({
      no: STATE.records.length + 1,
      type: TYPE_CN[q.type] || q.type,
      title: shown.length > 60 ? shown.slice(0, 60) + '…' : shown,
      answer: (answers || []).join(' / '),
      status
    });
    if (UI && UI.renderRecords) UI.renderRecords();
  }

  function optionTexts(q, withLabel) {
    const wantLabel = withLabel !== false;
    const out = [];
    (q.options || []).forEach((o, i) => {
      const raw = String(o.text || '').replace(/\s+/g, ' ').trim();
      const m = raw.match(/^([A-Za-z]|\d{1,2})\s*[.、．)）]\s*(.*)$/);
      const body = (m ? m[2] : raw).trim();
      const isUrl = /^https?:\/\//i.test(body);

      if (body && (isUrl ? body.length > 300 : body.length > 80)) return;
      const img = o.img || imgUrlOf(o.el);
      const val = body || img;
      if (!val) return;
      const own = String(o.label || '').replace(/[\s.、．)）]+/g, '');
      const label = own || (m ? m[1] : String.fromCharCode(65 + i));
      if (!wantLabel) { out.push(val); return; }
      out.push(label + '. ' + val);
    });
    return out;
  }

  function stemImageUrls(q) {
    const list = (q.stemImages && q.stemImages.length) ? q.stemImages : (q.images || []);
    const out = [];
    list.forEach((x) => {
      const s = String((x && x.src) || '').trim();
      if (s && out.indexOf(s) < 0) out.push(s);
    });
    return out.slice(0, 2);
  }

  function stripQueryNoise(text) {
    const TYPE_W = '(?:单选|多选|判断|填空|简答|问答|论述|不定项|名词解释|计算|综合|材料分析|连线|排序|其他)';
    let t = String(text || '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < 2; i++) {
      t = t

        .replace(/^\s*\d{1,3}\s*[.．、)）]\s*/, '')

        .replace(new RegExp('^\\s*\\d{1,3}\\s*(?=[【\\[(（]\\s*' + TYPE_W + ')'), '')

        .replace(new RegExp('^[【\\[(（]\\s*' + TYPE_W + '[^】\\])）]{0,14}[】\\])）]\\s*'), '')

        .replace(/^[(（]\s*(?:共\s*)?\d+(?:\.\d+)?\s*分\s*[)）]\s*/, '')
        .trim();
    }

    t = t
      .replace(new RegExp('\\s*[(（]\\s*' + TYPE_W + '[^)）]{0,14}[)）]\\s*$'), '')
      .replace(/\s*[(（]\s*(?:共\s*)?\d+(?:\.\d+)?\s*分\s*[)）]\s*$/, '')
      .trim();
    return t;
  }

  function queryTextOf(q) {
    const clean = stripQueryNoise(q.title);

    const title = clean.length >= 2 ? clean : String(q.title || '').trim();
    const typeCn = String((apiMetaOf(q) || {}).typeCn || '').trim();
    const tag = typeCn ? '【' + typeCn + '】' : '';
    const opts = optionTexts(q);
    const stemImgs = stemImageUrls(q);
    if (!title) {

      const parts = (tag ? [tag] : []).concat(opts.slice(0, 8), stemImgs);
      return parts.join(' ') || String(q.imgAlt || '').trim();
    }
    const head = tag + title;
    if (!opts.length) return (head + ' ' + stemImgs.join(' ')).trim().slice(0, 320);
    const full = head + ' ' + opts.slice(0, 8).join(' ');
    if (full.length <= 320) return full;

    return (head.slice(0, 200) + ' ' + opts.slice(0, 8).join(' ')).slice(0, 320);
  }

  function queryVariants(q) {
    const out = [];
    const push = (s) => {
      let v = String(s || '').replace(/\s+/g, ' ').trim();
      if (v.length > 320) v = v.slice(0, 320);
      if (v.length >= 2 && out.indexOf(v) < 0) out.push(v);
    };
    const title = stripQueryNoise(q.title);
    const titled = title.length >= 2 ? title : '';
    const opts = optionTexts(q);
    const optsPlain = optionTexts(q, false);
    push(queryTextOf(q));
    if (titled && opts.length) push((titled + ' ' + opts.slice(0, 8).join(' ')).slice(0, 320));
    if (titled && optsPlain.length) push((titled + ' ' + optsPlain.slice(0, 8).join(' ')).slice(0, 320));
    if (titled) push(titled);
    if (optsPlain.length) push(opts.slice(0, 8).join(' ') || optsPlain.join(' '));
    if (!titled && q.imgAlt) push(q.imgAlt);
    return out.slice(0, 5);
  }

  async function answerQuestions(questions, options) {
    const opts = options || {};
    let filled = 0;

    for (const q of questions) {
      if (STATE.stop) break;
      STATE.stats.total++;

      const lim = apiLimitState();
      if (lim.limited) {
        log('第' + q.index + '题先跳过（服务器繁忙中，约 ' + lim.waitSec + ' 秒后重试）：' + lim.msg, 'warn');
        pushRecord(q, [], '繁忙跳过');
        continue;
      }

      if (!q.options.length && q.type !== 'fill' && q.type !== 'essay' && q.type !== 'judge') {
        const imgs = q.images || [];
        if (imgs.length) {
          log('第' + q.index + '题选项是图片（' + imgs.length + ' 张），需手动作答', 'warn');
          pushRecord(q, [], '图片题（需手动）');
        } else {
          log('第' + q.index + '题没有选项，跳过', 'warn');
          pushRecord(q, [], '无选项');
        }
        continue;
      }

      const variants = queryVariants(q);
      if (!variants.length) {
        const img = (q.stemImages && q.stemImages[0]) || (q.images && q.images[0]) || null;
        log('第' + q.index + '题题干和选项都是图片，没有可检索的文字' +
          (img && img.src ? '（题干图：' + img.src + '）' : '') + '，需手动作答', 'warn');
        pushRecord(q, [], '图片题（需手动）');
        continue;
      }
      const isChoice = q.type === 'single' || q.type === 'multi';
      if (!String(q.title || '').trim()) {
        log('第' + q.index + '题题干是图片/未渲染，改用选项文字搜题' +
          (q.images && q.images.length ? '（本块含 ' + q.images.length + ' 张图）' : ''), 'warn');
      }

      let pick = null;
      let cands = [];
      let usedQuery = variants[0];
      let lastMsg = '';
      let limitedHit = false;
      const meta = apiMetaOf(q);

      const stopTip = startThinkingTip('第' + q.index + '/' + questions.length + '题');
      for (let vi = 0; vi < variants.length; vi++) {
        if (vi) await sleep(Math.max(0.4, Math.min(1.2, CONFIG.interval)));
        if (STATE.stop) break;
        const res = await queryAnswer(variants[vi], meta);
        if (!res.ok) {
          lastMsg = res.msg || '未命中';

          if (res.limited) { limitedHit = true; break; }
          continue;
        }

        const list = (res.cands && res.cands.length) ? res.cands : [res.raw];
        let local = null;
        for (const cand of list) {
          const text = decodeEntities(cand).trim();
          let answers = splitAnswer(cand, q.type);

          if (answers.length > 1 && pickOptions(text, q.options, CONFIG).tier === 'exact') answers = [text];

          if (!isChoice) {

            if (q.type === 'judge') {
              const jm = matchAnswers(q, answers);
              const jHit = jm.some((m) => m.opts.length);
              const jRank = jHit ? 1000 : 0;
              if (!local || jRank > local.rank) {
                local = { answers, matched: jm, rank: jRank, candText: text, full: jHit, strong: jHit, idx: list.indexOf(cand) + 1 };
              }
              if (jHit) break;
              continue;
            }
            local = { answers, matched: null, candText: text, rank: 0, full: false, strong: false, idx: 1 };
            break;
          }

          const matched = matchAnswers(q, answers);
          const hitCount = matched.filter((m) => m.opts.length).length;
          const full = matched.length > 0 && hitCount === matched.length;
          const strong = full && matched.every((m) => (m.opts.score || 0) >= 90);
          const scoreSum = matched.reduce((s, m) => s + (m.opts.score || 0), 0);
          const rank = (full ? 10000 : 0) + hitCount * 1000 + scoreSum;
          if (!local || rank > local.rank) {
            local = { answers, matched, rank, candText: text, full, strong, idx: list.indexOf(cand) + 1 };
          }
          if (strong) break;
        }
        if (local && (!pick || local.rank > pick.rank)) {
          pick = local;
          cands = list;
          usedQuery = variants[vi];
        }

        if (pick && pick.strong) break;

        if (q.type === 'judge' && pick) break;
        if (!isChoice && pick) break;

        if (pick && pick.full) break;
      }

      if (!pick) {
        if (limitedHit) {
          stopTip('第' + q.index + '题服务器繁忙，稍后继续');
          log('第' + q.index + '题先跳过（服务器繁忙中，稍后重试）：' + (lastMsg || '接口繁忙，稍后再试'), 'warn');
          pushRecord(q, [], '繁忙跳过');
        } else {
          stopTip('第' + q.index + '题 ' + NO_MATCH_TIP);
          log('第' + q.index + '题未命中：' + (lastMsg || '题库无结果') +
            (variants.length > 1 ? '（已试 ' + variants.length + ' 种查询）' : ''), 'warn');
          log('哦豁…第' + q.index + '题这次真没找到，相信下次来我会让你满意的', 'danger');
          pushRecord(q, [], '未命中');
        }
        await sleep(CONFIG.interval);
        continue;
      }
      stopTip('第' + q.index + '题已出结果');
      if (variants.length > 1 && usedQuery !== variants[0]) {
        log('第' + q.index + '题换用查询串命中：「' + usedQuery.slice(0, 40) + '…」', 'primary');
      }

      const answers = pick.answers;
      if (opts.dryRun) {
        log('第' + q.index + '题命中（仅提取）：' + answers.join(' / '), 'success');
        pushRecord(q, answers, '命中');
        await sleep(CONFIG.interval);
        continue;
      }

      const n = isChoice ? applyMatches(q, pick.matched) : fillQuestion(q, answers);
      const candTip = cands.length > 1 ? '（用第' + pick.idx + '/' + cands.length + '条候选）' : '';
      if (n > 0) {
        filled++;
        STATE.stats.filled++;
        log('第' + q.index + '题已填写：' + answers.join(' / ') +
          '（' + (TIER_CN[LAST_TIER] || '精准') + '匹配）' + candTip, 'success');
        pushRecord(q, answers, '已填写');
      } else {
        log('第' + q.index + '题答案无法匹配选项：' + answers.join(' / ') +
          (cands.length > 1 ? '（已试 ' + cands.length + ' 条候选）' : ''), 'danger');
        log('哦豁…第' + q.index + '题这次真没找到能对上的选项，相信下次来我会让你满意的', 'danger');
        pushRecord(q, answers, '未匹配');
      }

      if (q.platform === 'zhs' && !opts.dryRun) {
        try {
          const btns = (q.doc || document).querySelectorAll('.switch-btn-box > button');
          if (btns.length >= 2) btns[1].click();
        } catch (e) {   }
      }
      await sleep(CONFIG.interval);
    }

    return { filled, total: questions.length };
  }

  async function settleStemless(doc, questions) {
    const lacking = (arr) => arr.filter((q) => q.stemless).length;
    if (!questions.length || !lacking(questions)) return questions;
    for (let i = 0; i < 3; i++) {
      await sleep(2);
      let again = [];
      try { again = extractQuestions(doc); } catch (e) { break; }
      if (!again.length) continue;
      if (lacking(again) < lacking(questions)) questions = again;
      if (!lacking(again)) break;
    }
    return questions;
  }

  const ANSWERED = new Map();
  let DRAFTED_IN_RUN = 0;
  const ANSWER_KEY = 'zero_answered::' + location.pathname;

  function quickHash(s) {
    let h = 5381;
    const str = String(s || '');
    for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  function frameAnswerSig(frame, questions) {
    try {
      const raw = (frame && frame.el && frame.el.getAttribute)
        ? String(frame.el.getAttribute('src') || '')
        : String(location.href || '');
      const src = raw.replace(/([?&])jobid=[^&]*/g, '$1');
      const head = (questions || []).map((q) =>
        (q.type || '') + '#' + String(q.title || '').slice(0, 40) + '#' + ((q.options || []).length)).join('|');
      return src.slice(0, 120) + '::' + quickHash(head);
    } catch (e) { return ''; }
  }

  function answeredMap() {
    try { return JSON.parse(sessionStorage.getItem(ANSWER_KEY) || '{}') || {}; } catch (e) { return {}; }
  }

  function answeredLabel(sig) {
    if (!sig) return '';
    if (ANSWERED.has(sig)) return ANSWERED.get(sig);
    const m = answeredMap();
    return m[sig] || '';
  }

  function markAnswered(sig, label) {
    if (!sig) return;
    ANSWERED.set(sig, label);
    try {
      const m = answeredMap();
      m[sig] = label;
      sessionStorage.setItem(ANSWER_KEY, JSON.stringify(m));
    } catch (e) {   }
  }

  function clearAnswered() {
    ANSWERED.clear();
    try { sessionStorage.removeItem(ANSWER_KEY); } catch (e) {   }
  }

  async function processFrame(frame, opts) {
    const doc = frame.doc;
    const src = frame.el.getAttribute('src') || '';

    await waitForDocReady(doc, 8000);
    if (doc.querySelector && doc.querySelector('.font-cxsecret')) await ensureTtfTable();
    decryptFont(doc);

    if (frameFinished(frame)) {
      STATE.stats.done = (STATE.stats.done || 0) + 1;
      log('任务点已完成（已交卷 / 已提交 / 待批阅），不再答题', 'success');
      return;
    }

    let questions = extractQuestions(doc);

    let tries = 0;
    while (!questions.length && tries++ < 4 && !STATE.stop) {
      await sleep(1.5);
      decryptFont(doc);
      questions = extractQuestions(doc);
    }
    if (!questions.length) {

      if (/(work|exam)/.test(src)) {
        log('这个任务点里没找到题目（可能还没加载完），先跳过', 'warn');
      }
      return;
    }

    questions = await settleStemless(doc, questions);

    log('任务点提取到 ' + questions.length + ' 道题', 'primary');

    const ansSig = frameAnswerSig(frame, questions);
    const doneLabel = answeredLabel(ansSig);
    if (doneLabel) {
      log('这个任务点这组题已经处理过（' + doneLabel + '），不再重复答题' +
        '（确实要重答请点「开始答题」）', 'primary');
      return;
    }

    const result = await answerQuestions(questions, opts);
    if (result.filled) markAnswered(ansSig, '已填写');

    const scene = STATE.scene || detectScene(detectPage());
    const rate = result.total ? Math.round(result.filled / result.total * 100) : 0;

    const hasSubmitBtn = !!findSubmitButton(doc);
    const hasApi = typeof frame.win.btnBlueSubmit === 'function';

    if (opts.dryRun) return;

    if (!CONFIG.autoSubmit) {
      log('自动提交未开启：本题任务点已填写（填写率 ' + rate + '%），需要时手动提交', 'warn');
      if (CONFIG.autoSaveDraft) await saveDraft(frame.win);
      markAnswered(ansSig, '已填写（未提交）');
      return;
    }

    if (canAutoSubmit(scene)) {
      if (hasApi || hasSubmitBtn) {
        const ok = await submitWork(frame.win, rate);
        markAnswered(ansSig, ok ? '已提交' : '已答题（提交未确认）');
      } else {
        log('这个任务点没找到提交按钮，请手动提交', 'warn');
        if (CONFIG.autoSaveDraft) await saveDraft(frame.win);
        markAnswered(ansSig, '已填写（未提交）');
      }
      return;
    }
    if ((scene === 'exam' || scene === 'zhsExam') && rate >= CONFIG.submitRate) {
      log('考试场景不会自动交卷（需要的话在设置里勾「考试也自动交卷」），请检查后手动提交', 'warn');
      if (CONFIG.autoSaveDraft) await saveDraft(frame.win);
      markAnswered(ansSig, '已填写（未交卷）');
    }
  }

  function findSubmitButton(doc) {
    if (!doc || !doc.querySelector) return null;
    const sels = [
      '#answerCard .jb_btn', '.completeBtn', '.btnSubmit', '#submitBtn',
      '.subBtn', '.jb_btn_blue', '.tiMu_btn',

      '.submitBtn', '.btn_submit', '.exam-submit', '.submit-exam', '.examBtn',
      '.answer-footer .el-button--primary', '.footer-bar .el-button--primary'
    ];
    for (const s of sels) {
      const el = doc.querySelector(s);
      if (el && !el.disabled) return el;
    }
    const nodes = doc.querySelectorAll('a, button, span, div');
    for (const el of nodes) {
      const t = (el.textContent || '').replace(/\s+/g, '');
      if (!t || t.length > 8) continue;
      if (/^(提交|交卷|提交作业|交卷并退出|提交试卷|保存并提交|立即交卷|交卷并提交|提交答卷|保存并交卷)$/.test(t)) {
        if (el.offsetParent !== null || el.getClientRects().length) return el;
      }
    }
    return null;
  }

  function findDraftButton(doc) {
    if (!doc || !doc.querySelector) return null;
    const sels = ['.saveDraft', '.btnSave', '#saveBtn', '.jb_btn_gray', '.jb_btn_92.jb_btn_gray', '.tiMu_btn_gray'];
    for (const s of sels) {
      const el = doc.querySelector(s);
      if (el && !el.disabled && el.getClientRects().length) return el;
    }
    const nodes = doc.querySelectorAll('a, button, span, div');
    for (const el of nodes) {
      const t = (el.textContent || '').replace(/\s+/g, '');
      if (!t || t.length > 8) continue;
      if (/^(暂存|暂存答案|保存|保存草稿|保存答案|保存并退出|保存并关闭)$/.test(t)) {
        if (el.offsetParent !== null || el.getClientRects().length) return el;
      }
    }
    return null;
  }

  async function saveDraft(win) {
    const doc = win && win.document;
    try {
      if (win && typeof win.noSubmit === 'function') {
        await win.noSubmit();
        await sleep(1);
        await confirmDialog(win);
        log('已暂存草稿（noSubmit），答案不会丢', 'success');
        DRAFTED_IN_RUN++;
        return true;
      }
    } catch (e) {   }
    const btn = findDraftButton(doc);
    if (!btn) {
      log('没找到「暂存 / 保存」按钮，答案未保存，请手动保存一次', 'warn');
      return false;
    }
    try {
      btn.click();
      await sleep(1);
      await confirmDialog(win);
      log('已点「' + (btn.textContent || '暂存').replace(/\s+/g, '') + '」暂存草稿', 'success');
      DRAFTED_IN_RUN++;
      return true;
    } catch (e) {
      log('暂存失败：' + (e && e.message ? e.message : e), 'danger');
      return false;
    }
  }

  async function waitSubmitDone(win) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      await sleep(0.5);
      if (pageSubmitted(win)) return true;
    }
    return false;
  }

  function docsOf(win) {
    const out = [];
    const push = (d) => { if (d && out.indexOf(d) < 0) out.push(d); };
    let w = win;
    for (let i = 0; i < 4 && w; i++) {
      try { push(w.document); } catch (e) {   }
      let up = null;
      try { up = w.parent; } catch (e) { up = null; }
      if (!up || up === w) break;
      try { if (!up.document) break; } catch (e) { break; }
      w = up;
    }

    out.slice().forEach((d) => {
      let inners = [];
      try { inners = Array.from(d.querySelectorAll('iframe')); } catch (e) { inners = []; }
      inners.forEach((f) => {
        try { if (f.contentDocument && f.contentDocument.body) push(f.contentDocument); } catch (e) {   }
      });
    });
    return out;
  }

  function allDocsDeep(rootDoc, maxDepth) {
    const out = [];
    const dep = maxDepth == null ? 3 : maxDepth;
    const collect = (doc, level) => {
      if (!doc || level > dep || out.indexOf(doc) >= 0) return;
      out.push(doc);
      let frames = [];
      try { frames = Array.from(doc.querySelectorAll('iframe, frame')); } catch (e) { frames = []; }
      frames.forEach((f) => {
        let d = null;
        try { d = f.contentDocument; } catch (e) { d = null; }
        if (d && d.body) collect(d, level + 1);
      });
    };
    collect(rootDoc, 0);
    return out;
  }

  function fireClick(el) {
    if (!el) return false;
    try {
      const doc = el.ownerDocument || document;
      const w = doc.defaultView || WIN;
      let ok = false;
      ['mousedown', 'mouseup', 'click'].forEach((t) => {
        try {
          const ev = new w.MouseEvent(t, { bubbles: true, cancelable: true, view: w });
          el.dispatchEvent(ev);
          ok = true;
        } catch (e) {
          try { el.click(); ok = true; } catch (x) {   }
        }
      });
      if (!ok) { try { el.click(); ok = true; } catch (e) {   } }
      return ok;
    } catch (e) {
      try { el.click(); return true; } catch (x) { return false; }
    }
  }

  function looksLikeMask(el) {
    const cls = (el && typeof el.className === 'string') ? el.className : '';
    if (!/mask|overlay|backdrop|shade|loading|cover/i.test(cls)) return false;
    try {
      if (el.querySelector('a, button, [role="button"], [class*="btn"], [class*="Btn"], [class*="button"]')) return false;
    } catch (e) {   }
    return true;
  }

  function findVisibleDialog(doc) {
    let boxes = [];
    try { boxes = Array.from(doc.querySelectorAll(DIALOG_BOX_SEL)); } catch (e) { boxes = []; }
    let fallback = null;
    for (const b of boxes) {
      const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t) continue;
      if (looksLikeMask(b)) continue;
      const item = { box: b, text: t.slice(0, 160) };
      if (isShown(b)) return item;
      if (!fallback) fallback = item;
    }
    return fallback;
  }

  function sweepDialogs(rootDoc) {
    const out = { clicked: 0, text: '', stuck: '', detail: null };
    for (const doc of allDocsDeep(rootDoc, 3)) {
      const btn = findConfirmBtn(doc);
      if (btn) {
        out.text = (btn.textContent || '确定').replace(/\s+/g, '').slice(0, 8);
        if (fireClick(btn)) out.clicked++;
        continue;
      }
      if (!out.stuck) {
        const dlg = findVisibleDialog(doc);

        let hasBtn = null;
        try {
          hasBtn = dlg && dlg.box.querySelector('a, button, [role="button"], [class*="btn"], [class*="Btn"], [class*="button"]');
        } catch (e) { hasBtn = null; }
        if (hasBtn) {
          out.stuck = '「' + String(dlg.text || '').replace(/\s+/g, ' ').slice(0, 40) + '」';
          out.detail = { cls: String((dlg.box.className || '')).slice(0, 80), html: String(dlg.box.outerHTML || '').slice(0, 500) };
        }
      }
    }
    return out;
  }

  function startDialogWatch(rootDoc) {

    if (isZhsScene()) return function () {};
    const warned = new Set();
    const counts = {};
    let timer = null;

    let restoreNative = function () {};
    try { restoreNative = patchNativeDialogs(WIN); } catch (e) { restoreNative = function () {}; }
    const tick = () => {
      if (STATE.stop) return;
      let r = { clicked: 0, text: '', stuck: '', detail: null };
      try { r = sweepDialogs(rootDoc); } catch (e) { return; }
      if (r.clicked) {
        counts[r.text] = (counts[r.text] || 0) + 1;
        log('自动点掉弹窗「' + r.text + '」', 'primary');
        if (counts[r.text] === 8) {
          log('Dialog keeps coming back after 8 clicks, stop clicking it', 'warn');
        }
      } else if (r.stuck && !warned.has(r.stuck)) {
        warned.add(r.stuck);
        log('Unrecognized confirm dialog: ' + r.stuck + ' -- skipped (not clicked), handle it manually if needed', 'warn');

        try { console.debug('[ZERO] 未识别的确认框', r.detail); } catch (e) {   }
      }
    };
    try { timer = setInterval(tick, 600); } catch (e) { timer = null; }
    return function stopDialogWatch() {
      try { if (timer) clearInterval(timer); } catch (e) {   }
      try { restoreNative(); } catch (e) {   }
    };
  }

  const CONFIRM_SEL = [

    '.popUp_btn', '.popBtn', '.conformBtn', '.confirmBtn', '.layui-layer-btn0',
    '.mark_layer .btn_blue', '.pop_con .btn_blue',

    '.dialog-btn-confirm', '.swal2-confirm', '#popup_content .btn_blue',

    '.el-message-box__btns .el-button--primary', '.el-dialog__footer .el-button--primary',
    '.el-message-box .confirm'
  ];

  const DIALOG_BOX_SEL = '.layui-layer, .el-message-box, .el-dialog, .el-dialog__wrapper, ' +
    '#popup_content, .popup, .pop_box, .pop_con, .mark_layer, .modal, .dialog, .swal2-popup, ' +
    '[class*="dialog"], [class*="popup"], [class*="layer"]';

  function isShown(el) {
    try {
      if (!el || el.disabled) return false;

      if (el.closest && el.closest('#zero-answer-host')) return false;
      if (typeof el.getClientRects === 'function' && el.getClientRects().length) return true;
      return el.offsetParent !== null;
    } catch (e) { return false; }
  }

  function pickBtnByText(scope, words, allowSubmit) {
    if (!scope || !scope.querySelectorAll) return null;
    let nodes = [];
    try { nodes = Array.from(scope.querySelectorAll('a, button, span, i, em, div, li, p')); } catch (e) { return null; }
    let best = null;
    for (const el of nodes) {
      const t = (el.textContent || '').replace(/\s+/g, '');
      if (!t || t.length > 6) continue;
      if (!(words.test(t) || (allowSubmit && /^提交$/.test(t)))) continue;
      if (el.children && el.children.length) continue;
      if (!isShown(el)) continue;
      const tag = el.tagName.toLowerCase();
      const rank = (tag === 'a' || tag === 'button') ? 3 : (tag === 'span' || tag === 'i' || tag === 'em') ? 2 : 1;
      if (!best || rank > best.rank) best = { el, rank };
      if (rank === 3) break;
    }
    return best ? best.el : null;
  }

  function isZhsScene() {
    const s = String(STATE.scene || '');
    if (s) return /^zhs/i.test(s);
    try { return detectPage().platform === 'zhs'; } catch (e) { return false; }
  }

  const ZHS_CONFIRM_SEL = [
    '.el-message-box__btns .el-button--primary',
    '.el-message-box__btns .confirm',
    '.el-dialog__footer .el-button--primary',
    '.el-dialog__footer .confirm'
  ];

  function findZhsConfirm(doc) {
    if (!doc || !doc.querySelector) return null;
    for (const s of ZHS_CONFIRM_SEL) {
      let el = null;
      try { el = doc.querySelector(s); } catch (e) { el = null; }
      if (el && isShown(el) && !/取消|关闭/.test((el.textContent || '').replace(/\s+/g, ''))) return el;
    }

    let boxes = [];
    try { boxes = Array.from(doc.querySelectorAll('.el-message-box, .el-dialog')); } catch (e) { boxes = []; }
    for (const b of boxes) {
      const el = pickBtnByText(b, /^(确定|确认|提交|交卷|是)$/, true);
      if (el) return el;
    }
    return null;
  }

  async function settleSubmitZhs(win, timeoutMs) {
    const deadline = Date.now() + (timeoutMs || 6000);
    const doc = (win && win.document) || document;
    let clicks = 0;
    let success = pageSubmitted(win);
    let quiet = 0;
    const done = new Set();
    while (Date.now() < deadline) {
      if (!success && pageSubmitted(win)) success = true;
      const btn = findZhsConfirm(doc);
      if (btn && !done.has(btn) && clicks < 4) {
        const text = (btn.textContent || '确定').replace(/\s+/g, '').slice(0, 8);
        done.add(btn);
        fireClick(btn);
        clicks++;
        quiet = 0;
        log('智慧树：已点「' + text + '」确认', 'primary');
        await sleep(1);
        continue;
      }
      if (success && ++quiet >= 2) break;
      await sleep(0.5);
    }
    return { clicked: clicks, success: success || pageSubmitted(win) };
  }

  function findConfirmBtn(doc) {
    if (!doc || !doc.querySelector) return null;
    if (isZhsScene()) return findZhsConfirm(doc);
    for (const s of CONFIRM_SEL) {
      let el = null;
      try { el = doc.querySelector(s); } catch (e) { el = null; }
      if (el && isShown(el) && !/取消|关闭|暂不/.test((el.textContent || '').replace(/\s+/g, ''))) return el;
    }

    const words = /^(确定|确认|确认提交|确定提交|继续提交|确认交卷|立即交卷|我知道了|知道了|好的|是|继续|确认并提交|提交作业)$/;
    let boxes = [];
    try { boxes = Array.from(doc.querySelectorAll(DIALOG_BOX_SEL)); } catch (e) { boxes = []; }
    for (const box of boxes) {
      const el = pickBtnByText(box, words, true);
      if (el) return el;
    }
    return pickBtnByText(doc.body || doc, words, false);
  }

  function clickConfirm(win) {
    for (const doc of docsOf(win)) {
      const btn = findConfirmBtn(doc);
      if (!btn) continue;
      const text = (btn.textContent || '确定').replace(/\s+/g, '').slice(0, 8);
      if (fireClick(btn)) return text;
    }
    return '';
  }

  function pageSubmitted(win) {
    try {
      const d = win && win.document;
      const t = d && d.body ? String(d.body.innerText || d.body.textContent || '') : '';
      return /已交卷|已提交|提交成功|待批阅|已批阅/.test(t);
    } catch (e) { return false; }
  }

  function patchNativeDialogs(win) {

    if (isZhsScene()) return function () {};
    const saved = [];
    docsOf(win).forEach((d) => {
      const w = d && d.defaultView;
      if (!w) return;
      try {
        saved.push([w, 'confirm', w.confirm], [w, 'alert', w.alert]);
        w.confirm = () => true;
        w.alert = () => {};
      } catch (e) {   }

      try {
        saved.push([w, 'onbeforeunload', w.onbeforeunload]);
        w.onbeforeunload = null;
      } catch (e) {   }
    });
    return () => {
      saved.forEach((it) => { try { it[0][it[1]] = it[2]; } catch (e) {   } });
    };
  }

  async function settleSubmit(win, timeoutMs) {
    if (isZhsScene()) return settleSubmitZhs(win, timeoutMs);
    const deadline = Date.now() + (timeoutMs || 14000);
    let clicks = 0;
    let success = pageSubmitted(win);
    let quiet = 0;
    let stuckMsg = '';
    while (Date.now() < deadline) {
      if (!success && pageSubmitted(win)) success = true;

      let r = { clicked: 0, text: '', stuck: '' };
      try { r = sweepDialogs(win.document); } catch (e) { r = { clicked: 0, text: '', stuck: '' }; }
      if (!r.clicked) { const t = clickConfirm(win); if (t) r = { clicked: 1, text: t, stuck: '' }; }
      if (r.clicked) {
        clicks += r.clicked;
        quiet = 0;
        log('已自动点「' + r.text + '」' + (success ? '关闭提示' : '确认提交'), 'primary');
        await sleep(0.9);
        continue;
      }
      if (r.stuck && !stuckMsg) {
        stuckMsg = r.stuck;
        log('Dialog still visible but confirm button not recognized: ' + r.stuck, 'warn');
      }
      if (success) {

        if (++quiet >= 4) break;
        await sleep(0.3);
      } else {
        await sleep(0.35);
      }
    }
    const tail = sweepDialogs(win.document);
    if (tail.clicked) clicks += tail.clicked;
    return { clicked: clicks, success: success || pageSubmitted(win) };
  }

  async function confirmDialog(win) {
    await settleSubmit(win, 3000);
    return true;
  }

  async function submitWork(win, rate) {
    const need = Number(CONFIG.submitRate) || 0;
    const sceneCn = SCENE_CN[STATE.scene] || '本页';

    if (rate < need) {
      log('填写率 ' + rate + '% 低于阈值 ' + need + '%，不提交', 'warn');
      if (CONFIG.autoSaveDraft) await saveDraft(win);
      return false;
    }

    const restoreDialogs = patchNativeDialogs(win);
    try {

      if (typeof win.btnBlueSubmit === 'function') {
        await win.btnBlueSubmit();
        await sleep(1.2);
        if (typeof win.submitCheckTimes === 'function') await win.submitCheckTimes();

        const r = await settleSubmit(win, 16000);
        const ok = r.success;
        log(sceneCn + (ok ? '已提交成功' : '已点提交，但没看到成功提示，请确认') + '（填写率 ' + rate + '%）' +
          (r.clicked ? '，自动点掉 ' + r.clicked + ' 个确认弹窗' : ''), ok ? 'success' : 'warn');
        if (!ok && CONFIG.autoSaveDraft) await saveDraft(win);
        return ok;
      }

      const btn = findSubmitButton(win.document);
      if (!btn) {
        log('页面没暴露提交函数也没找到提交按钮', 'warn');
        if (CONFIG.autoSaveDraft) await saveDraft(win);
        return false;
      }
      btn.click();
      const r = await settleSubmit(win, 16000);
      const ok = r.success;
      log(sceneCn + (ok ? '已提交成功' : '已点提交，但没看到成功提示，请确认') + '（填写率 ' + rate + '%）' +
        (r.clicked ? '，自动点掉 ' + r.clicked + ' 个确认弹窗' : ''), ok ? 'success' : 'warn');
      if (!ok && CONFIG.autoSaveDraft) await saveDraft(win);
      return ok;
    } catch (e) {
      log('提交失败：' + (e && e.message ? e.message : e), 'danger');
      if (CONFIG.autoSaveDraft) await saveDraft(win);
      return false;
    } finally {
      try { restoreDialogs(); } catch (e) {   }
    }
  }

  async function runFrames(opts) {
    const seen = new Set();
    let idle = 0;
    let round = 0;
    let videoSkipped = 0;
    let pptDone = 0;

    while (!STATE.stop && idle < 2 && round < 30) {
      round++;
      const cross = [];
      const all = collectIframes(document, cross);
      const frames = all.filter(isWorkFrame);

      if (CONFIG.chapterSkipVideo && !opts.dryRun) {
        for (const f of all) {
          if (STATE.stop) break;
          if (seen.has(f.doc) || isWorkFrame(f)) continue;
          const kind = mediaKindOf(f);
          if (!kind) continue;
          seen.add(f.doc);
          if (kind === 'video') {
            if (skipVideo(f)) videoSkipped++;
          } else if (kind === 'ppt') {
            if (finishPpt(f)) pptDone++;
          }
        }
      }

      const pending = frames.filter((f) => !seen.has(f.doc));

      if (!pending.length) {
        idle++;
        await sleep(1.2);
        continue;
      }
      idle = 0;

      for (const frame of pending) {
        if (STATE.stop) break;
        seen.add(frame.doc);
        await processFrame(frame, opts);
      }
    }

    if (videoSkipped) log('已跳过 ' + videoSkipped + ' 个视频任务点（不播放，需要的话你自己点开看）', 'primary');
    if (pptDone) log('已翻完 ' + pptDone + ' 个 PPT/文档任务点', 'primary');

    if (!opts.dryRun && !STATE.stop) {
      const left = await settleSubmit(WIN, 2000);
      if (left.clicked) log('进入下一节前关掉了 ' + left.clicked + ' 个残留弹窗', 'primary');
    }

    if (CONFIG.autoNextChapter && !STATE.stop) {
      if (DRAFTED_IN_RUN) {
        log('本章有 ' + DRAFTED_IN_RUN + ' 个任务点只暂存了草稿（没提交），先不跳下一节；' +
          '要跳的话自己点，或把「自动暂存」关掉让它直接提交', 'warn');
      } else {
      const nextBtn = document.querySelector('.jb_btn.jb_btn_92.fr.fs14.nextChapter') ||
        document.querySelector('#prevNextFocusNext') ||
        document.querySelector('.nextChapter');
      if (nextBtn && nextBtn.style.display !== 'none' && !nextBtn.disabled) {
        log('3 秒后进入下一节…', 'primary');
        await sleep(3);
        const restoreNext = patchNativeDialogs(WIN);
        try {
          nextBtn.click();

          await sleep(1.2);
          const after = await settleSubmit(WIN, 3000);
          if (after.clicked) log('已确认进入下一节（点掉 ' + after.clicked + ' 个弹窗）', 'primary');
        } finally {
          try { restoreNext(); } catch (e) {   }
        }
      } else {
        log('没有下一节了，停止跳转', 'warn');
      }
      }
    }
  }

  async function runSingle(opts) {
    if (document.querySelector('.font-cxsecret')) await ensureTtfTable();
    decryptFont(document);

    if (hasAnswerMarks(document)) {
      log('当前页是已批阅查看页，无需作答', 'warn');
      return 0;
    }

    let questions = extractQuestions(document);
    if (!questions.length) {

      const t = (document.body ? String(document.body.innerText || document.body.textContent || '') : '');
      if (/已交卷|已提交|已批阅|待批阅|已完成|已通过|提交成功/.test(t)) {
        STATE.stats.done = (STATE.stats.done || 0) + 1;
        log('本页已完成（已交卷/已提交/待批阅），不再答题', 'success');
      }
      return 0;
    }
    questions = await settleStemless(document, questions);

    log('当前页解析到 ' + questions.length + ' 道题', 'primary');

    const ansSig = frameAnswerSig(null, questions);
    const doneLabel = answeredLabel(ansSig);
    if (doneLabel) {
      log('本页这组题已经处理过（' + doneLabel + '），不再重复答题（确实要重答请点「开始答题」）', 'primary');
      return questions.length;
    }

    const result = await answerQuestions(questions, opts);
    if (result.filled) markAnswered(ansSig, '已填写');

    const scene = STATE.scene || detectScene(detectPage());
    const rate = result.total ? Math.round(result.filled / result.total * 100) : 0;
    if (opts.dryRun || !result.total) return questions.length;

    if (!CONFIG.autoSubmit) {
      log('自动提交未开启：已填写（填写率 ' + rate + '%），需要时手动提交', 'warn');
      if (CONFIG.autoSaveDraft) await saveDraft(WIN);
      markAnswered(ansSig, '已填写（未提交）');
      return questions.length;
    }
    if (canAutoSubmit(scene)) {
      const ok = await submitWork(WIN, rate);
      markAnswered(ansSig, ok ? '已提交' : '已答题（提交未确认）');
    } else if ((scene === 'exam' || scene === 'zhsExam') && rate >= CONFIG.submitRate) {
      log('考试场景不会自动交卷（需要的话在设置里勾「考试也自动交卷」），请检查后手动提交', 'warn');
      if (CONFIG.autoSaveDraft) await saveDraft(WIN);
      markAnswered(ansSig, '已填写（未交卷）');
    }
    return questions.length;
  }

  function hasAnswerMarks(doc) {
    return !!doc.querySelector('.check_answer, .check_answer_dx');
  }

  async function run(dryRun) {
    if (STATE.running) {
      log('任务正在运行中', 'warn');
      return;
    }
    try { if (typeof flushConfig === 'function') flushConfig(); } catch (e) {   }
    log('查题凭证：' + (String(CONFIG.apiToken || '').trim() ? '专属 token（独立服务器）' : '公用服务器'), 'primary');
    STATE.running = true;
    STATE.stop = false;
    STATE.stats = { total: 0, filled: 0, done: 0 };
    STATE.records = [];
    DRAFTED_IN_RUN = 0;
    if (UI && UI.renderRecords) UI.renderRecords();

    const opts = { dryRun: !!dryRun };

    let stopDialogWatch = function () {};
    try { stopDialogWatch = startDialogWatch(document) || stopDialogWatch; } catch (e) { stopDialogWatch = function () {}; }
    try {
      const page = detectPage();
      STATE.scene = detectScene(page);
      log('页面识别：' + describePage(page) + ' · 场景：' + (SCENE_CN[STATE.scene] || STATE.scene) +
        (dryRun ? '（仅提取模式）' : ''), 'primary');

      await runSingle(opts);

      const cross = [];
      const all = collectIframes(document, cross);
      const frames = all.filter(isWorkFrame);
      const mediaFrames = all.filter((f) => !isWorkFrame(f) && mediaKindOf(f));
      if (frames.length || mediaFrames.length) {
        log('发现 ' + (frames.length + mediaFrames.length) + ' 个任务点 iframe' +
          (mediaFrames.length ? '（其中视频/文档 ' + mediaFrames.length + ' 个）' : '') + '，逐个处理', 'primary');
        await runFrames(opts);
      }

      await delegateToCrossFrames(opts);

      if (STATE.stats.done && !STATE.stats.total) {
        log('本页任务点都已完成（' + STATE.stats.done + ' 个），不需要答题', 'success');
      } else if (STATE.stats.total === 0 && !mediaFrames.length) {
        log('本页没有识别到题目，尝试手动点击提取', 'danger');
      } else {
        log('本次结束：识别 ' + STATE.stats.total + ' 题，填写 ' + STATE.stats.filled + ' 题' + (STATE.stats.done ? '，已完成任务点 ' + STATE.stats.done + ' 个（跳过）' : ''), 'success');
      }
    } catch (e) {
      log('运行出错：' + (e && e.message ? e.message : e), 'danger');
    } finally {
      STATE.running = false;
      STATE.tipActive = false;
      try { stopDialogWatch(); } catch (e) {   }
      if (UI && UI.renderStatus) { try { UI.renderStatus(); } catch (e) {   } }
    }
  }

  const AUTO_WATCH = { timer: null, sig: '', busy: false, runs: 0 };

  function autoWatchSig() {
    let qs = 0;
    let frames = [];
    try { qs = document.querySelectorAll('.TiMu, .questionLi, .examPaper_subject').length; } catch (e) { qs = 0; }
    try { frames = collectIframes(document, []).filter(isWorkFrame); } catch (e) { frames = []; }
    const parts = frames.map((f) => {
      const src = String(f.el.getAttribute('src') || '');
      let n = 0;
      try { n = f.doc.querySelectorAll('.TiMu, .questionLi, .examPaper_subject').length; } catch (e) { n = 0; }
      return src.replace(/([?&])jobid=[^&]*/g, '$1').slice(0, 90) + '#' + n;
    }).sort();
    return qs + '@' + parts.join(',');
  }

  async function autoWatchTick() {
    if (!CONFIG.autoRun || STATE.running || STATE.stop || AUTO_WATCH.busy) return 'skip';
    const sig = autoWatchSig();
    if (!sig || sig === AUTO_WATCH.sig) return 'idle';
    AUTO_WATCH.busy = true;
    AUTO_WATCH.sig = sig;
    AUTO_WATCH.runs++;
    try {
      log('自动开始：发现待处理的任务点内容（' + (sig.split('@')[0] || '0') + ' 题 / 变化后），开始处理', 'primary');
      await run(false);
      AUTO_WATCH.sig = autoWatchSig();
      return 'ran';
    } finally {
      AUTO_WATCH.busy = false;
    }
  }

  function startAutoWatch() {
    if (!CONFIG.autoRun || AUTO_WATCH.timer) return;
    try {
      AUTO_WATCH.timer = setInterval(() => { autoWatchTick(); }, 2000);
    } catch (e) { AUTO_WATCH.timer = null; }
  }

  function detectPage() {
    const href = location.href;
    const host = location.hostname;

    if (/zhihuishu\.com$/.test(host)) {
      if (/stuExamWeb|onlineexam/i.test(href)) return { platform: 'zhs', kind: 'zhsExam' };
      return { platform: 'zhs', kind: 'unknown' };
    }
    if (/\/work\/view|\/exam-ans\/exam\/view|reVersionTest/.test(href)) return { platform: 'cx', kind: 'review' };
    if (/ananas\/modules\/work|\/mooc-ans\/api\/work|\/mooc2\/work\/dowork|\/work\/doHomeWork|\/mooc-ans\/work\/doHomeWork/.test(href)) return { platform: 'cx', kind: 'work' };
    if (/ananas\/modules\/exam|\/mooc-ans\/api\/exam|\/exam-ans\/exam|\/exam\/test|\/mooc-ans\/exam/.test(href)) return { platform: 'cx', kind: 'exam' };
    if (/\/mycourse\/studentstudy/.test(href)) return { platform: 'cx', kind: 'chapter' };
    if (/\/mycourse\/|\/course\//.test(href)) return { platform: 'cx', kind: 'course' };
    return { platform: 'unknown', kind: 'unknown' };
  }

  function describePage(page) {
    const map = {
      chapter: '章节学习页（可批量处理本页任务点）',
      work: '作业 / 章节测验页',
      exam: '考试页',
      review: '已批阅查看页',
      course: '课程目录页（请点进章节）',
      zhsExam: '智慧树考试页',
      zhsStudy: '智慧树学习页',
      unknown: '未识别页面'
    };
    return map[page.kind] || page.kind;
  }

  function detectScene(page) {
    const href = location.href;
    const hash = String(location.hash || '');
    if (page.platform === 'zhs') {
      const full = href + ' ' + hash;

      if (/dohomework|doHomeWork|homework|unitTest|chapterTest|unit-test/i.test(full)) return 'zhsUnitTest';

      if (/webExam|stuExamWeb|\/exam/i.test(full)) return 'zhsExam';
      return 'zhsStudy';
    }
    if (/\/exam-ans\/exam|ananas\/modules\/exam|\/mooc-ans\/exam|\/exam\/test/.test(href)) return 'exam';
    if (/\/work\/view|reVersionTest/.test(href)) return 'review';
    if (/\/mycourse\/studentstudy/.test(href)) return 'chapterQuiz';
    if (/work/i.test(href)) return 'work';
    return 'unknown';
  }

  function canAutoSubmit(scene) {
    if (scene === 'exam' || scene === 'zhsExam') return !!CONFIG.examAutoSubmit;
    return scene === 'chapterQuiz' || scene === 'work' || scene === 'zhsUnitTest';
  }

  const SCENE_CN = {
    chapterQuiz: '章节测验', work: '作业', exam: '考试', review: '已批阅',
    zhsExam: '智慧树考试', zhsUnitTest: '智慧树单元测试', zhsStudy: '智慧树学习',
    unknown: '未知场景'
  };

  const UI = {};

  const CSS = `    #zero-answer-host { all: initial !important; }    #zero-answer-host * { box-sizing: border-box !important; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }    #zero-answer-host .za-ball {      position: fixed !important; right: 24px !important; bottom: 24px !important; width: 52px !important; height: 52px !important;      border-radius: 50% !important; background: linear-gradient(135deg, #667eea, #764ba2) !important; color: #fff !important;      font-size: 20px !important; font-weight: 700 !important; line-height: 52px !important; text-align: center !important;      cursor: pointer !important; z-index: 2147483000 !important; box-shadow: 0 6px 20px rgba(102,126,234,.45) !important;      user-select: none !important; display: block !important;    }    #zero-answer-host .za-panel {      position: fixed !important; right: 24px !important; bottom: 88px !important; width: 400px !important; height: 540px !important;      max-height: 78vh !important; z-index: 2147483001 !important; background: #fff !important; border-radius: 14px !important;      box-shadow: 0 16px 48px rgba(0,0,0,.22) !important; display: flex !important; flex-direction: column !important;      overflow: hidden !important; color: #303133 !important; font-size: 13px !important; line-height: 1.5 !important;      text-align: left !important; visibility: visible !important; opacity: 1 !important; transform: none !important;    }    #zero-answer-host .za-panel.za-hidden { display: none !important; }    #zero-answer-host .za-head {      background: linear-gradient(135deg, #667eea, #764ba2) !important; color: #fff !important;      padding: 10px 14px !important; display: flex !important; justify-content: space-between !important;      align-items: center !important; flex-shrink: 0 !important;    }    #zero-answer-host .za-head .za-t { font-weight: 600 !important; font-size: 13px !important; color: #fff !important; }    #zero-answer-host .za-head .za-c { cursor: pointer !important; font-size: 18px !important; line-height: 1 !important; opacity: .85 !important; color: #fff !important; }    #zero-answer-host .za-acts {      display: grid !important; grid-template-columns: 1fr 1fr 1fr !important; gap: 6px !important;      padding: 10px 12px 6px !important; flex-shrink: 0 !important;    }    #zero-answer-host .za-acts.za-two { grid-template-columns: 1fr 1fr !important; }    #zero-answer-host .za-acts button {      padding: 7px 4px !important; border: none !important; border-radius: 8px !important; cursor: pointer !important;      font-size: 12px !important; background: #eef1ff !important; color: #4353b0 !important; font-weight: 600 !important;      width: auto !important; height: auto !important; margin: 0 !important; line-height: 1.4 !important;    }    #zero-answer-host .za-acts button.za-primary { background: linear-gradient(135deg, #667eea, #764ba2) !important; color: #fff !important; }    #zero-answer-host .za-acts button.za-danger { background: #ffeceb !important; color: #d93025 !important; }    #zero-answer-host .za-status { font-size: 12px !important; color: #606266 !important; padding: 0 12px 6px !important; word-break: break-all !important; transition: color .2s !important; }    #zero-answer-host .za-status.za-thinking { color: #4353b0 !important; font-weight: 600 !important; animation: za-breathe 1.2s ease-in-out infinite !important; }    @keyframes za-breathe { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }    #zero-answer-host .za-tabs {      display: flex !important; gap: 2px !important; padding: 0 12px !important;      border-bottom: 1px solid #ebeef5 !important; flex-shrink: 0 !important;    }    #zero-answer-host .za-tabs span {      padding: 7px 10px !important; cursor: pointer !important; font-size: 12px !important; color: #606266 !important;      border-bottom: 2px solid transparent !important; display: inline-block !important;    }    #zero-answer-host .za-tabs span.za-on { color: #4353b0 !important; border-bottom-color: #667eea !important; font-weight: 600 !important; }    #zero-answer-host .za-body {      flex: 1 1 auto !important; overflow: auto !important; padding: 8px 12px 12px !important; min-height: 120px !important;    }    #zero-answer-host .za-tab { display: none !important; }    #zero-answer-host .za-tab.za-on { display: block !important; }    #zero-answer-host .za-log { font-size: 12px !important; line-height: 1.7 !important; }    #zero-answer-host .za-log-row { padding: 2px 0 !important; border-bottom: 1px dashed #f2f3f7 !important; word-break: break-all !important; }    #zero-answer-host .za-log-row .za-time { color: #a8abb2 !important; margin-right: 6px !important; }  #zero-answer-host .za-log-row .za-token-link { color: #e53935 !important; text-decoration: underline !important; cursor: pointer !important; font-weight: 600 !important; }  #zero-answer-host .za-log-row .za-token-link:hover { color: #c62828 !important; }    #zero-answer-host .za-ok { color: #1f9d55 !important; }    #zero-answer-host .za-warn { color: #b8860b !important; }    #zero-answer-host .za-err { color: #d93025 !important; }    #zero-answer-host .za-info { color: #4353b0 !important; }    #zero-answer-host table { width: 100% !important; border-collapse: collapse !important; font-size: 12px !important; background: transparent !important; }    #zero-answer-host th, #zero-answer-host td {      text-align: left !important; padding: 5px 4px !important; border: none !important;      border-bottom: 1px solid #f2f3f7 !important; vertical-align: top !important; font-size: 12px !important; color: #303133 !important;    }    #zero-answer-host th { color: #909399 !important; font-weight: 500 !important; }    #zero-answer-host .za-field { display: flex !important; align-items: center !important; justify-content: space-between !important; gap: 8px !important; padding: 5px 0 !important; }    #zero-answer-host .za-field label { color: #606266 !important; flex-shrink: 0 !important; width: 118px !important; font-size: 12px !important; }    #zero-answer-host .za-field input[type=text], #zero-answer-host .za-field input[type=number] {      flex: 1 1 auto !important; min-width: 0 !important; padding: 5px 8px !important; border: 1px solid #dcdfe6 !important;      border-radius: 6px !important; font-size: 12px !important; outline: none !important; background: #fff !important; color: #303133 !important;    }    #zero-answer-host .za-field input[type=checkbox] { width: 16px !important; height: 16px !important; accent-color: #667eea !important; margin: 0 !important; }    #zero-answer-host .za-tip { font-size: 11px !important; color: #a8abb2 !important; padding-left: 126px !important; margin: -3px 0 4px !important; }  #zero-answer-host .za-free-token { color: #2f6bff !important; text-decoration: underline !important; cursor: pointer !important; font-weight: 600 !important; }  #zero-answer-host .za-free-token:hover { color: #1a4fd6 !important; }    #zero-answer-host .za-empty { color: #a8abb2 !important; text-align: center !important; padding: 24px 0 !important; font-size: 12px !important; }  `;

  const LEVEL_CLASS = { success: 'za-ok', warn: 'za-warn', danger: 'za-err', primary: 'za-info' };

  const UI_HTML = `    <style>${CSS}</style>    <div class="za-ball" id="za-ball">Z</div>    <div class="za-panel" id="za-panel">      <div class="za-head"><span class="za-t">ZERO 题库助手 v${VERSION}</span><span class="za-c" id="za-close">×</span></div>      <div class="za-acts">        <button class="za-primary" id="za-run">批量提取并答题</button>        <button id="za-dry">仅提取</button>        <button class="za-danger" id="za-stop">停止</button>      </div>      <div class="za-acts za-two">        <button id="za-diag">诊断</button>        <button id="za-clear-log">清空日志</button>      </div>      <div class="za-status" id="za-status">面板已加载 v${VERSION}</div>      <div class="za-tabs">        <span data-tab="log" class="za-on">日志</span>        <span data-tab="records">题目</span>        <span data-tab="config">设置</span>      </div>      <div class="za-body">        <div class="za-tab za-on" id="za-tab-log"></div>        <div class="za-tab" id="za-tab-records"></div>        <div class="za-tab" id="za-tab-config"></div>      </div>    </div>  `;

  function mountUI() {

    const olds = document.querySelectorAll('#zero-answer-host');
    if (olds.length > 1) {
      for (let i = 1; i < olds.length; i++) {
        try { olds[i].parentNode.removeChild(olds[i]); } catch (e) {   }
      }
    }
    const old = document.getElementById('zero-answer-host');
    if (old && old.parentNode) old.parentNode.removeChild(old);

    const host = document.createElement('div');
    host.id = 'zero-answer-host';
    host.setAttribute('style', 'position:fixed !important; left:0 !important; top:0 !important; width:0 !important;' +
      'height:0 !important; z-index:2147483000 !important; display:block !important;');
    host.innerHTML = UI_HTML;

    (document.body || document.documentElement).appendChild(host);

    const $ = (id) => host.querySelector('#' + id);
    const panel = $('za-panel');
    const ball = $('za-ball');

    UI.host = host;
    UI.root = host;
    UI.logBox = $('za-tab-log');
    UI.recordsBox = $('za-tab-records');
    UI.configBox = $('za-tab-config');
    UI.statusBox = $('za-status');

    if (!UI.logBox || !UI.configBox) throw new Error('面板节点创建失败');

    if (ball && panel) {
      ball.addEventListener('click', () => panel.classList.toggle('za-hidden'));
    }
    if ($('za-close') && panel) $('za-close').addEventListener('click', () => panel.classList.add('za-hidden'));

    const bind = (id, fn) => {
      const el = $(id);
      if (el) el.addEventListener('click', fn);
    };

    bind('za-run', () => { clearAnswered(); run(false); });
    bind('za-dry', () => run(true));
    bind('za-stop', () => {
      STATE.stop = true;
      clearMediaTimers();
      log('已请求停止，当前题处理完后结束（视频守护也已停止）', 'warn');
    });
    bind('za-clear-log', () => {
      STATE.logs = [];
      if (UI.renderLogs) UI.renderLogs();
    });
    bind('za-diag', () => dumpDiagnostics());

    host.querySelectorAll('.za-tabs span').forEach((tab) => {
      tab.addEventListener('click', () => {
        host.querySelectorAll('.za-tabs span').forEach((s) => s.classList.remove('za-on'));
        host.querySelectorAll('.za-tab').forEach((s) => s.classList.remove('za-on'));
        tab.classList.add('za-on');
        const target = $('za-tab-' + tab.dataset.tab);
        if (target) target.classList.add('za-on');
      });
    });

    safeRender('设置', UI.configBox, () => UI.renderConfig());
    safeRender('日志', UI.logBox, () => UI.renderLogs());
    safeRender('题目', UI.recordsBox, () => UI.renderRecords());
    safeRender('状态', UI.statusBox, () => UI.renderStatus());

    [
      ['日志', UI.logBox], ['题目', UI.recordsBox], ['设置', UI.configBox]
    ].forEach(([name, box]) => {
      if (box && !String(box.innerHTML || '').trim()) {
        box.innerHTML = '<div class="za-empty">' + name + '暂无内容</div>';
      }
    });

    if (UI.guardTimer) clearInterval(UI.guardTimer);
    UI.guardTimer = setInterval(() => {
      try {
        const hosts = document.querySelectorAll('#zero-answer-host');
        if (hosts.length > 1) {
          for (let i = 0; i < hosts.length; i++) {
            if (hosts[i] !== host) {
              try { hosts[i].parentNode.removeChild(hosts[i]); } catch (e) {   }
            }
          }
        }
        if (!document.getElementById('zero-answer-host')) {
          (document.body || document.documentElement).appendChild(host);
        }
      } catch (e) {   }
    }, 2000);
  }

  function safeRender(name, box, fn) {
    if (!box) return;
    try {
      fn();
    } catch (e) {
      box.innerHTML = '<div class="za-empty za-err">' + name + '渲染出错：' +
        escapeHtml(e && e.message ? e.message : e) + '</div>';
      console.error('[ZERO] ' + name + ' 渲染失败', e);
    }
  }

  UI.renderStatus = function () {
    if (!UI.statusBox) return;
    if (STATE.tipActive) return;

    let frameCount = '?';
    try { frameCount = collectIframes(document).length; } catch (e) {   }
    const page = detectPage();
    const scene = STATE.scene || detectScene(page);
    UI.statusBox.textContent = 'v' + VERSION + ' ｜ ' + describePage(page) +
      ' ｜ 场景 ' + (SCENE_CN[scene] || scene) +
      ' ｜ 框架 ' + frameCount + ' ｜ 题目 ' + STATE.stats.total + ' ｜ 填写 ' + STATE.stats.filled +
      (STATE.running ? ' ｜ 运行中…' : '');
  };

  function logHtml(text) {
    const html = escapeHtml(text);
    return html.replace(/https?:\/\/api\.gomooc\.net\/?/gi,
      '<a class="za-token-link" href="https://api.gomooc.net" target="_blank" rel="noopener noreferrer">点击免费获取独立token</a>');
  }

  UI.renderLogs = function () {
    if (!UI.logBox) return;
    UI.logBox.innerHTML = STATE.logs.map((l) =>
      '<div class="za-log-row ' + (LEVEL_CLASS[l.level] || '') + '"><span class="za-time">' + l.time + '</span>' + logHtml(l.text) + '</div>'
    ).join('') || '<div class="za-empty">暂无日志，点上方按钮开始</div>';
    UI.logBox.scrollTop = UI.logBox.scrollHeight;
    UI.renderStatus();
  };

  UI.renderRecords = function () {
    if (!UI.recordsBox) return;
    if (!STATE.records.length) {
      UI.recordsBox.innerHTML = '<div class="za-empty">暂无题目记录</div>';
      return;
    }
    UI.recordsBox.innerHTML = '<table><thead><tr><th>#</th><th>题型</th><th>题干</th><th>答案</th><th>状态</th></tr></thead><tbody>' +
      STATE.records.map((r) =>
        '<tr><td>' + r.no + '</td><td>' + r.type + '</td><td>' + escapeHtml(r.title) + '</td><td>' +
        escapeHtml(r.answer) + '</td><td>' + escapeHtml(r.status) + '</td></tr>'
      ).join('') + '</tbody></table>';
    UI.renderStatus();
  };

  function broadcastConfig() {
    const payload = {
      __zero: 'cmd',
      action: 'config',
      config: {
        apiToken: CONFIG.apiToken,
        apiNum: CONFIG.apiNum,
        interval: CONFIG.interval,
        similarity: CONFIG.similarity,
        similarityThreshold: CONFIG.similarityThreshold,
        letterAnswer: CONFIG.letterAnswer
      }
    };
    let frames = [];
    try { frames = crossFrames(); } catch (e) { frames = []; }
    frames.forEach((f) => {
      try { f.contentWindow.postMessage(payload, '*'); } catch (e) {   }
    });

    try {
      collectIframes(document).forEach((f) => {
        try {
          if (f.doc && f.doc.defaultView && f.doc.defaultView !== WIN) {
            f.doc.defaultView.postMessage(payload, '*');
          }
        } catch (e) {   }
      });
    } catch (e) {   }
  }

  UI.renderConfig = function () {
    const box = UI.configBox;
    if (!box) return;
    box.innerHTML = CONFIG_FIELDS.map((f) => {
      if (f.type === 'checkbox') {
        return '<div class="za-field"><label>' + f.label + '</label><input type="checkbox" data-key="' + f.key + '"' +
          (CONFIG[f.key] ? ' checked' : '') + '></div>';
      }
      const type = f.type === 'number' ? 'number' : 'text';
      const step = f.type === 'number' ? ' step="0.1"' : '';
      const tipHtml = (f.tip ? '<div class="za-tip">' + f.tip +
        (f.link ? ' <a class="za-free-token" href="' + escapeAttr(f.link) +
          '" target="_blank" rel="noopener noreferrer">' + (f.linkText || '免费获取独立token') + '</a>' : '') +
        '</div>' : '');
      return '<div class="za-field"><label>' + f.label + '</label><input type="' + type + '" data-key="' + f.key + '"' +
        step + ' value="' + escapeAttr(CONFIG[f.key]) + '"></div>' + tipHtml;
    }).join('') + '<div class="za-tip" style="padding-left:0;margin-top:8px">修改后自动保存</div>';

    box.querySelectorAll('input').forEach((input) => {
      let timer = null;
      input.addEventListener('input', () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; applyConfigInput(input); }, 350);
      });
      input.addEventListener('change', () => {
        if (timer) { clearTimeout(timer); timer = null; }
        applyConfigInput(input);
      });
    });
  };

  let TOKEN_FILLED = null;
  function applyConfigInput(input) {
    if (!input || !input.dataset) return false;
    const key = input.dataset.key;
    if (!key) return false;
    const val = input.type === 'checkbox' ? !!input.checked
      : input.type === 'number' ? Number(input.value) : String(input.value || '').trim();
    if (CONFIG[key] === val) return false;
    CONFIG[key] = val;
    saveConfig();
    broadcastConfig();
    if (key === 'apiToken') {
      const now = !!String(val || '').trim();
      if (TOKEN_FILLED === null) TOKEN_FILLED = !now;
      if (now !== TOKEN_FILLED) {
        TOKEN_FILLED = now;
        log(now
          ? '已检测到题库密钥，已自动生效（专属独立服务器）；若查题还没带上，请手动刷新页面'
          : '题库密钥已清空，回到公用服务器', 'primary');
      }
    } else {
      log('设置已保存：' + key, 'primary');
    }
    return true;
  }

  function flushConfig() {
    try {
      if (!UI.configBox) return;
      Array.from(UI.configBox.querySelectorAll('input')).forEach((el) => {
        try { applyConfigInput(el); } catch (e) {   }
      });
    } catch (e) {   }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function escapeAttr(s) {
    return escapeHtml(s);
  }

  const TYPE_EN = { single: 'Single choice', multi: 'Multiple choice', judge: 'True/False', fill: 'Fill in', essay: 'Short answer' };
  const PAGE_EN = {
    chapter: 'Chapter study page', work: 'Homework / quiz page', exam: 'Exam page', review: 'Reviewed page',
    course: 'Course index page', zhsExam: 'Zhihuishu exam page', zhsStudy: 'Zhihuishu study page', unknown: 'Unknown page'
  };
  const SCENE_EN = {
    chapterQuiz: 'chapter quiz', work: 'homework', exam: 'exam', review: 'review',
    zhsExam: 'zhs exam', zhsUnitTest: 'zhs unit test', zhsStudy: 'zhs study', unknown: 'unknown'
  };

  function scanReport(doc, label) {
    const lines = [];
    const count = (sel) => {
      try { return doc.querySelectorAll(sel).length; } catch (e) { return 0; }
    };

    let qs = [];
    try {
      qs = extractQuestions(doc);
    } catch (e) {
      lines.push(label + ': parse failed (' + (e && e.message ? e.message : e) + ')');
      return lines;
    }

    if (qs.length) {
      const q = qs[0];
      const stem = String(q.title || '').trim().replace(/\s+/g, ' ');
      const typeEn = TYPE_EN[q.type] || 'Question';
      lines.push(label + ': answerable, ' + qs.length + ' question(s). First [' + typeEn + '] ' +
        (stem ? '"' + stem.slice(0, 26) + (stem.length > 26 ? '...' : '') + '"' : '(image stem)') +
        ', ' + q.options.length + ' option(s)');
      if (qs.some((x) => x.stemless)) {
        lines.push('  ~ ' + qs.filter((x) => x.stemless).length + ' question(s) have image stems; options text will be used for the query');
      }
      if (q.type === 'judge' && !q.options.length) {
        lines.push('  ~ first question is True/False but no options parsed; True/False candidates will be picked up from the page when filling');
      }
      return lines;
    }

    const inputs = count('textarea') + count('input[type="text"]');
    const choices = count('input[type="radio"]') + count('input[type="checkbox"]');
    if (choices >= 2) {
      lines.push(label + ': ' + choices + ' choice control(s) found, but no complete question (stem may still be rendering)');
    } else if (inputs) {
      lines.push(label + ': only ' + inputs + ' input box(es) found, no complete question');
    } else {
      lines.push(label + ': no question found (page may still be loading, or this is not an answering page)');
    }
    return lines;
  }

  function dumpDiagnostics() {
    const lines = ['=== ZERO DIAG ==='];
    lines.push('version v' + VERSION);
    const page = detectPage();
    lines.push('page: ' + (PAGE_EN[page.kind] || page.kind));
    lines.push(...scanReport(document, 'this page'));

    const cross = [];
    let frames = [];
    try { frames = collectIframes(document, cross); } catch (e) { lines.push('frame scan failed: ' + (e && e.message ? e.message : e)); }
    const realCross = cross.filter((s) => !JUNK_FRAME_RE.test(String(s)));
    lines.push('frames: readable ' + frames.length + ' | cross-origin ' + realCross.length);

    const frameName = (f) => {
      const kind = mediaKindOf(f);
      if (kind === 'video') return 'video task';
      if (kind === 'ppt') return 'document / PPT task';
      if (isWorkFrame(f)) return 'work task';
      return 'sub page';
    };
    const shortPath = (f) => {
      try {
        const src = String(f.el.getAttribute('src') || '');
        const m = src.match(/^https?:\/\/[^/]+(\/[^?#]*)/);
        return m ? m[1].slice(0, 48) : '';
      } catch (e) { return ''; }
    };
    frames.slice(0, 8).forEach((f, i) => {
      const path = shortPath(f);
      lines.push(...scanReport(f.doc, '  frame ' + (i + 1) + '/' + frames.length + ' (' + frameName(f) + ')' +
        (path ? ' ' + path : '')));
    });
    if (frames.length > 8) lines.push('  (' + (frames.length - 8) + ' more frame(s) not listed)');
    if (realCross.length) lines.push('  ~ ' + realCross.length + ' frame(s) come from another origin and cannot be read');

    const parts = [];
    if (STATE.scene) parts.push('scene: ' + (SCENE_EN[STATE.scene] || STATE.scene));
    parts.push('token: ' + (CONFIG.apiToken ? 'own' : 'public (ip-limited)'));
    parts.push('auto submit: ' + (CONFIG.autoSubmit ? 'on' : 'off'));
    parts.push('auto run: ' + (CONFIG.autoRun ? 'on' : 'off'));
    parts.push('auto next chapter: ' + (CONFIG.autoNextChapter ? 'on' : 'off'));
    parts.push('skip video: ' + (CONFIG.chapterSkipVideo ? 'on' : 'off'));
    lines.push('settings: ' + parts.join(' | '));

    lines.forEach((l) => log(l, 'primary'));

    let asked = 0;
    try {
      crossFrames().forEach((f) => {
        try {
          f.contentWindow.postMessage({ __zero: 'cmd', action: 'ping' }, '*');
          f.contentWindow.postMessage({ __zero: 'cmd', action: 'diag' }, '*');
          asked++;
        } catch (e) {   }
      });
    } catch (e) {   }
    if (asked) log('asked ' + asked + ' cross-origin frame(s) for their status (reply in 1-2s)', 'primary');

    log('Diagnostics done and copied to clipboard -- send me the lines above', 'success');
    copyText(lines.join('\n'), true);
    return lines;
  }

  function copyText(text, verbose) {
    const done = () => { if (verbose) log('诊断结果已复制到剪贴板', 'success'); };
    const fail = () => {
      if (!verbose) return;

      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        done();
      } catch (e) {
        log('复制失败，请手动拖选日志文字', 'warn');
      }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(fail);
      } else {
        fail();
      }
    } catch (e) {
      fail();
    }
  }

  var Typr$1 = {};
  var Typr = {};
  Typr.parse = function(buff) {
    var bin = Typr._bin;
    var data = new Uint8Array(buff);
    var tag = bin.readASCII(data, 0, 4);
    if (tag == "ttcf") {
      var offset = 4;
      bin.readUshort(data, offset);
      offset += 2;
      bin.readUshort(data, offset);
      offset += 2;
      var numF = bin.readUint(data, offset);
      offset += 4;
      var fnts = [];
      for (var i = 0; i < numF; i++) {
        var foff = bin.readUint(data, offset);
        offset += 4;
        fnts.push(Typr._readFont(data, foff));
      }
      return fnts;
    } else
      return [Typr._readFont(data, 0)];
  };
  Typr._readFont = function(data, offset) {
    var bin = Typr._bin;
    var ooff = offset;
    bin.readFixed(data, offset);
    offset += 4;
    var numTables = bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    var tags = [
      "cmap",
      "head",
      "hhea",
      "maxp",
      "hmtx",
      "name",
      "OS/2",
      "post",

      "loca",
      "glyf",
      "kern",

      "CFF ",
      "GPOS",
      "GSUB",
      "SVG "

    ];
    var obj = { _data: data, _offset: ooff };
    var tabs = {};
    for (var i = 0; i < numTables; i++) {
      var tag = bin.readASCII(data, offset, 4);
      offset += 4;
      bin.readUint(data, offset);
      offset += 4;
      var toffset = bin.readUint(data, offset);
      offset += 4;
      var length = bin.readUint(data, offset);
      offset += 4;
      tabs[tag] = { offset: toffset, length };
    }
    for (var i = 0; i < tags.length; i++) {
      var t = tags[i];
      if (tabs[t])
        obj[t.trim()] = Typr[t.trim()].parse(data, tabs[t].offset, tabs[t].length, obj);
    }
    return obj;
  };
  Typr._tabOffset = function(data, tab, foff) {
    var bin = Typr._bin;
    var numTables = bin.readUshort(data, foff + 4);
    var offset = foff + 12;
    for (var i = 0; i < numTables; i++) {
      var tag = bin.readASCII(data, offset, 4);
      offset += 4;
      bin.readUint(data, offset);
      offset += 4;
      var toffset = bin.readUint(data, offset);
      offset += 4;
      bin.readUint(data, offset);
      offset += 4;
      if (tag == tab)
        return toffset;
    }
    return 0;
  };
  Typr._bin = {
    readFixed: function(data, o) {
      return (data[o] << 8 | data[o + 1]) + (data[o + 2] << 8 | data[o + 3]) / (256 * 256 + 4);
    },
    readF2dot14: function(data, o) {
      var num = Typr._bin.readShort(data, o);
      return num / 16384;
    },
    readInt: function(buff, p) {
      return Typr._bin._view(buff).getInt32(p);
    },
    readInt8: function(buff, p) {
      return Typr._bin._view(buff).getInt8(p);
    },
    readShort: function(buff, p) {
      return Typr._bin._view(buff).getInt16(p);
    },
    readUshort: function(buff, p) {
      return Typr._bin._view(buff).getUint16(p);
    },
    readUshorts: function(buff, p, len) {
      var arr = [];
      for (var i = 0; i < len; i++)
        arr.push(Typr._bin.readUshort(buff, p + i * 2));
      return arr;
    },
    readUint: function(buff, p) {
      return Typr._bin._view(buff).getUint32(p);
    },
    readUint64: function(buff, p) {
      return Typr._bin.readUint(buff, p) * (4294967295 + 1) + Typr._bin.readUint(buff, p + 4);
    },
    readASCII: function(buff, p, l) {
      var s = "";
      for (var i = 0; i < l; i++)
        s += String.fromCharCode(buff[p + i]);
      return s;
    },
    readUnicode: function(buff, p, l) {
      var s = "";
      for (var i = 0; i < l; i++) {
        var c = buff[p++] << 8 | buff[p++];
        s += String.fromCharCode(c);
      }
      return s;
    },
    _tdec: typeof window !== "undefined" && window["TextDecoder"] ? new window["TextDecoder"]() : null,
    readUTF8: function(buff, p, l) {
      var tdec = Typr._bin._tdec;
      if (tdec && p == 0 && l == buff.length)
        return tdec["decode"](buff);
      return Typr._bin.readASCII(buff, p, l);
    },
    readBytes: function(buff, p, l) {
      var arr = [];
      for (var i = 0; i < l; i++)
        arr.push(buff[p + i]);
      return arr;
    },
    readASCIIArray: function(buff, p, l) {
      var s = [];
      for (var i = 0; i < l; i++)
        s.push(String.fromCharCode(buff[p + i]));
      return s;
    },
    _view: function(buff) {
      return buff._dataView || (buff._dataView = buff.buffer ? new DataView(buff.buffer, buff.byteOffset, buff.byteLength) : new DataView(new Uint8Array(buff).buffer));
    }
  };
  Typr._lctf = {};
  Typr._lctf.parse = function(data, offset, length, font, subt) {
    var bin = Typr._bin;
    var obj = {};
    var offset0 = offset;
    bin.readFixed(data, offset);
    offset += 4;
    var offScriptList = bin.readUshort(data, offset);
    offset += 2;
    var offFeatureList = bin.readUshort(data, offset);
    offset += 2;
    var offLookupList = bin.readUshort(data, offset);
    offset += 2;
    obj.scriptList = Typr._lctf.readScriptList(data, offset0 + offScriptList);
    obj.featureList = Typr._lctf.readFeatureList(data, offset0 + offFeatureList);
    obj.lookupList = Typr._lctf.readLookupList(data, offset0 + offLookupList, subt);
    return obj;
  };
  Typr._lctf.readLookupList = function(data, offset, subt) {
    var bin = Typr._bin;
    var offset0 = offset;
    var obj = [];
    var count = bin.readUshort(data, offset);
    offset += 2;
    for (var i = 0; i < count; i++) {
      var noff = bin.readUshort(data, offset);
      offset += 2;
      var lut = Typr._lctf.readLookupTable(data, offset0 + noff, subt);
      obj.push(lut);
    }
    return obj;
  };
  Typr._lctf.readLookupTable = function(data, offset, subt) {
    var bin = Typr._bin;
    var offset0 = offset;
    var obj = { tabs: [] };
    obj.ltype = bin.readUshort(data, offset);
    offset += 2;
    obj.flag = bin.readUshort(data, offset);
    offset += 2;
    var cnt = bin.readUshort(data, offset);
    offset += 2;
    var ltype = obj.ltype;
    for (var i = 0; i < cnt; i++) {
      var noff = bin.readUshort(data, offset);
      offset += 2;
      var tab = subt(data, ltype, offset0 + noff, obj);
      obj.tabs.push(tab);
    }
    return obj;
  };
  Typr._lctf.numOfOnes = function(n) {
    var num = 0;
    for (var i = 0; i < 32; i++)
      if ((n >>> i & 1) != 0)
        num++;
    return num;
  };
  Typr._lctf.readClassDef = function(data, offset) {
    var bin = Typr._bin;
    var obj = [];
    var format = bin.readUshort(data, offset);
    offset += 2;
    if (format == 1) {
      var startGlyph = bin.readUshort(data, offset);
      offset += 2;
      var glyphCount = bin.readUshort(data, offset);
      offset += 2;
      for (var i = 0; i < glyphCount; i++) {
        obj.push(startGlyph + i);
        obj.push(startGlyph + i);
        obj.push(bin.readUshort(data, offset));
        offset += 2;
      }
    }
    if (format == 2) {
      var count = bin.readUshort(data, offset);
      offset += 2;
      for (var i = 0; i < count; i++) {
        obj.push(bin.readUshort(data, offset));
        offset += 2;
        obj.push(bin.readUshort(data, offset));
        offset += 2;
        obj.push(bin.readUshort(data, offset));
        offset += 2;
      }
    }
    return obj;
  };
  Typr._lctf.getInterval = function(tab, val) {
    for (var i = 0; i < tab.length; i += 3) {
      var start = tab[i], end = tab[i + 1];
      tab[i + 2];
      if (start <= val && val <= end)
        return i;
    }
    return -1;
  };
  Typr._lctf.readCoverage = function(data, offset) {
    var bin = Typr._bin;
    var cvg = {};
    cvg.fmt = bin.readUshort(data, offset);
    offset += 2;
    var count = bin.readUshort(data, offset);
    offset += 2;
    if (cvg.fmt == 1)
      cvg.tab = bin.readUshorts(data, offset, count);
    if (cvg.fmt == 2)
      cvg.tab = bin.readUshorts(data, offset, count * 3);
    return cvg;
  };
  Typr._lctf.coverageIndex = function(cvg, val) {
    var tab = cvg.tab;
    if (cvg.fmt == 1)
      return tab.indexOf(val);
    if (cvg.fmt == 2) {
      var ind = Typr._lctf.getInterval(tab, val);
      if (ind != -1)
        return tab[ind + 2] + (val - tab[ind]);
    }
    return -1;
  };
  Typr._lctf.readFeatureList = function(data, offset) {
    var bin = Typr._bin;
    var offset0 = offset;
    var obj = [];
    var count = bin.readUshort(data, offset);
    offset += 2;
    for (var i = 0; i < count; i++) {
      var tag = bin.readASCII(data, offset, 4);
      offset += 4;
      var noff = bin.readUshort(data, offset);
      offset += 2;
      var feat = Typr._lctf.readFeatureTable(data, offset0 + noff);
      feat.tag = tag.trim();
      obj.push(feat);
    }
    return obj;
  };
  Typr._lctf.readFeatureTable = function(data, offset) {
    var bin = Typr._bin;
    var offset0 = offset;
    var feat = {};
    var featureParams = bin.readUshort(data, offset);
    offset += 2;
    if (featureParams > 0) {
      feat.featureParams = offset0 + featureParams;
    }
    var lookupCount = bin.readUshort(data, offset);
    offset += 2;
    feat.tab = [];
    for (var i = 0; i < lookupCount; i++)
      feat.tab.push(bin.readUshort(data, offset + 2 * i));
    return feat;
  };
  Typr._lctf.readScriptList = function(data, offset) {
    var bin = Typr._bin;
    var offset0 = offset;
    var obj = {};
    var count = bin.readUshort(data, offset);
    offset += 2;
    for (var i = 0; i < count; i++) {
      var tag = bin.readASCII(data, offset, 4);
      offset += 4;
      var noff = bin.readUshort(data, offset);
      offset += 2;
      obj[tag.trim()] = Typr._lctf.readScriptTable(data, offset0 + noff);
    }
    return obj;
  };
  Typr._lctf.readScriptTable = function(data, offset) {
    var bin = Typr._bin;
    var offset0 = offset;
    var obj = {};
    var defLangSysOff = bin.readUshort(data, offset);
    offset += 2;
    if (defLangSysOff > 0) {
      obj["default"] = Typr._lctf.readLangSysTable(data, offset0 + defLangSysOff);
    }
    var langSysCount = bin.readUshort(data, offset);
    offset += 2;
    for (var i = 0; i < langSysCount; i++) {
      var tag = bin.readASCII(data, offset, 4);
      offset += 4;
      var langSysOff = bin.readUshort(data, offset);
      offset += 2;
      obj[tag.trim()] = Typr._lctf.readLangSysTable(data, offset0 + langSysOff);
    }
    return obj;
  };
  Typr._lctf.readLangSysTable = function(data, offset) {
    var bin = Typr._bin;
    var obj = {};
    bin.readUshort(data, offset);
    offset += 2;
    obj.reqFeature = bin.readUshort(data, offset);
    offset += 2;
    var featureCount = bin.readUshort(data, offset);
    offset += 2;
    obj.features = bin.readUshorts(data, offset, featureCount);
    return obj;
  };
  Typr.CFF = {};
  Typr.CFF.parse = function(data, offset, length) {
    var bin = Typr._bin;
    data = new Uint8Array(data.buffer, offset, length);
    offset = 0;
    data[offset];
    offset++;
    data[offset];
    offset++;
    data[offset];
    offset++;
    data[offset];
    offset++;
    var ninds = [];
    offset = Typr.CFF.readIndex(data, offset, ninds);
    var names = [];
    for (var i = 0; i < ninds.length - 1; i++)
      names.push(bin.readASCII(data, offset + ninds[i], ninds[i + 1] - ninds[i]));
    offset += ninds[ninds.length - 1];
    var tdinds = [];
    offset = Typr.CFF.readIndex(data, offset, tdinds);
    var topDicts = [];
    for (var i = 0; i < tdinds.length - 1; i++)
      topDicts.push(Typr.CFF.readDict(data, offset + tdinds[i], offset + tdinds[i + 1]));
    offset += tdinds[tdinds.length - 1];
    var topdict = topDicts[0];
    var sinds = [];
    offset = Typr.CFF.readIndex(data, offset, sinds);
    var strings = [];
    for (var i = 0; i < sinds.length - 1; i++)
      strings.push(bin.readASCII(data, offset + sinds[i], sinds[i + 1] - sinds[i]));
    offset += sinds[sinds.length - 1];
    Typr.CFF.readSubrs(data, offset, topdict);
    if (topdict.CharStrings) {
      offset = topdict.CharStrings;
      var sinds = [];
      offset = Typr.CFF.readIndex(data, offset, sinds);
      var cstr = [];
      for (var i = 0; i < sinds.length - 1; i++)
        cstr.push(bin.readBytes(data, offset + sinds[i], sinds[i + 1] - sinds[i]));
      topdict.CharStrings = cstr;
    }
    if (topdict.ROS) {
      offset = topdict.FDArray;
      var fdind = [];
      offset = Typr.CFF.readIndex(data, offset, fdind);
      topdict.FDArray = [];
      for (var i = 0; i < fdind.length - 1; i++) {
        var dict = Typr.CFF.readDict(data, offset + fdind[i], offset + fdind[i + 1]);
        Typr.CFF._readFDict(data, dict, strings);
        topdict.FDArray.push(dict);
      }
      offset += fdind[fdind.length - 1];
      offset = topdict.FDSelect;
      topdict.FDSelect = [];
      var fmt = data[offset];
      offset++;
      if (fmt == 3) {
        var rns = bin.readUshort(data, offset);
        offset += 2;
        for (var i = 0; i < rns + 1; i++) {
          topdict.FDSelect.push(bin.readUshort(data, offset), data[offset + 2]);
          offset += 3;
        }
      } else
        throw fmt;
    }
    if (topdict.Encoding)
      topdict.Encoding = Typr.CFF.readEncoding(data, topdict.Encoding, topdict.CharStrings.length);
    if (topdict.charset)
      topdict.charset = Typr.CFF.readCharset(data, topdict.charset, topdict.CharStrings.length);
    Typr.CFF._readFDict(data, topdict, strings);
    return topdict;
  };
  Typr.CFF._readFDict = function(data, dict, ss) {
    var offset;
    if (dict.Private) {
      offset = dict.Private[1];
      dict.Private = Typr.CFF.readDict(data, offset, offset + dict.Private[0]);
      if (dict.Private.Subrs)
        Typr.CFF.readSubrs(data, offset + dict.Private.Subrs, dict.Private);
    }
    for (var p in dict)
      if (["FamilyName", "FontName", "FullName", "Notice", "version", "Copyright"].indexOf(p) != -1)
        dict[p] = ss[dict[p] - 426 + 35];
  };
  Typr.CFF.readSubrs = function(data, offset, obj) {
    var bin = Typr._bin;
    var gsubinds = [];
    offset = Typr.CFF.readIndex(data, offset, gsubinds);
    var bias, nSubrs = gsubinds.length;
    if (nSubrs < 1240)
      bias = 107;
    else if (nSubrs < 33900)
      bias = 1131;
    else
      bias = 32768;
    obj.Bias = bias;
    obj.Subrs = [];
    for (var i = 0; i < gsubinds.length - 1; i++)
      obj.Subrs.push(bin.readBytes(data, offset + gsubinds[i], gsubinds[i + 1] - gsubinds[i]));
  };
  Typr.CFF.tableSE = [
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    12,
    13,
    14,
    15,
    16,
    17,
    18,
    19,
    20,
    21,
    22,
    23,
    24,
    25,
    26,
    27,
    28,
    29,
    30,
    31,
    32,
    33,
    34,
    35,
    36,
    37,
    38,
    39,
    40,
    41,
    42,
    43,
    44,
    45,
    46,
    47,
    48,
    49,
    50,
    51,
    52,
    53,
    54,
    55,
    56,
    57,
    58,
    59,
    60,
    61,
    62,
    63,
    64,
    65,
    66,
    67,
    68,
    69,
    70,
    71,
    72,
    73,
    74,
    75,
    76,
    77,
    78,
    79,
    80,
    81,
    82,
    83,
    84,
    85,
    86,
    87,
    88,
    89,
    90,
    91,
    92,
    93,
    94,
    95,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    96,
    97,
    98,
    99,
    100,
    101,
    102,
    103,
    104,
    105,
    106,
    107,
    108,
    109,
    110,
    0,
    111,
    112,
    113,
    114,
    0,
    115,
    116,
    117,
    118,
    119,
    120,
    121,
    122,
    0,
    123,
    0,
    124,
    125,
    126,
    127,
    128,
    129,
    130,
    131,
    0,
    132,
    133,
    0,
    134,
    135,
    136,
    137,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    138,
    0,
    139,
    0,
    0,
    0,
    0,
    140,
    141,
    142,
    143,
    0,
    0,
    0,
    0,
    0,
    144,
    0,
    0,
    0,
    145,
    0,
    0,
    146,
    147,
    148,
    149,
    0,
    0,
    0,
    0
  ];
  Typr.CFF.glyphByUnicode = function(cff, code) {
    for (var i = 0; i < cff.charset.length; i++)
      if (cff.charset[i] == code)
        return i;
    return -1;
  };
  Typr.CFF.glyphBySE = function(cff, charcode) {
    if (charcode < 0 || charcode > 255)
      return -1;
    return Typr.CFF.glyphByUnicode(cff, Typr.CFF.tableSE[charcode]);
  };
  Typr.CFF.readEncoding = function(data, offset, num) {
    Typr._bin;
    var array = [".notdef"];
    var format = data[offset];
    offset++;
    if (format == 0) {
      var nCodes = data[offset];
      offset++;
      for (var i = 0; i < nCodes; i++)
        array.push(data[offset + i]);
    } else
      throw "error: unknown encoding format: " + format;
    return array;
  };
  Typr.CFF.readCharset = function(data, offset, num) {
    var bin = Typr._bin;
    var charset = [".notdef"];
    var format = data[offset];
    offset++;
    if (format == 0) {
      for (var i = 0; i < num; i++) {
        var first = bin.readUshort(data, offset);
        offset += 2;
        charset.push(first);
      }
    } else if (format == 1 || format == 2) {
      while (charset.length < num) {
        var first = bin.readUshort(data, offset);
        offset += 2;
        var nLeft = 0;
        if (format == 1) {
          nLeft = data[offset];
          offset++;
        } else {
          nLeft = bin.readUshort(data, offset);
          offset += 2;
        }
        for (var i = 0; i <= nLeft; i++) {
          charset.push(first);
          first++;
        }
      }
    } else
      throw "error: format: " + format;
    return charset;
  };
  Typr.CFF.readIndex = function(data, offset, inds) {
    var bin = Typr._bin;
    var count = bin.readUshort(data, offset) + 1;
    offset += 2;
    var offsize = data[offset];
    offset++;
    if (offsize == 1)
      for (var i = 0; i < count; i++)
        inds.push(data[offset + i]);
    else if (offsize == 2)
      for (var i = 0; i < count; i++)
        inds.push(bin.readUshort(data, offset + i * 2));
    else if (offsize == 3)
      for (var i = 0; i < count; i++)
        inds.push(bin.readUint(data, offset + i * 3 - 1) & 16777215);
    else if (count != 1)
      throw "unsupported offset size: " + offsize + ", count: " + count;
    offset += count * offsize;
    return offset - 1;
  };
  Typr.CFF.getCharString = function(data, offset, o) {
    var bin = Typr._bin;
    var b0 = data[offset], b1 = data[offset + 1];
    data[offset + 2];
    data[offset + 3];
    data[offset + 4];
    var vs = 1;
    var op = null, val = null;
    if (b0 <= 20) {
      op = b0;
      vs = 1;
    }
    if (b0 == 12) {
      op = b0 * 100 + b1;
      vs = 2;
    }
    if (21 <= b0 && b0 <= 27) {
      op = b0;
      vs = 1;
    }
    if (b0 == 28) {
      val = bin.readShort(data, offset + 1);
      vs = 3;
    }
    if (29 <= b0 && b0 <= 31) {
      op = b0;
      vs = 1;
    }
    if (32 <= b0 && b0 <= 246) {
      val = b0 - 139;
      vs = 1;
    }
    if (247 <= b0 && b0 <= 250) {
      val = (b0 - 247) * 256 + b1 + 108;
      vs = 2;
    }
    if (251 <= b0 && b0 <= 254) {
      val = -(b0 - 251) * 256 - b1 - 108;
      vs = 2;
    }
    if (b0 == 255) {
      val = bin.readInt(data, offset + 1) / 65535;
      vs = 5;
    }
    o.val = val != null ? val : "o" + op;
    o.size = vs;
  };
  Typr.CFF.readCharString = function(data, offset, length) {
    var end = offset + length;
    var bin = Typr._bin;
    var arr = [];
    while (offset < end) {
      var b0 = data[offset], b1 = data[offset + 1];
      data[offset + 2];
      data[offset + 3];
      data[offset + 4];
      var vs = 1;
      var op = null, val = null;
      if (b0 <= 20) {
        op = b0;
        vs = 1;
      }
      if (b0 == 12) {
        op = b0 * 100 + b1;
        vs = 2;
      }
      if (b0 == 19 || b0 == 20) {
        op = b0;
        vs = 2;
      }
      if (21 <= b0 && b0 <= 27) {
        op = b0;
        vs = 1;
      }
      if (b0 == 28) {
        val = bin.readShort(data, offset + 1);
        vs = 3;
      }
      if (29 <= b0 && b0 <= 31) {
        op = b0;
        vs = 1;
      }
      if (32 <= b0 && b0 <= 246) {
        val = b0 - 139;
        vs = 1;
      }
      if (247 <= b0 && b0 <= 250) {
        val = (b0 - 247) * 256 + b1 + 108;
        vs = 2;
      }
      if (251 <= b0 && b0 <= 254) {
        val = -(b0 - 251) * 256 - b1 - 108;
        vs = 2;
      }
      if (b0 == 255) {
        val = bin.readInt(data, offset + 1) / 65535;
        vs = 5;
      }
      arr.push(val != null ? val : "o" + op);
      offset += vs;
    }
    return arr;
  };
  Typr.CFF.readDict = function(data, offset, end) {
    var bin = Typr._bin;
    var dict = {};
    var carr = [];
    while (offset < end) {
      var b0 = data[offset], b1 = data[offset + 1];
      data[offset + 2];
      data[offset + 3];
      data[offset + 4];
      var vs = 1;
      var key = null, val = null;
      if (b0 == 28) {
        val = bin.readShort(data, offset + 1);
        vs = 3;
      }
      if (b0 == 29) {
        val = bin.readInt(data, offset + 1);
        vs = 5;
      }
      if (32 <= b0 && b0 <= 246) {
        val = b0 - 139;
        vs = 1;
      }
      if (247 <= b0 && b0 <= 250) {
        val = (b0 - 247) * 256 + b1 + 108;
        vs = 2;
      }
      if (251 <= b0 && b0 <= 254) {
        val = -(b0 - 251) * 256 - b1 - 108;
        vs = 2;
      }
      if (b0 == 255) {
        val = bin.readInt(data, offset + 1) / 65535;
        vs = 5;
        throw "unknown number";
      }
      if (b0 == 30) {
        var nibs = [];
        vs = 1;
        while (true) {
          var b = data[offset + vs];
          vs++;
          var nib0 = b >> 4, nib1 = b & 15;
          if (nib0 != 15)
            nibs.push(nib0);
          if (nib1 != 15)
            nibs.push(nib1);
          if (nib1 == 15)
            break;
        }
        var s = "";
        var chars = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, ".", "e", "e-", "reserved", "-", "endOfNumber"];
        for (var i = 0; i < nibs.length; i++)
          s += chars[nibs[i]];
        val = parseFloat(s);
      }
      if (b0 <= 21) {
        var keys = [
          "version",
          "Notice",
          "FullName",
          "FamilyName",
          "Weight",
          "FontBBox",
          "BlueValues",
          "OtherBlues",
          "FamilyBlues",
          "FamilyOtherBlues",
          "StdHW",
          "StdVW",
          "escape",
          "UniqueID",
          "XUID",
          "charset",
          "Encoding",
          "CharStrings",
          "Private",
          "Subrs",
          "defaultWidthX",
          "nominalWidthX"
        ];
        key = keys[b0];
        vs = 1;
        if (b0 == 12) {
          var keys = [
            "Copyright",
            "isFixedPitch",
            "ItalicAngle",
            "UnderlinePosition",
            "UnderlineThickness",
            "PaintType",
            "CharstringType",
            "FontMatrix",
            "StrokeWidth",
            "BlueScale",
            "BlueShift",
            "BlueFuzz",
            "StemSnapH",
            "StemSnapV",
            "ForceBold",
            0,
            0,
            "LanguageGroup",
            "ExpansionFactor",
            "initialRandomSeed",
            "SyntheticBase",
            "PostScript",
            "BaseFontName",
            "BaseFontBlend",
            0,
            0,
            0,
            0,
            0,
            0,
            "ROS",
            "CIDFontVersion",
            "CIDFontRevision",
            "CIDFontType",
            "CIDCount",
            "UIDBase",
            "FDArray",
            "FDSelect",
            "FontName"
          ];
          key = keys[b1];
          vs = 2;
        }
      }
      if (key != null) {
        dict[key] = carr.length == 1 ? carr[0] : carr;
        carr = [];
      } else
        carr.push(val);
      offset += vs;
    }
    return dict;
  };
  Typr.cmap = {};
  Typr.cmap.parse = function(data, offset, length) {
    data = new Uint8Array(data.buffer, offset, length);
    offset = 0;
    var bin = Typr._bin;
    var obj = {};
    bin.readUshort(data, offset);
    offset += 2;
    var numTables = bin.readUshort(data, offset);
    offset += 2;
    var offs = [];
    obj.tables = [];
    for (var i = 0; i < numTables; i++) {
      var platformID = bin.readUshort(data, offset);
      offset += 2;
      var encodingID = bin.readUshort(data, offset);
      offset += 2;
      var noffset = bin.readUint(data, offset);
      offset += 4;
      var id = "p" + platformID + "e" + encodingID;
      var tind = offs.indexOf(noffset);
      if (tind == -1) {
        tind = obj.tables.length;
        var subt;
        offs.push(noffset);
        var format = bin.readUshort(data, noffset);
        if (format == 0)
          subt = Typr.cmap.parse0(data, noffset);
        else if (format == 4)
          subt = Typr.cmap.parse4(data, noffset);
        else if (format == 6)
          subt = Typr.cmap.parse6(data, noffset);
        else if (format == 12)
          subt = Typr.cmap.parse12(data, noffset);
        else
          console.warn("unknown format: " + format, platformID, encodingID, noffset);
        obj.tables.push(subt);
      }
      if (obj[id] != null)
        throw "multiple tables for one platform+encoding";
      obj[id] = tind;
    }
    return obj;
  };
  Typr.cmap.parse0 = function(data, offset) {
    var bin = Typr._bin;
    var obj = {};
    obj.format = bin.readUshort(data, offset);
    offset += 2;
    var len = bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    obj.map = [];
    for (var i = 0; i < len - 6; i++)
      obj.map.push(data[offset + i]);
    return obj;
  };
  Typr.cmap.parse4 = function(data, offset) {
    var bin = Typr._bin;
    var offset0 = offset;
    var obj = {};
    obj.format = bin.readUshort(data, offset);
    offset += 2;
    var length = bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    var segCountX2 = bin.readUshort(data, offset);
    offset += 2;
    var segCount = segCountX2 / 2;
    obj.searchRange = bin.readUshort(data, offset);
    offset += 2;
    obj.entrySelector = bin.readUshort(data, offset);
    offset += 2;
    obj.rangeShift = bin.readUshort(data, offset);
    offset += 2;
    obj.endCount = bin.readUshorts(data, offset, segCount);
    offset += segCount * 2;
    offset += 2;
    obj.startCount = bin.readUshorts(data, offset, segCount);
    offset += segCount * 2;
    obj.idDelta = [];
    for (var i = 0; i < segCount; i++) {
      obj.idDelta.push(bin.readShort(data, offset));
      offset += 2;
    }
    obj.idRangeOffset = bin.readUshorts(data, offset, segCount);
    offset += segCount * 2;
    obj.glyphIdArray = [];
    while (offset < offset0 + length) {
      obj.glyphIdArray.push(bin.readUshort(data, offset));
      offset += 2;
    }
    return obj;
  };
  Typr.cmap.parse6 = function(data, offset) {
    var bin = Typr._bin;
    var obj = {};
    obj.format = bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    obj.firstCode = bin.readUshort(data, offset);
    offset += 2;
    var entryCount = bin.readUshort(data, offset);
    offset += 2;
    obj.glyphIdArray = [];
    for (var i = 0; i < entryCount; i++) {
      obj.glyphIdArray.push(bin.readUshort(data, offset));
      offset += 2;
    }
    return obj;
  };
  Typr.cmap.parse12 = function(data, offset) {
    var bin = Typr._bin;
    var obj = {};
    obj.format = bin.readUshort(data, offset);
    offset += 2;
    offset += 2;
    bin.readUint(data, offset);
    offset += 4;
    bin.readUint(data, offset);
    offset += 4;
    var nGroups = bin.readUint(data, offset);
    offset += 4;
    obj.groups = [];
    for (var i = 0; i < nGroups; i++) {
      var off = offset + i * 12;
      var startCharCode = bin.readUint(data, off + 0);
      var endCharCode = bin.readUint(data, off + 4);
      var startGlyphID = bin.readUint(data, off + 8);
      obj.groups.push([startCharCode, endCharCode, startGlyphID]);
    }
    return obj;
  };
  Typr.glyf = {};
  Typr.glyf.parse = function(data, offset, length, font) {
    var obj = [];
    for (var g = 0; g < font.maxp.numGlyphs; g++)
      obj.push(null);
    return obj;
  };
  Typr.glyf._parseGlyf = function(font, g) {
    var bin = Typr._bin;
    var data = font._data;
    var offset = Typr._tabOffset(data, "glyf", font._offset) + font.loca[g];
    if (font.loca[g] == font.loca[g + 1])
      return null;
    var gl = {};
    gl.noc = bin.readShort(data, offset);
    offset += 2;
    gl.xMin = bin.readShort(data, offset);
    offset += 2;
    gl.yMin = bin.readShort(data, offset);
    offset += 2;
    gl.xMax = bin.readShort(data, offset);
    offset += 2;
    gl.yMax = bin.readShort(data, offset);
    offset += 2;
    if (gl.xMin >= gl.xMax || gl.yMin >= gl.yMax)
      return null;
    if (gl.noc > 0) {
      gl.endPts = [];
      for (var i = 0; i < gl.noc; i++) {
        gl.endPts.push(bin.readUshort(data, offset));
        offset += 2;
      }
      var instructionLength = bin.readUshort(data, offset);
      offset += 2;
      if (data.length - offset < instructionLength)
        return null;
      gl.instructions = bin.readBytes(data, offset, instructionLength);
      offset += instructionLength;
      var crdnum = gl.endPts[gl.noc - 1] + 1;
      gl.flags = [];
      for (var i = 0; i < crdnum; i++) {
        var flag = data[offset];
        offset++;
        gl.flags.push(flag);
        if ((flag & 8) != 0) {
          var rep = data[offset];
          offset++;
          for (var j = 0; j < rep; j++) {
            gl.flags.push(flag);
            i++;
          }
        }
      }
      gl.xs = [];
      for (var i = 0; i < crdnum; i++) {
        var i8 = (gl.flags[i] & 2) != 0, same = (gl.flags[i] & 16) != 0;
        if (i8) {
          gl.xs.push(same ? data[offset] : -data[offset]);
          offset++;
        } else {
          if (same)
            gl.xs.push(0);
          else {
            gl.xs.push(bin.readShort(data, offset));
            offset += 2;
          }
        }
      }
      gl.ys = [];
      for (var i = 0; i < crdnum; i++) {
        var i8 = (gl.flags[i] & 4) != 0, same = (gl.flags[i] & 32) != 0;
        if (i8) {
          gl.ys.push(same ? data[offset] : -data[offset]);
          offset++;
        } else {
          if (same)
            gl.ys.push(0);
          else {
            gl.ys.push(bin.readShort(data, offset));
            offset += 2;
          }
        }
      }
      var x = 0, y = 0;
      for (var i = 0; i < crdnum; i++) {
        x += gl.xs[i];
        y += gl.ys[i];
        gl.xs[i] = x;
        gl.ys[i] = y;
      }
    } else {
      var ARG_1_AND_2_ARE_WORDS = 1 << 0;
      var ARGS_ARE_XY_VALUES = 1 << 1;
      var WE_HAVE_A_SCALE = 1 << 3;
      var MORE_COMPONENTS = 1 << 5;
      var WE_HAVE_AN_X_AND_Y_SCALE = 1 << 6;
      var WE_HAVE_A_TWO_BY_TWO = 1 << 7;
      var WE_HAVE_INSTRUCTIONS = 1 << 8;
      gl.parts = [];
      var flags;
      do {
        flags = bin.readUshort(data, offset);
        offset += 2;
        var part = { m: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, p1: -1, p2: -1 };
        gl.parts.push(part);
        part.glyphIndex = bin.readUshort(data, offset);
        offset += 2;
        if (flags & ARG_1_AND_2_ARE_WORDS) {
          var arg1 = bin.readShort(data, offset);
          offset += 2;
          var arg2 = bin.readShort(data, offset);
          offset += 2;
        } else {
          var arg1 = bin.readInt8(data, offset);
          offset++;
          var arg2 = bin.readInt8(data, offset);
          offset++;
        }
        if (flags & ARGS_ARE_XY_VALUES) {
          part.m.tx = arg1;
          part.m.ty = arg2;
        } else {
          part.p1 = arg1;
          part.p2 = arg2;
        }
        if (flags & WE_HAVE_A_SCALE) {
          part.m.a = part.m.d = bin.readF2dot14(data, offset);
          offset += 2;
        } else if (flags & WE_HAVE_AN_X_AND_Y_SCALE) {
          part.m.a = bin.readF2dot14(data, offset);
          offset += 2;
          part.m.d = bin.readF2dot14(data, offset);
          offset += 2;
        } else if (flags & WE_HAVE_A_TWO_BY_TWO) {
          part.m.a = bin.readF2dot14(data, offset);
          offset += 2;
          part.m.b = bin.readF2dot14(data, offset);
          offset += 2;
          part.m.c = bin.readF2dot14(data, offset);
          offset += 2;
          part.m.d = bin.readF2dot14(data, offset);
          offset += 2;
        }
      } while (flags & MORE_COMPONENTS);
      if (flags & WE_HAVE_INSTRUCTIONS) {
        var numInstr = bin.readUshort(data, offset);
        offset += 2;
        gl.instr = [];
        for (var i = 0; i < numInstr; i++) {
          gl.instr.push(data[offset]);
          offset++;
        }
      }
    }
    return gl;
  };
  Typr.GPOS = {};
  Typr.GPOS.parse = function(data, offset, length, font) {
    return Typr._lctf.parse(data, offset, length, font, Typr.GPOS.subt);
  };
  Typr.GPOS.subt = function(data, ltype, offset, ltable) {
    var bin = Typr._bin, offset0 = offset, tab = {};
    tab.fmt = bin.readUshort(data, offset);
    offset += 2;
    if (ltype == 1 || ltype == 2 || ltype == 3 || ltype == 7 || ltype == 8 && tab.fmt <= 2) {
      var covOff = bin.readUshort(data, offset);
      offset += 2;
      tab.coverage = Typr._lctf.readCoverage(data, covOff + offset0);
    }
    if (ltype == 1 && tab.fmt == 1) {
      var valFmt1 = bin.readUshort(data, offset);
      offset += 2;
      var ones1 = Typr._lctf.numOfOnes(valFmt1);
      if (valFmt1 != 0)
        tab.pos = Typr.GPOS.readValueRecord(data, offset, valFmt1);
    } else if (ltype == 2 && tab.fmt >= 1 && tab.fmt <= 2) {
      var valFmt1 = bin.readUshort(data, offset);
      offset += 2;
      var valFmt2 = bin.readUshort(data, offset);
      offset += 2;
      var ones1 = Typr._lctf.numOfOnes(valFmt1);
      var ones2 = Typr._lctf.numOfOnes(valFmt2);
      if (tab.fmt == 1) {
        tab.pairsets = [];
        var psc = bin.readUshort(data, offset);
        offset += 2;
        for (var i = 0; i < psc; i++) {
          var psoff = offset0 + bin.readUshort(data, offset);
          offset += 2;
          var pvc = bin.readUshort(data, psoff);
          psoff += 2;
          var arr = [];
          for (var j = 0; j < pvc; j++) {
            var gid2 = bin.readUshort(data, psoff);
            psoff += 2;
            var value1, value2;
            if (valFmt1 != 0) {
              value1 = Typr.GPOS.readValueRecord(data, psoff, valFmt1);
              psoff += ones1 * 2;
            }
            if (valFmt2 != 0) {
              value2 = Typr.GPOS.readValueRecord(data, psoff, valFmt2);
              psoff += ones2 * 2;
            }
            arr.push({ gid2, val1: value1, val2: value2 });
          }
          tab.pairsets.push(arr);
        }
      }
      if (tab.fmt == 2) {
        var classDef1 = bin.readUshort(data, offset);
        offset += 2;
        var classDef2 = bin.readUshort(data, offset);
        offset += 2;
        var class1Count = bin.readUshort(data, offset);
        offset += 2;
        var class2Count = bin.readUshort(data, offset);
        offset += 2;
        tab.classDef1 = Typr._lctf.readClassDef(data, offset0 + classDef1);
        tab.classDef2 = Typr._lctf.readClassDef(data, offset0 + classDef2);
        tab.matrix = [];
        for (var i = 0; i < class1Count; i++) {
          var row = [];
          for (var j = 0; j < class2Count; j++) {
            var value1 = null, value2 = null;
            if (valFmt1 != 0) {
              value1 = Typr.GPOS.readValueRecord(data, offset, valFmt1);
              offset += ones1 * 2;
            }
            if (valFmt2 != 0) {
              value2 = Typr.GPOS.readValueRecord(data, offset, valFmt2);
              offset += ones2 * 2;
            }
            row.push({ val1: value1, val2: value2 });
          }
          tab.matrix.push(row);
        }
      }
    } else if (ltype == 9 && tab.fmt == 1) {
      var extType = bin.readUshort(data, offset);
      offset += 2;
      var extOffset = bin.readUint(data, offset);
      offset += 4;
      if (ltable.ltype == 9) {
        ltable.ltype = extType;
      } else if (ltable.ltype != extType) {
        throw "invalid extension substitution";
      }
      return Typr.GPOS.subt(data, ltable.ltype, offset0 + extOffset);
    } else
      console.warn("unsupported GPOS table LookupType", ltype, "format", tab.fmt);
    return tab;
  };
  Typr.GPOS.readValueRecord = function(data, offset, valFmt) {
    var bin = Typr._bin;
    var arr = [];
    arr.push(valFmt & 1 ? bin.readShort(data, offset) : 0);
    offset += valFmt & 1 ? 2 : 0;
    arr.push(valFmt & 2 ? bin.readShort(data, offset) : 0);
    offset += valFmt & 2 ? 2 : 0;
    arr.push(valFmt & 4 ? bin.readShort(data, offset) : 0);
    offset += valFmt & 4 ? 2 : 0;
    arr.push(valFmt & 8 ? bin.readShort(data, offset) : 0);
    offset += valFmt & 8 ? 2 : 0;
    return arr;
  };
  Typr.GSUB = {};
  Typr.GSUB.parse = function(data, offset, length, font) {
    return Typr._lctf.parse(data, offset, length, font, Typr.GSUB.subt);
  };
  Typr.GSUB.subt = function(data, ltype, offset, ltable) {
    var bin = Typr._bin, offset0 = offset, tab = {};
    tab.fmt = bin.readUshort(data, offset);
    offset += 2;
    if (ltype != 1 && ltype != 4 && ltype != 5 && ltype != 6)
      return null;
    if (ltype == 1 || ltype == 4 || ltype == 5 && tab.fmt <= 2 || ltype == 6 && tab.fmt <= 2) {
      var covOff = bin.readUshort(data, offset);
      offset += 2;
      tab.coverage = Typr._lctf.readCoverage(data, offset0 + covOff);
    }
    if (ltype == 1 && tab.fmt >= 1 && tab.fmt <= 2) {
      if (tab.fmt == 1) {
        tab.delta = bin.readShort(data, offset);
        offset += 2;
      } else if (tab.fmt == 2) {
        var cnt = bin.readUshort(data, offset);
        offset += 2;
        tab.newg = bin.readUshorts(data, offset, cnt);
        offset += tab.newg.length * 2;
      }
    } else if (ltype == 4) {
      tab.vals = [];
      var cnt = bin.readUshort(data, offset);
      offset += 2;
      for (var i = 0; i < cnt; i++) {
        var loff = bin.readUshort(data, offset);
        offset += 2;
        tab.vals.push(Typr.GSUB.readLigatureSet(data, offset0 + loff));
      }
    } else if (ltype == 5 && tab.fmt == 2) {
      if (tab.fmt == 2) {
        var cDefOffset = bin.readUshort(data, offset);
        offset += 2;
        tab.cDef = Typr._lctf.readClassDef(data, offset0 + cDefOffset);
        tab.scset = [];
        var subClassSetCount = bin.readUshort(data, offset);
        offset += 2;
        for (var i = 0; i < subClassSetCount; i++) {
          var scsOff = bin.readUshort(data, offset);
          offset += 2;
          tab.scset.push(scsOff == 0 ? null : Typr.GSUB.readSubClassSet(data, offset0 + scsOff));
        }
      }
    } else if (ltype == 6 && tab.fmt == 3) {
      if (tab.fmt == 3) {
        for (var i = 0; i < 3; i++) {
          var cnt = bin.readUshort(data, offset);
          offset += 2;
          var cvgs = [];
          for (var j = 0; j < cnt; j++)
            cvgs.push(Typr._lctf.readCoverage(data, offset0 + bin.readUshort(data, offset + j * 2)));
          offset += cnt * 2;
          if (i == 0)
            tab.backCvg = cvgs;
          if (i == 1)
            tab.inptCvg = cvgs;
          if (i == 2)
            tab.ahedCvg = cvgs;
        }
        var cnt = bin.readUshort(data, offset);
        offset += 2;
        tab.lookupRec = Typr.GSUB.readSubstLookupRecords(data, offset, cnt);
      }
    } else if (ltype == 7 && tab.fmt == 1) {
      var extType = bin.readUshort(data, offset);
      offset += 2;
      var extOffset = bin.readUint(data, offset);
      offset += 4;
      if (ltable.ltype == 9) {
        ltable.ltype = extType;
      } else if (ltable.ltype != extType) {
        throw "invalid extension substitution";
      }
      return Typr.GSUB.subt(data, ltable.ltype, offset0 + extOffset);
    } else
      console.warn("unsupported GSUB table LookupType", ltype, "format", tab.fmt);
    return tab;
  };
  Typr.GSUB.readSubClassSet = function(data, offset) {
    var rUs = Typr._bin.readUshort, offset0 = offset, lset = [];
    var cnt = rUs(data, offset);
    offset += 2;
    for (var i = 0; i < cnt; i++) {
      var loff = rUs(data, offset);
      offset += 2;
      lset.push(Typr.GSUB.readSubClassRule(data, offset0 + loff));
    }
    return lset;
  };
  Typr.GSUB.readSubClassRule = function(data, offset) {
    var rUs = Typr._bin.readUshort, rule = {};
    var gcount = rUs(data, offset);
    offset += 2;
    var scount = rUs(data, offset);
    offset += 2;
    rule.input = [];
    for (var i = 0; i < gcount - 1; i++) {
      rule.input.push(rUs(data, offset));
      offset += 2;
    }
    rule.substLookupRecords = Typr.GSUB.readSubstLookupRecords(data, offset, scount);
    return rule;
  };
  Typr.GSUB.readSubstLookupRecords = function(data, offset, cnt) {
    var rUs = Typr._bin.readUshort;
    var out = [];
    for (var i = 0; i < cnt; i++) {
      out.push(rUs(data, offset), rUs(data, offset + 2));
      offset += 4;
    }
    return out;
  };
  Typr.GSUB.readChainSubClassSet = function(data, offset) {
    var bin = Typr._bin, offset0 = offset, lset = [];
    var cnt = bin.readUshort(data, offset);
    offset += 2;
    for (var i = 0; i < cnt; i++) {
      var loff = bin.readUshort(data, offset);
      offset += 2;
      lset.push(Typr.GSUB.readChainSubClassRule(data, offset0 + loff));
    }
    return lset;
  };
  Typr.GSUB.readChainSubClassRule = function(data, offset) {
    var bin = Typr._bin, rule = {};
    var pps = ["backtrack", "input", "lookahead"];
    for (var pi = 0; pi < pps.length; pi++) {
      var cnt = bin.readUshort(data, offset);
      offset += 2;
      if (pi == 1)
        cnt--;
      rule[pps[pi]] = bin.readUshorts(data, offset, cnt);
      offset += rule[pps[pi]].length * 2;
    }
    var cnt = bin.readUshort(data, offset);
    offset += 2;
    rule.subst = bin.readUshorts(data, offset, cnt * 2);
    offset += rule.subst.length * 2;
    return rule;
  };
  Typr.GSUB.readLigatureSet = function(data, offset) {
    var bin = Typr._bin, offset0 = offset, lset = [];
    var lcnt = bin.readUshort(data, offset);
    offset += 2;
    for (var j = 0; j < lcnt; j++) {
      var loff = bin.readUshort(data, offset);
      offset += 2;
      lset.push(Typr.GSUB.readLigature(data, offset0 + loff));
    }
    return lset;
  };
  Typr.GSUB.readLigature = function(data, offset) {
    var bin = Typr._bin, lig = { chain: [] };
    lig.nglyph = bin.readUshort(data, offset);
    offset += 2;
    var ccnt = bin.readUshort(data, offset);
    offset += 2;
    for (var k = 0; k < ccnt - 1; k++) {
      lig.chain.push(bin.readUshort(data, offset));
      offset += 2;
    }
    return lig;
  };
  Typr.head = {};
  Typr.head.parse = function(data, offset, length) {
    var bin = Typr._bin;
    var obj = {};
    bin.readFixed(data, offset);
    offset += 4;
    obj.fontRevision = bin.readFixed(data, offset);
    offset += 4;
    bin.readUint(data, offset);
    offset += 4;
    bin.readUint(data, offset);
    offset += 4;
    obj.flags = bin.readUshort(data, offset);
    offset += 2;
    obj.unitsPerEm = bin.readUshort(data, offset);
    offset += 2;
    obj.created = bin.readUint64(data, offset);
    offset += 8;
    obj.modified = bin.readUint64(data, offset);
    offset += 8;
    obj.xMin = bin.readShort(data, offset);
    offset += 2;
    obj.yMin = bin.readShort(data, offset);
    offset += 2;
    obj.xMax = bin.readShort(data, offset);
    offset += 2;
    obj.yMax = bin.readShort(data, offset);
    offset += 2;
    obj.macStyle = bin.readUshort(data, offset);
    offset += 2;
    obj.lowestRecPPEM = bin.readUshort(data, offset);
    offset += 2;
    obj.fontDirectionHint = bin.readShort(data, offset);
    offset += 2;
    obj.indexToLocFormat = bin.readShort(data, offset);
    offset += 2;
    obj.glyphDataFormat = bin.readShort(data, offset);
    offset += 2;
    return obj;
  };
  Typr.hhea = {};
  Typr.hhea.parse = function(data, offset, length) {
    var bin = Typr._bin;
    var obj = {};
    bin.readFixed(data, offset);
    offset += 4;
    obj.ascender = bin.readShort(data, offset);
    offset += 2;
    obj.descender = bin.readShort(data, offset);
    offset += 2;
    obj.lineGap = bin.readShort(data, offset);
    offset += 2;
    obj.advanceWidthMax = bin.readUshort(data, offset);
    offset += 2;
    obj.minLeftSideBearing = bin.readShort(data, offset);
    offset += 2;
    obj.minRightSideBearing = bin.readShort(data, offset);
    offset += 2;
    obj.xMaxExtent = bin.readShort(data, offset);
    offset += 2;
    obj.caretSlopeRise = bin.readShort(data, offset);
    offset += 2;
    obj.caretSlopeRun = bin.readShort(data, offset);
    offset += 2;
    obj.caretOffset = bin.readShort(data, offset);
    offset += 2;
    offset += 4 * 2;
    obj.metricDataFormat = bin.readShort(data, offset);
    offset += 2;
    obj.numberOfHMetrics = bin.readUshort(data, offset);
    offset += 2;
    return obj;
  };
  Typr.hmtx = {};
  Typr.hmtx.parse = function(data, offset, length, font) {
    var bin = Typr._bin;
    var obj = {};
    obj.aWidth = [];
    obj.lsBearing = [];
    var aw = 0, lsb = 0;
    for (var i = 0; i < font.maxp.numGlyphs; i++) {
      if (i < font.hhea.numberOfHMetrics) {
        aw = bin.readUshort(data, offset);
        offset += 2;
        lsb = bin.readShort(data, offset);
        offset += 2;
      }
      obj.aWidth.push(aw);
      obj.lsBearing.push(lsb);
    }
    return obj;
  };
  Typr.kern = {};
  Typr.kern.parse = function(data, offset, length, font) {
    var bin = Typr._bin;
    var version = bin.readUshort(data, offset);
    offset += 2;
    if (version == 1)
      return Typr.kern.parseV1(data, offset - 2, length, font);
    var nTables = bin.readUshort(data, offset);
    offset += 2;
    var map2 = { glyph1: [], rval: [] };
    for (var i = 0; i < nTables; i++) {
      offset += 2;
      var length = bin.readUshort(data, offset);
      offset += 2;
      var coverage = bin.readUshort(data, offset);
      offset += 2;
      var format = coverage >>> 8;
      format &= 15;
      if (format == 0)
        offset = Typr.kern.readFormat0(data, offset, map2);
      else
        throw "unknown kern table format: " + format;
    }
    return map2;
  };
  Typr.kern.parseV1 = function(data, offset, length, font) {
    var bin = Typr._bin;
    bin.readFixed(data, offset);
    offset += 4;
    var nTables = bin.readUint(data, offset);
    offset += 4;
    var map2 = { glyph1: [], rval: [] };
    for (var i = 0; i < nTables; i++) {
      bin.readUint(data, offset);
      offset += 4;
      var coverage = bin.readUshort(data, offset);
      offset += 2;
      bin.readUshort(data, offset);
      offset += 2;
      var format = coverage >>> 8;
      format &= 15;
      if (format == 0)
        offset = Typr.kern.readFormat0(data, offset, map2);
      else
        throw "unknown kern table format: " + format;
    }
    return map2;
  };
  Typr.kern.readFormat0 = function(data, offset, map2) {
    var bin = Typr._bin;
    var pleft = -1;
    var nPairs = bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    for (var j = 0; j < nPairs; j++) {
      var left = bin.readUshort(data, offset);
      offset += 2;
      var right = bin.readUshort(data, offset);
      offset += 2;
      var value = bin.readShort(data, offset);
      offset += 2;
      if (left != pleft) {
        map2.glyph1.push(left);
        map2.rval.push({ glyph2: [], vals: [] });
      }
      var rval = map2.rval[map2.rval.length - 1];
      rval.glyph2.push(right);
      rval.vals.push(value);
      pleft = left;
    }
    return offset;
  };
  Typr.loca = {};
  Typr.loca.parse = function(data, offset, length, font) {
    var bin = Typr._bin;
    var obj = [];
    var ver = font.head.indexToLocFormat;
    var len = font.maxp.numGlyphs + 1;
    if (ver == 0)
      for (var i = 0; i < len; i++)
        obj.push(bin.readUshort(data, offset + (i << 1)) << 1);
    if (ver == 1)
      for (var i = 0; i < len; i++)
        obj.push(bin.readUint(data, offset + (i << 2)));
    return obj;
  };
  Typr.maxp = {};
  Typr.maxp.parse = function(data, offset, length) {
    var bin = Typr._bin;
    var obj = {};
    var ver = bin.readUint(data, offset);
    offset += 4;
    obj.numGlyphs = bin.readUshort(data, offset);
    offset += 2;
    if (ver == 65536) {
      obj.maxPoints = bin.readUshort(data, offset);
      offset += 2;
      obj.maxContours = bin.readUshort(data, offset);
      offset += 2;
      obj.maxCompositePoints = bin.readUshort(data, offset);
      offset += 2;
      obj.maxCompositeContours = bin.readUshort(data, offset);
      offset += 2;
      obj.maxZones = bin.readUshort(data, offset);
      offset += 2;
      obj.maxTwilightPoints = bin.readUshort(data, offset);
      offset += 2;
      obj.maxStorage = bin.readUshort(data, offset);
      offset += 2;
      obj.maxFunctionDefs = bin.readUshort(data, offset);
      offset += 2;
      obj.maxInstructionDefs = bin.readUshort(data, offset);
      offset += 2;
      obj.maxStackElements = bin.readUshort(data, offset);
      offset += 2;
      obj.maxSizeOfInstructions = bin.readUshort(data, offset);
      offset += 2;
      obj.maxComponentElements = bin.readUshort(data, offset);
      offset += 2;
      obj.maxComponentDepth = bin.readUshort(data, offset);
      offset += 2;
    }
    return obj;
  };
  Typr.name = {};
  Typr.name.parse = function(data, offset, length) {
    var bin = Typr._bin;
    var obj = {};
    bin.readUshort(data, offset);
    offset += 2;
    var count = bin.readUshort(data, offset);
    offset += 2;
    bin.readUshort(data, offset);
    offset += 2;
    var names = [
      "copyright",
      "fontFamily",
      "fontSubfamily",
      "ID",
      "fullName",
      "version",
      "postScriptName",
      "trademark",
      "manufacturer",
      "designer",
      "description",
      "urlVendor",
      "urlDesigner",
      "licence",
      "licenceURL",
      "---",
      "typoFamilyName",
      "typoSubfamilyName",
      "compatibleFull",
      "sampleText",
      "postScriptCID",
      "wwsFamilyName",
      "wwsSubfamilyName",
      "lightPalette",
      "darkPalette"
    ];
    var offset0 = offset;
    for (var i = 0; i < count; i++) {
      var platformID = bin.readUshort(data, offset);
      offset += 2;
      var encodingID = bin.readUshort(data, offset);
      offset += 2;
      var languageID = bin.readUshort(data, offset);
      offset += 2;
      var nameID = bin.readUshort(data, offset);
      offset += 2;
      var slen = bin.readUshort(data, offset);
      offset += 2;
      var noffset = bin.readUshort(data, offset);
      offset += 2;
      var cname = names[nameID];
      var soff = offset0 + count * 12 + noffset;
      var str;
      if (platformID == 0)
        str = bin.readUnicode(data, soff, slen / 2);
      else if (platformID == 3 && encodingID == 0)
        str = bin.readUnicode(data, soff, slen / 2);
      else if (encodingID == 0)
        str = bin.readASCII(data, soff, slen);
      else if (encodingID == 1)
        str = bin.readUnicode(data, soff, slen / 2);
      else if (encodingID == 3)
        str = bin.readUnicode(data, soff, slen / 2);
      else if (platformID == 1) {
        str = bin.readASCII(data, soff, slen);
        console.warn("reading unknown MAC encoding " + encodingID + " as ASCII");
      } else
        throw "unknown encoding " + encodingID + ", platformID: " + platformID;
      var tid = "p" + platformID + "," + languageID.toString(16);
      if (obj[tid] == null)
        obj[tid] = {};
      obj[tid][cname !== void 0 ? cname : nameID] = str;
      obj[tid]._lang = languageID;
    }
    for (var p in obj)
      if (obj[p].postScriptName != null && obj[p]._lang == 1033)
        return obj[p];
    for (var p in obj)
      if (obj[p].postScriptName != null && obj[p]._lang == 0)
        return obj[p];
    for (var p in obj)
      if (obj[p].postScriptName != null && obj[p]._lang == 3084)
        return obj[p];
    for (var p in obj)
      if (obj[p].postScriptName != null)
        return obj[p];
    var tname;
    for (var p in obj) {
      tname = p;
      break;
    }
    console.warn("returning name table with languageID " + obj[tname]._lang);
    return obj[tname];
  };
  Typr["OS/2"] = {};
  Typr["OS/2"].parse = function(data, offset, length) {
    var bin = Typr._bin;
    var ver = bin.readUshort(data, offset);
    offset += 2;
    var obj = {};
    if (ver == 0)
      Typr["OS/2"].version0(data, offset, obj);
    else if (ver == 1)
      Typr["OS/2"].version1(data, offset, obj);
    else if (ver == 2 || ver == 3 || ver == 4)
      Typr["OS/2"].version2(data, offset, obj);
    else if (ver == 5)
      Typr["OS/2"].version5(data, offset, obj);
    else
      throw "unknown OS/2 table version: " + ver;
    return obj;
  };
  Typr["OS/2"].version0 = function(data, offset, obj) {
    var bin = Typr._bin;
    obj.xAvgCharWidth = bin.readShort(data, offset);
    offset += 2;
    obj.usWeightClass = bin.readUshort(data, offset);
    offset += 2;
    obj.usWidthClass = bin.readUshort(data, offset);
    offset += 2;
    obj.fsType = bin.readUshort(data, offset);
    offset += 2;
    obj.ySubscriptXSize = bin.readShort(data, offset);
    offset += 2;
    obj.ySubscriptYSize = bin.readShort(data, offset);
    offset += 2;
    obj.ySubscriptXOffset = bin.readShort(data, offset);
    offset += 2;
    obj.ySubscriptYOffset = bin.readShort(data, offset);
    offset += 2;
    obj.ySuperscriptXSize = bin.readShort(data, offset);
    offset += 2;
    obj.ySuperscriptYSize = bin.readShort(data, offset);
    offset += 2;
    obj.ySuperscriptXOffset = bin.readShort(data, offset);
    offset += 2;
    obj.ySuperscriptYOffset = bin.readShort(data, offset);
    offset += 2;
    obj.yStrikeoutSize = bin.readShort(data, offset);
    offset += 2;
    obj.yStrikeoutPosition = bin.readShort(data, offset);
    offset += 2;
    obj.sFamilyClass = bin.readShort(data, offset);
    offset += 2;
    obj.panose = bin.readBytes(data, offset, 10);
    offset += 10;
    obj.ulUnicodeRange1 = bin.readUint(data, offset);
    offset += 4;
    obj.ulUnicodeRange2 = bin.readUint(data, offset);
    offset += 4;
    obj.ulUnicodeRange3 = bin.readUint(data, offset);
    offset += 4;
    obj.ulUnicodeRange4 = bin.readUint(data, offset);
    offset += 4;
    obj.achVendID = [bin.readInt8(data, offset), bin.readInt8(data, offset + 1), bin.readInt8(data, offset + 2), bin.readInt8(data, offset + 3)];
    offset += 4;
    obj.fsSelection = bin.readUshort(data, offset);
    offset += 2;
    obj.usFirstCharIndex = bin.readUshort(data, offset);
    offset += 2;
    obj.usLastCharIndex = bin.readUshort(data, offset);
    offset += 2;
    obj.sTypoAscender = bin.readShort(data, offset);
    offset += 2;
    obj.sTypoDescender = bin.readShort(data, offset);
    offset += 2;
    obj.sTypoLineGap = bin.readShort(data, offset);
    offset += 2;
    obj.usWinAscent = bin.readUshort(data, offset);
    offset += 2;
    obj.usWinDescent = bin.readUshort(data, offset);
    offset += 2;
    return offset;
  };
  Typr["OS/2"].version1 = function(data, offset, obj) {
    var bin = Typr._bin;
    offset = Typr["OS/2"].version0(data, offset, obj);
    obj.ulCodePageRange1 = bin.readUint(data, offset);
    offset += 4;
    obj.ulCodePageRange2 = bin.readUint(data, offset);
    offset += 4;
    return offset;
  };
  Typr["OS/2"].version2 = function(data, offset, obj) {
    var bin = Typr._bin;
    offset = Typr["OS/2"].version1(data, offset, obj);
    obj.sxHeight = bin.readShort(data, offset);
    offset += 2;
    obj.sCapHeight = bin.readShort(data, offset);
    offset += 2;
    obj.usDefault = bin.readUshort(data, offset);
    offset += 2;
    obj.usBreak = bin.readUshort(data, offset);
    offset += 2;
    obj.usMaxContext = bin.readUshort(data, offset);
    offset += 2;
    return offset;
  };
  Typr["OS/2"].version5 = function(data, offset, obj) {
    var bin = Typr._bin;
    offset = Typr["OS/2"].version2(data, offset, obj);
    obj.usLowerOpticalPointSize = bin.readUshort(data, offset);
    offset += 2;
    obj.usUpperOpticalPointSize = bin.readUshort(data, offset);
    offset += 2;
    return offset;
  };
  Typr.post = {};
  Typr.post.parse = function(data, offset, length) {
    var bin = Typr._bin;
    var obj = {};
    obj.version = bin.readFixed(data, offset);
    offset += 4;
    obj.italicAngle = bin.readFixed(data, offset);
    offset += 4;
    obj.underlinePosition = bin.readShort(data, offset);
    offset += 2;
    obj.underlineThickness = bin.readShort(data, offset);
    offset += 2;
    return obj;
  };
  Typr.SVG = {};
  Typr.SVG.parse = function(data, offset, length) {
    var bin = Typr._bin;
    var obj = { entries: [] };
    var offset0 = offset;
    bin.readUshort(data, offset);
    offset += 2;
    var svgDocIndexOffset = bin.readUint(data, offset);
    offset += 4;
    bin.readUint(data, offset);
    offset += 4;
    offset = svgDocIndexOffset + offset0;
    var numEntries = bin.readUshort(data, offset);
    offset += 2;
    for (var i = 0; i < numEntries; i++) {
      var startGlyphID = bin.readUshort(data, offset);
      offset += 2;
      var endGlyphID = bin.readUshort(data, offset);
      offset += 2;
      var svgDocOffset = bin.readUint(data, offset);
      offset += 4;
      var svgDocLength = bin.readUint(data, offset);
      offset += 4;
      var sbuf = new Uint8Array(data.buffer, offset0 + svgDocOffset + svgDocIndexOffset, svgDocLength);
      var svg = bin.readUTF8(sbuf, 0, sbuf.length);
      for (var f = startGlyphID; f <= endGlyphID; f++) {
        obj.entries[f] = svg;
      }
    }
    return obj;
  };
  Typr.SVG.toPath = function(str) {
    var pth = { cmds: [], crds: [] };
    if (str == null)
      return pth;
    var prsr = new DOMParser();
    var doc = prsr["parseFromString"](str, "image/svg+xml");
    var svg = doc.firstChild;
    while (svg.tagName != "svg")
      svg = svg.nextSibling;
    var vb = svg.getAttribute("viewBox");
    if (vb)
      vb = vb.trim().split(" ").map(parseFloat);
    else
      vb = [0, 0, 1e3, 1e3];
    Typr.SVG._toPath(svg.children, pth);
    for (var i = 0; i < pth.crds.length; i += 2) {
      var x = pth.crds[i], y = pth.crds[i + 1];
      x -= vb[0];
      y -= vb[1];
      y = -y;
      pth.crds[i] = x;
      pth.crds[i + 1] = y;
    }
    return pth;
  };
  Typr.SVG._toPath = function(nds, pth, fill) {
    for (var ni = 0; ni < nds.length; ni++) {
      var nd = nds[ni], tn = nd.tagName;
      var cfl = nd.getAttribute("fill");
      if (cfl == null)
        cfl = fill;
      if (tn == "g")
        Typr.SVG._toPath(nd.children, pth, cfl);
      else if (tn == "path") {
        pth.cmds.push(cfl ? cfl : "#000000");
        var d = nd.getAttribute("d");
        var toks = Typr.SVG._tokens(d);
        Typr.SVG._toksToPath(toks, pth);
        pth.cmds.push("X");
      } else if (tn == "defs")
        ;
      else
        console.warn(tn, nd);
    }
  };
  Typr.SVG._tokens = function(d) {
    var ts = [], off = 0, rn = false, cn = "";
    while (off < d.length) {
      var cc = d.charCodeAt(off), ch = d.charAt(off);
      off++;
      var isNum = 48 <= cc && cc <= 57 || ch == "." || ch == "-";
      if (rn) {
        if (ch == "-") {
          ts.push(parseFloat(cn));
          cn = ch;
        } else if (isNum)
          cn += ch;
        else {
          ts.push(parseFloat(cn));
          if (ch != "," && ch != " ")
            ts.push(ch);
          rn = false;
        }
      } else {
        if (isNum) {
          cn = ch;
          rn = true;
        } else if (ch != "," && ch != " ")
          ts.push(ch);
      }
    }
    if (rn)
      ts.push(parseFloat(cn));
    return ts;
  };
  Typr.SVG._toksToPath = function(ts, pth) {
    var i = 0, x = 0, y = 0, ox = 0, oy = 0;
    var pc = { "M": 2, "L": 2, "H": 1, "V": 1, "S": 4, "C": 6 };
    var cmds = pth.cmds, crds = pth.crds;
    while (i < ts.length) {
      var cmd = ts[i];
      i++;
      if (cmd == "z") {
        cmds.push("Z");
        x = ox;
        y = oy;
      } else {
        var cmu = cmd.toUpperCase();
        var ps = pc[cmu], reps = Typr.SVG._reps(ts, i, ps);
        for (var j = 0; j < reps; j++) {
          var xi = 0, yi = 0;
          if (cmd != cmu) {
            xi = x;
            yi = y;
          }
          if (cmu == "M") {
            x = xi + ts[i++];
            y = yi + ts[i++];
            cmds.push("M");
            crds.push(x, y);
            ox = x;
            oy = y;
          } else if (cmu == "L") {
            x = xi + ts[i++];
            y = yi + ts[i++];
            cmds.push("L");
            crds.push(x, y);
          } else if (cmu == "H") {
            x = xi + ts[i++];
            cmds.push("L");
            crds.push(x, y);
          } else if (cmu == "V") {
            y = yi + ts[i++];
            cmds.push("L");
            crds.push(x, y);
          } else if (cmu == "C") {
            var x1 = xi + ts[i++], y1 = yi + ts[i++], x2 = xi + ts[i++], y2 = yi + ts[i++], x3 = xi + ts[i++], y3 = yi + ts[i++];
            cmds.push("C");
            crds.push(x1, y1, x2, y2, x3, y3);
            x = x3;
            y = y3;
          } else if (cmu == "S") {
            var co = Math.max(crds.length - 4, 0);
            var x1 = x + x - crds[co], y1 = y + y - crds[co + 1];
            var x2 = xi + ts[i++], y2 = yi + ts[i++], x3 = xi + ts[i++], y3 = yi + ts[i++];
            cmds.push("C");
            crds.push(x1, y1, x2, y2, x3, y3);
            x = x3;
            y = y3;
          } else
            console.warn("Unknown SVG command " + cmd);
        }
      }
    }
  };
  Typr.SVG._reps = function(ts, off, ps) {
    var i = off;
    while (i < ts.length) {
      if (typeof ts[i] == "string")
        break;
      i += ps;
    }
    return (i - off) / ps;
  };
  if (Typr == null)
    Typr = {};
  if (Typr.U == null)
    Typr.U = {};
  Typr.U.codeToGlyph = function(font, code) {
    var cmap = font.cmap;
    for (var _i = 0, _a = [cmap.p0e4, cmap.p3e1, cmap.p3e10, cmap.p0e3, cmap.p1e0]; _i < _a.length; _i++) {
      var tind = _a[_i];
      if (tind == null)
        continue;
      var tab = cmap.tables[tind];
      if (tab.format == 0) {
        if (code >= tab.map.length)
          continue;
        return tab.map[code];
      } else if (tab.format == 4) {
        var sind = -1;
        for (var i = 0; i < tab.endCount.length; i++) {
          if (code <= tab.endCount[i]) {
            sind = i;
            break;
          }
        }
        if (sind == -1)
          continue;
        if (tab.startCount[sind] > code)
          continue;
        var gli = 0;
        if (tab.idRangeOffset[sind] != 0) {
          gli = tab.glyphIdArray[code - tab.startCount[sind] + (tab.idRangeOffset[sind] >> 1) - (tab.idRangeOffset.length - sind)];
        } else {
          gli = code + tab.idDelta[sind];
        }
        return gli & 65535;
      } else if (tab.format == 12) {
        if (code > tab.groups[tab.groups.length - 1][1])
          continue;
        for (var i = 0; i < tab.groups.length; i++) {
          var grp = tab.groups[i];
          if (grp[0] <= code && code <= grp[1])
            return grp[2] + (code - grp[0]);
        }
        continue;
      } else {
        throw "unknown cmap table format " + tab.format;
      }
    }
    return 0;
  };
  Typr.U.glyphToPath = function(font, gid) {
    var path = { cmds: [], crds: [] };
    if (font.SVG && font.SVG.entries[gid]) {
      var p = font.SVG.entries[gid];
      if (p == null)
        return path;
      if (typeof p == "string") {
        p = Typr.SVG.toPath(p);
        font.SVG.entries[gid] = p;
      }
      return p;
    } else if (font.CFF) {
      var state = { x: 0, y: 0, stack: [], nStems: 0, haveWidth: false, width: font.CFF.Private ? font.CFF.Private.defaultWidthX : 0, open: false };
      var cff = font.CFF, pdct = font.CFF.Private;
      if (cff.ROS) {
        var gi = 0;
        while (cff.FDSelect[gi + 2] <= gid)
          gi += 2;
        pdct = cff.FDArray[cff.FDSelect[gi + 1]].Private;
      }
      Typr.U._drawCFF(font.CFF.CharStrings[gid], state, cff, pdct, path);
    } else if (font.glyf) {
      Typr.U._drawGlyf(gid, font, path);
    }
    return path;
  };
  Typr.U._drawGlyf = function(gid, font, path) {
    var gl = font.glyf[gid];
    if (gl == null)
      gl = font.glyf[gid] = Typr.glyf._parseGlyf(font, gid);
    if (gl != null) {
      if (gl.noc > -1) {
        Typr.U._simpleGlyph(gl, path);
      } else {
        Typr.U._compoGlyph(gl, font, path);
      }
    }
  };
  Typr.U._simpleGlyph = function(gl, p) {
    for (var c = 0; c < gl.noc; c++) {
      var i0 = c == 0 ? 0 : gl.endPts[c - 1] + 1;
      var il = gl.endPts[c];
      for (var i = i0; i <= il; i++) {
        var pr = i == i0 ? il : i - 1;
        var nx = i == il ? i0 : i + 1;
        var onCurve = gl.flags[i] & 1;
        var prOnCurve = gl.flags[pr] & 1;
        var nxOnCurve = gl.flags[nx] & 1;
        var x = gl.xs[i], y = gl.ys[i];
        if (i == i0) {
          if (onCurve) {
            if (prOnCurve) {
              Typr.U.P.moveTo(p, gl.xs[pr], gl.ys[pr]);
            } else {
              Typr.U.P.moveTo(p, x, y);
              continue;
            }
          } else {
            if (prOnCurve) {
              Typr.U.P.moveTo(p, gl.xs[pr], gl.ys[pr]);
            } else {
              Typr.U.P.moveTo(p, (gl.xs[pr] + x) / 2, (gl.ys[pr] + y) / 2);
            }
          }
        }
        if (onCurve) {
          if (prOnCurve)
            Typr.U.P.lineTo(p, x, y);
        } else {
          if (nxOnCurve) {
            Typr.U.P.qcurveTo(p, x, y, gl.xs[nx], gl.ys[nx]);
          } else {
            Typr.U.P.qcurveTo(p, x, y, (x + gl.xs[nx]) / 2, (y + gl.ys[nx]) / 2);
          }
        }
      }
      Typr.U.P.closePath(p);
    }
  };
  Typr.U._compoGlyph = function(gl, font, p) {
    for (var j = 0; j < gl.parts.length; j++) {
      var path = { cmds: [], crds: [] };
      var prt = gl.parts[j];
      Typr.U._drawGlyf(prt.glyphIndex, font, path);
      var m = prt.m;
      for (var i = 0; i < path.crds.length; i += 2) {
        var x = path.crds[i], y = path.crds[i + 1];
        p.crds.push(x * m.a + y * m.b + m.tx);
        p.crds.push(x * m.c + y * m.d + m.ty);
      }
      for (var i = 0; i < path.cmds.length; i++) {
        p.cmds.push(path.cmds[i]);
      }
    }
  };
  Typr.U._getGlyphClass = function(g, cd) {
    var intr = Typr._lctf.getInterval(cd, g);
    return intr == -1 ? 0 : cd[intr + 2];
  };
  Typr.U.getPairAdjustment = function(font, g1, g2) {
    var hasGPOSkern = false;
    if (font.GPOS) {
      var gpos = font["GPOS"];
      var llist = gpos.lookupList, flist = gpos.featureList;
      var tused = [];
      for (var i = 0; i < flist.length; i++) {
        var fl = flist[i];
        if (fl.tag != "kern")
          continue;
        hasGPOSkern = true;
        for (var ti = 0; ti < fl.tab.length; ti++) {
          if (tused[fl.tab[ti]])
            continue;
          tused[fl.tab[ti]] = true;
          var tab = llist[fl.tab[ti]];
          for (var j = 0; j < tab.tabs.length; j++) {
            if (tab.tabs[j] == null)
              continue;
            var ltab = tab.tabs[j], ind;
            if (ltab.coverage) {
              ind = Typr._lctf.coverageIndex(ltab.coverage, g1);
              if (ind == -1)
                continue;
            }
            if (tab.ltype == 1)
              ;
            else if (tab.ltype == 2) {
              var adj = null;
              if (ltab.fmt == 1) {
                var right = ltab.pairsets[ind];
                for (var i = 0; i < right.length; i++) {
                  if (right[i].gid2 == g2)
                    adj = right[i];
                }
              } else if (ltab.fmt == 2) {
                var c1 = Typr.U._getGlyphClass(g1, ltab.classDef1);
                var c2 = Typr.U._getGlyphClass(g2, ltab.classDef2);
                adj = ltab.matrix[c1][c2];
              }
              if (adj) {
                var offset = 0;
                if (adj.val1 && adj.val1[2])
                  offset += adj.val1[2];
                if (adj.val2 && adj.val2[0])
                  offset += adj.val2[0];
                return offset;
              }
            }
          }
        }
      }
    }
    if (font.kern && !hasGPOSkern) {
      var ind1 = font.kern.glyph1.indexOf(g1);
      if (ind1 != -1) {
        var ind2 = font.kern.rval[ind1].glyph2.indexOf(g2);
        if (ind2 != -1)
          return font.kern.rval[ind1].vals[ind2];
      }
    }
    return 0;
  };
  Typr.U.stringToGlyphs = function(font, str) {
    var gls = [];
    for (var i = 0; i < str.length; i++) {
      var cc = str.codePointAt(i);
      if (cc > 65535)
        i++;
      gls.push(Typr.U.codeToGlyph(font, cc));
    }
    for (var i = 0; i < str.length; i++) {
      var cc = str.codePointAt(i);
      if (cc == 2367) {
        var t = gls[i - 1];
        gls[i - 1] = gls[i];
        gls[i] = t;
      }
      if (cc > 65535)
        i++;
    }
    var gsub = font["GSUB"];
    if (gsub == null)
      return gls;
    var llist = gsub.lookupList, flist = gsub.featureList;
    var cligs = [
      "rlig",
      "liga",
      "mset",
      "isol",
      "init",
      "fina",
      "medi",
      "half",
      "pres",
      "blws"

    ];
    var tused = [];
    for (var fi = 0; fi < flist.length; fi++) {
      var fl = flist[fi];
      if (cligs.indexOf(fl.tag) == -1)
        continue;
      for (var ti = 0; ti < fl.tab.length; ti++) {
        if (tused[fl.tab[ti]])
          continue;
        tused[fl.tab[ti]] = true;
        var tab = llist[fl.tab[ti]];
        for (var ci = 0; ci < gls.length; ci++) {
          var feat = Typr.U._getWPfeature(str, ci);
          if ("isol,init,fina,medi".indexOf(fl.tag) != -1 && fl.tag != feat)
            continue;
          Typr.U._applySubs(gls, ci, tab, llist);
        }
      }
    }
    return gls;
  };
  Typr.U._getWPfeature = function(str, ci) {
    var wsep = '\n	" ,.:;!?()  ،';
    var R = "آأؤإاةدذرزوٱٲٳٵٶٷڈډڊڋڌڍڎڏڐڑڒړڔڕږڗژڙۀۃۄۅۆۇۈۉۊۋۍۏےۓەۮۯܐܕܖܗܘܙܞܨܪܬܯݍݙݚݛݫݬݱݳݴݸݹࡀࡆࡇࡉࡔࡧࡩࡪࢪࢫࢬࢮࢱࢲࢹૅેૉ૊૎૏ૐ૑૒૝ૡ૤૯஁ஃ஄அஉ஌எஏ஑னப஫஬";
    var L = "ꡲ્૗";
    var slft = ci == 0 || wsep.indexOf(str[ci - 1]) != -1;
    var srgt = ci == str.length - 1 || wsep.indexOf(str[ci + 1]) != -1;
    if (!slft && R.indexOf(str[ci - 1]) != -1)
      slft = true;
    if (!srgt && R.indexOf(str[ci]) != -1)
      srgt = true;
    if (!srgt && L.indexOf(str[ci + 1]) != -1)
      srgt = true;
    if (!slft && L.indexOf(str[ci]) != -1)
      slft = true;
    var feat = null;
    if (slft) {
      feat = srgt ? "isol" : "init";
    } else {
      feat = srgt ? "fina" : "medi";
    }
    return feat;
  };
  Typr.U._applySubs = function(gls, ci, tab, llist) {
    var rlim = gls.length - ci - 1;
    for (var j = 0; j < tab.tabs.length; j++) {
      if (tab.tabs[j] == null)
        continue;
      var ltab = tab.tabs[j], ind;
      if (ltab.coverage) {
        ind = Typr._lctf.coverageIndex(ltab.coverage, gls[ci]);
        if (ind == -1)
          continue;
      }
      if (tab.ltype == 1) {
        gls[ci];
        if (ltab.fmt == 1)
          gls[ci] = gls[ci] + ltab.delta;
        else
          gls[ci] = ltab.newg[ind];
      } else if (tab.ltype == 4) {
        var vals = ltab.vals[ind];
        for (var k = 0; k < vals.length; k++) {
          var lig = vals[k], rl = lig.chain.length;
          if (rl > rlim)
            continue;
          var good = true, em1 = 0;
          for (var l = 0; l < rl; l++) {
            while (gls[ci + em1 + (1 + l)] == -1)
              em1++;
            if (lig.chain[l] != gls[ci + em1 + (1 + l)])
              good = false;
          }
          if (!good)
            continue;
          gls[ci] = lig.nglyph;
          for (var l = 0; l < rl + em1; l++)
            gls[ci + l + 1] = -1;
          break;
        }
      } else if (tab.ltype == 5 && ltab.fmt == 2) {
        var cind = Typr._lctf.getInterval(ltab.cDef, gls[ci]);
        var cls = ltab.cDef[cind + 2], scs = ltab.scset[cls];
        for (var i = 0; i < scs.length; i++) {
          var sc = scs[i], inp = sc.input;
          if (inp.length > rlim)
            continue;
          var good = true;
          for (var l = 0; l < inp.length; l++) {
            var cind2 = Typr._lctf.getInterval(ltab.cDef, gls[ci + 1 + l]);
            if (cind == -1 && ltab.cDef[cind2 + 2] != inp[l]) {
              good = false;
              break;
            }
          }
          if (!good)
            continue;
          var lrs = sc.substLookupRecords;
          for (var k = 0; k < lrs.length; k += 2) {
            lrs[k];
            lrs[k + 1];
          }
        }
      } else if (tab.ltype == 6 && ltab.fmt == 3) {
        if (!Typr.U._glsCovered(gls, ltab.backCvg, ci - ltab.backCvg.length))
          continue;
        if (!Typr.U._glsCovered(gls, ltab.inptCvg, ci))
          continue;
        if (!Typr.U._glsCovered(gls, ltab.ahedCvg, ci + ltab.inptCvg.length))
          continue;
        var lr = ltab.lookupRec;
        for (var i = 0; i < lr.length; i += 2) {
          var cind = lr[i], tab2 = llist[lr[i + 1]];
          Typr.U._applySubs(gls, ci + cind, tab2, llist);
        }
      }
    }
  };
  Typr.U._glsCovered = function(gls, cvgs, ci) {
    for (var i = 0; i < cvgs.length; i++) {
      var ind = Typr._lctf.coverageIndex(cvgs[i], gls[ci + i]);
      if (ind == -1)
        return false;
    }
    return true;
  };
  Typr.U.glyphsToPath = function(font, gls, clr) {
    var tpath = { cmds: [], crds: [] };
    var x = 0;
    for (var i = 0; i < gls.length; i++) {
      var gid = gls[i];
      if (gid == -1)
        continue;
      var gid2 = i < gls.length - 1 && gls[i + 1] != -1 ? gls[i + 1] : 0;
      var path = Typr.U.glyphToPath(font, gid);
      for (var j = 0; j < path.crds.length; j += 2) {
        tpath.crds.push(path.crds[j] + x);
        tpath.crds.push(path.crds[j + 1]);
      }
      if (clr)
        tpath.cmds.push(clr);
      for (var j = 0; j < path.cmds.length; j++)
        tpath.cmds.push(path.cmds[j]);
      if (clr)
        tpath.cmds.push("X");
      x += font.hmtx.aWidth[gid];
      if (i < gls.length - 1)
        x += Typr.U.getPairAdjustment(font, gid, gid2);
    }
    return tpath;
  };
  Typr.U.pathToSVG = function(path, prec) {
    if (prec == null)
      prec = 5;
    var out = [], co = 0, lmap = { "M": 2, "L": 2, "Q": 4, "C": 6 };
    for (var i = 0; i < path.cmds.length; i++) {
      var cmd = path.cmds[i], cn = co + (lmap[cmd] ? lmap[cmd] : 0);
      out.push(cmd);
      while (co < cn) {
        var c = path.crds[co++];
        out.push(parseFloat(c.toFixed(prec)) + (co == cn ? "" : " "));
      }
    }
    return out.join("");
  };
  Typr.U.pathToContext = function(path, ctx) {
    var c = 0, crds = path.crds;
    for (var j = 0; j < path.cmds.length; j++) {
      var cmd = path.cmds[j];
      if (cmd == "M") {
        ctx.moveTo(crds[c], crds[c + 1]);
        c += 2;
      } else if (cmd == "L") {
        ctx.lineTo(crds[c], crds[c + 1]);
        c += 2;
      } else if (cmd == "C") {
        ctx.bezierCurveTo(crds[c], crds[c + 1], crds[c + 2], crds[c + 3], crds[c + 4], crds[c + 5]);
        c += 6;
      } else if (cmd == "Q") {
        ctx.quadraticCurveTo(crds[c], crds[c + 1], crds[c + 2], crds[c + 3]);
        c += 4;
      } else if (cmd.charAt(0) == "#") {
        ctx.beginPath();
        ctx.fillStyle = cmd;
      } else if (cmd == "Z") {
        ctx.closePath();
      } else if (cmd == "X") {
        ctx.fill();
      }
    }
  };
  Typr.U.P = {};
  Typr.U.P.moveTo = function(p, x, y) {
    p.cmds.push("M");
    p.crds.push(x, y);
  };
  Typr.U.P.lineTo = function(p, x, y) {
    p.cmds.push("L");
    p.crds.push(x, y);
  };
  Typr.U.P.curveTo = function(p, a, b, c, d, e, f) {
    p.cmds.push("C");
    p.crds.push(a, b, c, d, e, f);
  };
  Typr.U.P.qcurveTo = function(p, a, b, c, d) {
    p.cmds.push("Q");
    p.crds.push(a, b, c, d);
  };
  Typr.U.P.closePath = function(p) {
    p.cmds.push("Z");
  };
  Typr.U._drawCFF = function(cmds, state, font, pdct, p) {
    var stack = state.stack;
    var nStems = state.nStems, haveWidth = state.haveWidth, width = state.width, open = state.open;
    var i = 0;
    var x = state.x, y = state.y, c1x = 0, c1y = 0, c2x = 0, c2y = 0, c3x = 0, c3y = 0, c4x = 0, c4y = 0, jpx = 0, jpy = 0;
    var o = { val: 0, size: 0 };
    while (i < cmds.length) {
      Typr.CFF.getCharString(cmds, i, o);
      var v = o.val;
      i += o.size;
      if (v == "o1" || v == "o18") {
        var hasWidthArg;
        hasWidthArg = stack.length % 2 !== 0;
        if (hasWidthArg && !haveWidth) {
          width = stack.shift() + pdct.nominalWidthX;
        }
        nStems += stack.length >> 1;
        stack.length = 0;
        haveWidth = true;
      } else if (v == "o3" || v == "o23") {
        var hasWidthArg;
        hasWidthArg = stack.length % 2 !== 0;
        if (hasWidthArg && !haveWidth) {
          width = stack.shift() + pdct.nominalWidthX;
        }
        nStems += stack.length >> 1;
        stack.length = 0;
        haveWidth = true;
      } else if (v == "o4") {
        if (stack.length > 1 && !haveWidth) {
          width = stack.shift() + pdct.nominalWidthX;
          haveWidth = true;
        }
        if (open)
          Typr.U.P.closePath(p);
        y += stack.pop();
        Typr.U.P.moveTo(p, x, y);
        open = true;
      } else if (v == "o5") {
        while (stack.length > 0) {
          x += stack.shift();
          y += stack.shift();
          Typr.U.P.lineTo(p, x, y);
        }
      } else if (v == "o6" || v == "o7") {
        var count = stack.length;
        var isX = v == "o6";
        for (var j = 0; j < count; j++) {
          var sval = stack.shift();
          if (isX) {
            x += sval;
          } else {
            y += sval;
          }
          isX = !isX;
          Typr.U.P.lineTo(p, x, y);
        }
      } else if (v == "o8" || v == "o24") {
        var count = stack.length;
        var index = 0;
        while (index + 6 <= count) {
          c1x = x + stack.shift();
          c1y = y + stack.shift();
          c2x = c1x + stack.shift();
          c2y = c1y + stack.shift();
          x = c2x + stack.shift();
          y = c2y + stack.shift();
          Typr.U.P.curveTo(p, c1x, c1y, c2x, c2y, x, y);
          index += 6;
        }
        if (v == "o24") {
          x += stack.shift();
          y += stack.shift();
          Typr.U.P.lineTo(p, x, y);
        }
      } else if (v == "o11") {
        break;
      } else if (v == "o1234" || v == "o1235" || v == "o1236" || v == "o1237") {
        if (v == "o1234") {
          c1x = x + stack.shift();
          c1y = y;
          c2x = c1x + stack.shift();
          c2y = c1y + stack.shift();
          jpx = c2x + stack.shift();
          jpy = c2y;
          c3x = jpx + stack.shift();
          c3y = c2y;
          c4x = c3x + stack.shift();
          c4y = y;
          x = c4x + stack.shift();
          Typr.U.P.curveTo(p, c1x, c1y, c2x, c2y, jpx, jpy);
          Typr.U.P.curveTo(p, c3x, c3y, c4x, c4y, x, y);
        }
        if (v == "o1235") {
          c1x = x + stack.shift();
          c1y = y + stack.shift();
          c2x = c1x + stack.shift();
          c2y = c1y + stack.shift();
          jpx = c2x + stack.shift();
          jpy = c2y + stack.shift();
          c3x = jpx + stack.shift();
          c3y = jpy + stack.shift();
          c4x = c3x + stack.shift();
          c4y = c3y + stack.shift();
          x = c4x + stack.shift();
          y = c4y + stack.shift();
          stack.shift();
          Typr.U.P.curveTo(p, c1x, c1y, c2x, c2y, jpx, jpy);
          Typr.U.P.curveTo(p, c3x, c3y, c4x, c4y, x, y);
        }
        if (v == "o1236") {
          c1x = x + stack.shift();
          c1y = y + stack.shift();
          c2x = c1x + stack.shift();
          c2y = c1y + stack.shift();
          jpx = c2x + stack.shift();
          jpy = c2y;
          c3x = jpx + stack.shift();
          c3y = c2y;
          c4x = c3x + stack.shift();
          c4y = c3y + stack.shift();
          x = c4x + stack.shift();
          Typr.U.P.curveTo(p, c1x, c1y, c2x, c2y, jpx, jpy);
          Typr.U.P.curveTo(p, c3x, c3y, c4x, c4y, x, y);
        }
        if (v == "o1237") {
          c1x = x + stack.shift();
          c1y = y + stack.shift();
          c2x = c1x + stack.shift();
          c2y = c1y + stack.shift();
          jpx = c2x + stack.shift();
          jpy = c2y + stack.shift();
          c3x = jpx + stack.shift();
          c3y = jpy + stack.shift();
          c4x = c3x + stack.shift();
          c4y = c3y + stack.shift();
          if (Math.abs(c4x - x) > Math.abs(c4y - y)) {
            x = c4x + stack.shift();
          } else {
            y = c4y + stack.shift();
          }
          Typr.U.P.curveTo(p, c1x, c1y, c2x, c2y, jpx, jpy);
          Typr.U.P.curveTo(p, c3x, c3y, c4x, c4y, x, y);
        }
      } else if (v == "o14") {
        if (stack.length > 0 && !haveWidth) {
          width = stack.shift() + font.nominalWidthX;
          haveWidth = true;
        }
        if (stack.length == 4) {
          var adx = stack.shift();
          var ady = stack.shift();
          var bchar = stack.shift();
          var achar = stack.shift();
          var bind2 = Typr.CFF.glyphBySE(font, bchar);
          var aind = Typr.CFF.glyphBySE(font, achar);
          Typr.U._drawCFF(font.CharStrings[bind2], state, font, pdct, p);
          state.x = adx;
          state.y = ady;
          Typr.U._drawCFF(font.CharStrings[aind], state, font, pdct, p);
        }
        if (open) {
          Typr.U.P.closePath(p);
          open = false;
        }
      } else if (v == "o19" || v == "o20") {
        var hasWidthArg;
        hasWidthArg = stack.length % 2 !== 0;
        if (hasWidthArg && !haveWidth) {
          width = stack.shift() + pdct.nominalWidthX;
        }
        nStems += stack.length >> 1;
        stack.length = 0;
        haveWidth = true;
        i += nStems + 7 >> 3;
      } else if (v == "o21") {
        if (stack.length > 2 && !haveWidth) {
          width = stack.shift() + pdct.nominalWidthX;
          haveWidth = true;
        }
        y += stack.pop();
        x += stack.pop();
        if (open)
          Typr.U.P.closePath(p);
        Typr.U.P.moveTo(p, x, y);
        open = true;
      } else if (v == "o22") {
        if (stack.length > 1 && !haveWidth) {
          width = stack.shift() + pdct.nominalWidthX;
          haveWidth = true;
        }
        x += stack.pop();
        if (open)
          Typr.U.P.closePath(p);
        Typr.U.P.moveTo(p, x, y);
        open = true;
      } else if (v == "o25") {
        while (stack.length > 6) {
          x += stack.shift();
          y += stack.shift();
          Typr.U.P.lineTo(p, x, y);
        }
        c1x = x + stack.shift();
        c1y = y + stack.shift();
        c2x = c1x + stack.shift();
        c2y = c1y + stack.shift();
        x = c2x + stack.shift();
        y = c2y + stack.shift();
        Typr.U.P.curveTo(p, c1x, c1y, c2x, c2y, x, y);
      } else if (v == "o26") {
        if (stack.length % 2) {
          x += stack.shift();
        }
        while (stack.length > 0) {
          c1x = x;
          c1y = y + stack.shift();
          c2x = c1x + stack.shift();
          c2y = c1y + stack.shift();
          x = c2x;
          y = c2y + stack.shift();
          Typr.U.P.curveTo(p, c1x, c1y, c2x, c2y, x, y);
        }
      } else if (v == "o27") {
        if (stack.length % 2) {
          y += stack.shift();
        }
        while (stack.length > 0) {
          c1x = x + stack.shift();
          c1y = y;
          c2x = c1x + stack.shift();
          c2y = c1y + stack.shift();
          x = c2x + stack.shift();
          y = c2y;
          Typr.U.P.curveTo(p, c1x, c1y, c2x, c2y, x, y);
        }
      } else if (v == "o10" || v == "o29") {
        var obj = v == "o10" ? pdct : font;
        if (stack.length == 0) {
          console.warn("error: empty stack");
        } else {
          var ind = stack.pop();
          var subr = obj.Subrs[ind + obj.Bias];
          state.x = x;
          state.y = y;
          state.nStems = nStems;
          state.haveWidth = haveWidth;
          state.width = width;
          state.open = open;
          Typr.U._drawCFF(subr, state, font, pdct, p);
          x = state.x;
          y = state.y;
          nStems = state.nStems;
          haveWidth = state.haveWidth;
          width = state.width;
          open = state.open;
        }
      } else if (v == "o30" || v == "o31") {
        var count, count1 = stack.length;
        var index = 0;
        var alternate = v == "o31";
        count = count1 & ~2;
        index += count1 - count;
        while (index < count) {
          if (alternate) {
            c1x = x + stack.shift();
            c1y = y;
            c2x = c1x + stack.shift();
            c2y = c1y + stack.shift();
            y = c2y + stack.shift();
            if (count - index == 5) {
              x = c2x + stack.shift();
              index++;
            } else {
              x = c2x;
            }
            alternate = false;
          } else {
            c1x = x;
            c1y = y + stack.shift();
            c2x = c1x + stack.shift();
            c2y = c1y + stack.shift();
            x = c2x + stack.shift();
            if (count - index == 5) {
              y = c2y + stack.shift();
              index++;
            } else {
              y = c2y;
            }
            alternate = true;
          }
          Typr.U.P.curveTo(p, c1x, c1y, c2x, c2y, x, y);
          index += 4;
        }
      } else if ((v + "").charAt(0) == "o") {
        console.warn("Unknown operation: " + v, cmds);
        throw v;
      } else
        stack.push(v);
    }
    state.x = x;
    state.y = y;
    state.nStems = nStems;
    state.haveWidth = haveWidth;
    state.width = width;
    state.open = open;
  };
  Typr$1.Typr = Typr;
  var Typr_js_1 = Typr$1;
  var friendlyTags = { "aalt": "Access All Alternates", "abvf": "Above-base Forms", "abvm": "Above - base Mark Positioning", "abvs": "Above - base Substitutions", "afrc": "Alternative Fractions", "akhn": "Akhands", "blwf": "Below - base Forms", "blwm": "Below - base Mark Positioning", "blws": "Below - base Substitutions", "calt": "Contextual Alternates", "case": "Case - Sensitive Forms", "ccmp": "Glyph Composition / Decomposition", "cfar": "Conjunct Form After Ro", "cjct": "Conjunct Forms", "clig": "Contextual Ligatures", "cpct": "Centered CJK Punctuation", "cpsp": "Capital Spacing", "cswh": "Contextual Swash", "curs": "Cursive Positioning", "c2pc": "Petite Capitals From Capitals", "c2sc": "Small Capitals From Capitals", "dist": "Distances", "dlig": "Discretionary Ligatures", "dnom": "Denominators", "dtls": "Dotless Forms", "expt": "Expert Forms", "falt": "Final Glyph on Line Alternates", "fin2": "Terminal Forms #2", "fin3": "Terminal Forms #3", "fina": "Terminal Forms", "flac": "Flattened accent forms", "frac": "Fractions", "fwid": "Full Widths", "half": "Half Forms", "haln": "Halant Forms", "halt": "Alternate Half Widths", "hist": "Historical Forms", "hkna": "Horizontal Kana Alternates", "hlig": "Historical Ligatures", "hngl": "Hangul", "hojo": "Hojo Kanji Forms(JIS X 0212 - 1990 Kanji Forms)", "hwid": "Half Widths", "init": "Initial Forms", "isol": "Isolated Forms", "ital": "Italics", "jalt": "Justification Alternates", "jp78": "JIS78 Forms", "jp83": "JIS83 Forms", "jp90": "JIS90 Forms", "jp04": "JIS2004 Forms", "kern": "Kerning", "lfbd": "Left Bounds", "liga": "Standard Ligatures", "ljmo": "Leading Jamo Forms", "lnum": "Lining Figures", "locl": "Localized Forms", "ltra": "Left - to - right alternates", "ltrm": "Left - to - right mirrored forms", "mark": "Mark Positioning", "med2": "Medial Forms #2", "medi": "Medial Forms", "mgrk": "Mathematical Greek", "mkmk": "Mark to Mark Positioning", "mset": "Mark Positioning via Substitution", "nalt": "Alternate Annotation Forms", "nlck": "NLC Kanji Forms", "nukt": "Nukta Forms", "numr": "Numerators", "onum": "Oldstyle Figures", "opbd": "Optical Bounds", "ordn": "Ordinals", "ornm": "Ornaments", "palt": "Proportional Alternate Widths", "pcap": "Petite Capitals", "pkna": "Proportional Kana", "pnum": "Proportional Figures", "pref": "Pre - Base Forms", "pres": "Pre - base Substitutions", "pstf": "Post - base Forms", "psts": "Post - base Substitutions", "pwid": "Proportional Widths", "qwid": "Quarter Widths", "rand": "Randomize", "rclt": "Required Contextual Alternates", "rkrf": "Rakar Forms", "rlig": "Required Ligatures", "rphf": "Reph Forms", "rtbd": "Right Bounds", "rtla": "Right - to - left alternates", "rtlm": "Right - to - left mirrored forms", "ruby": "Ruby Notation Forms", "rvrn": "Required Variation Alternates", "salt": "Stylistic Alternates", "sinf": "Scientific Inferiors", "size": "Optical size", "smcp": "Small Capitals", "smpl": "Simplified Forms", "ssty": "Math script style alternates", "stch": "Stretching Glyph Decomposition", "subs": "Subscript", "sups": "Superscript", "swsh": "Swash", "titl": "Titling", "tjmo": "Trailing Jamo Forms", "tnam": "Traditional Name Forms", "tnum": "Tabular Figures", "trad": "Traditional Forms", "twid": "Third Widths", "unic": "Unicase", "valt": "Alternate Vertical Metrics", "vatu": "Vattu Variants", "vert": "Vertical Writing", "vhal": "Alternate Vertical Half Metrics", "vjmo": "Vowel Jamo Forms", "vkna": "Vertical Kana Alternates", "vkrn": "Vertical Kerning", "vpal": "Proportional Alternate Vertical Metrics", "vrt2": "Vertical Alternates and Rotation", "vrtr": "Vertical Alternates for Rotation", "zero": "Slashed Zero" };
  var Font = (

    function() {
      function Font2(data) {
        var obj = Typr_js_1.Typr.parse(data);
        if (!obj.length || typeof obj[0] !== "object" || typeof obj[0].hasOwnProperty !== "function") {
          throw "unable to parse font";
        }
        for (var n in obj[0]) {
          this[n] = obj[0][n];
        }
        this.enabledGSUB = {};
      }
      Font2.prototype.getFamilyName = function() {
        return this.name && (this.name.typoFamilyName || this.name.fontFamily) || "";
      };
      Font2.prototype.getSubFamilyName = function() {
        return this.name && (this.name.typoSubfamilyName || this.name.fontSubfamily) || "";
      };
      Font2.prototype.glyphToPath = function(gid) {
        return Typr_js_1.Typr.U.glyphToPath(this, gid);
      };
      Font2.prototype.getPairAdjustment = function(gid1, gid2) {
        return Typr_js_1.Typr.U.getPairAdjustment(this, gid1, gid2);
      };
      Font2.prototype.stringToGlyphs = function(str) {
        return Typr_js_1.Typr.U.stringToGlyphs(this, str);
      };
      Font2.prototype.glyphsToPath = function(gls) {
        return Typr_js_1.Typr.U.glyphsToPath(this, gls);
      };
      Font2.prototype.pathToSVG = function(path, prec) {
        return Typr_js_1.Typr.U.pathToSVG(path, prec);
      };
      Font2.prototype.pathToContext = function(path, ctx) {
        return Typr_js_1.Typr.U.pathToContext(path, ctx);
      };
      Font2.prototype.lookupFriendlyName = function(table, feature) {
        if (this[table] !== void 0) {
          var tbl = this[table];
          var feat = tbl.featureList[feature];
          return this.featureFriendlyName(feat);
        }
        return "";
      };
      Font2.prototype.featureFriendlyName = function(feature) {
        if (friendlyTags[feature.tag]) {
          return friendlyTags[feature.tag];
        }
        if (feature.tag.match(/ss[0-2][0-9]/)) {
          var name_1 = "Stylistic Set " + Number(feature.tag.substr(2, 2)).toString();
          if (feature.featureParams) {
            var version = Typr_js_1.Typr._bin.readUshort(this._data, feature.featureParams);
            if (version === 0) {
              var nameID = Typr_js_1.Typr._bin.readUshort(this._data, feature.featureParams + 2);
              if (this.name && this.name[nameID] !== void 0) {
                return name_1 + " - " + this.name[nameID];
              }
            }
          }
          return name_1;
        }
        if (feature.tag.match(/cv[0-9][0-9]/)) {
          return "Character Variant " + Number(feature.tag.substr(2, 2)).toString();
        }
        return "";
      };
      Font2.prototype.enableGSUB = function(featureNumber) {
        if (this.GSUB) {
          var feature = this.GSUB.featureList[featureNumber];
          if (feature) {
            for (var i = 0; i < feature.tab.length; ++i) {
              this.enabledGSUB[feature.tab[i]] = (this.enabledGSUB[feature.tab[i]] || 0) + 1;
            }
          }
        }
      };
      Font2.prototype.disableGSUB = function(featureNumber) {
        if (this.GSUB) {
          var feature = this.GSUB.featureList[featureNumber];
          if (feature) {
            for (var i = 0; i < feature.tab.length; ++i) {
              if (this.enabledGSUB[feature.tab[i]] > 1) {
                --this.enabledGSUB[feature.tab[i]];
              } else {
                delete this.enabledGSUB[feature.tab[i]];
              }
            }
          }
        }
      };
      Font2.prototype.codeToGlyph = function(code) {
        var g = Typr_js_1.Typr.U.codeToGlyph(this, code);
        if (this.GSUB) {
          var gls = [g];
          for (var n in this.enabledGSUB) {
            var l = this.GSUB.lookupList[n];
            Typr_js_1.Typr.U._applySubs(gls, 0, l, this.GSUB.lookupList);
          }
          if (gls.length === 1)
            return gls[0];
        }
        return g;
      };
      return Font2;
    }()
  );
  var Font_1 = Font;

  function boot() {

    let isTop = false;
    try { isTop = window === window.top; } catch (e) { isTop = false; }

    if (!isTop) {
      installFrameAgent();

      window.addEventListener('message', (ev) => {
        const d = ev && ev.data;
        if (!d || d.__zero !== 'whois') return;
        try { ev.source.postMessage({ __zero: 'i-exist', top: true }, '*'); } catch (e) {   }
      });
      return;
    }

    window.addEventListener('message', (ev) => {
      const d = ev && ev.data;
      if (!d || d.__zero !== 'whois') return;
      if (!document.getElementById('zero-answer-host')) return;
      try { ev.source.postMessage({ __zero: 'i-exist', top: true }, '*'); } catch (e) {   }
    });

    start();
    installTopListener();
    markManagedFrames();
    setTimeout(markManagedFrames, 3000);

  }

  function postUp(msg) {
    try { window.top.postMessage(msg, '*'); } catch (e) {   }
  }

  function installFrameAgent() {
    if (WIN.__ZERO_AGENT__) return;
    try { WIN.__ZERO_AGENT__ = true; } catch (e) {   }

    window.addEventListener('message', (ev) => {
      const d = ev && ev.data;
      if (!d || d.__zero !== 'cmd') return;
      if (d.action === 'ping') {
        postUp({ __zero: 'pong' });
        return;
      }
      if (d.action === 'stop') {
        STATE.stop = true;
        return;
      }
      if (d.action === 'config') {

        try {
          CONFIG = Object.assign({}, CONFIG, d.config || {});
          saveConfig();
        } catch (e) {   }
        return;
      }
      if (d.action === 'diag') {
        postUp({ __zero: 'log', level: 'primary', text: '【子框架】' + scanReport(document, location.href.slice(-60)).join(' ｜ ') });
        return;
      }
      if (d.action === 'run') runInFrame(!!d.dryRun);
    });
  }

  async function runInFrame(dryRun) {
    if (STATE.running) return;
    STATE.running = true;
    STATE.stop = false;
    STATE.stats = { total: 0, filled: 0, done: 0 };
    const opts = { dryRun: !!dryRun };
    const stopDialogWatch = startDialogWatch(document);

    const label = (() => {
      try { return location.pathname.slice(-28) || '子框架'; } catch (e) { return '子框架'; }
    })();

    try {
      postUp({ __zero: 'log', level: 'primary', text: '【子框架 ' + label + '】开始处理' });

      if (document.querySelector('.font-cxsecret')) await ensureTtfTable();
      decryptFont(document);

      if (CONFIG.chapterSkipVideo && !dryRun) {
        const selfFrame = { el: { getAttribute: () => String(location.href || '') }, doc: document, win: WIN };
        const kind = mediaKindOf(selfFrame);
        if (kind === 'video') {
          skipVideo(selfFrame);
          return;
        }
        if (kind === 'ppt') {
          finishPpt(selfFrame);
          return;
        }
      }

      if (hasAnswerMarks(document)) {
        postUp({ __zero: 'log', level: 'warn', text: '【子框架】已批阅查看页，跳过' });
        return;
      }

      let questions = extractQuestions(document);
      let tries = 0;
      while (!questions.length && tries++ < 4 && !STATE.stop) {
        await sleep(1.2);
        decryptFont(document);
        questions = extractQuestions(document);
      }
      if (!questions.length) {
        postUp({ __zero: 'log', level: 'warn', text: '【子框架 ' + label + '】未解析到题目' });
        return;
      }
      questions = await settleStemless(document, questions);

      postUp({ __zero: 'log', level: 'primary', text: '【子框架 ' + label + '】解析到 ' + questions.length + ' 道题' });
      const result = await answerQuestions(questions, opts);
      if (opts.dryRun || !result.total) return;

      const rate = result.total ? Math.round(result.filled / result.total * 100) : 0;
      const hasBtn = !!findSubmitButton(document);
      const hasApi = typeof WIN.btnBlueSubmit === 'function';
      if (!CONFIG.autoSubmit) {
        if (CONFIG.autoSaveDraft) await saveDraft(WIN);
        return;
      }
      if (hasBtn || hasApi) await submitWork(WIN, rate);
      else if (CONFIG.autoSaveDraft) await saveDraft(WIN);
    } catch (e) {
      postUp({ __zero: 'log', level: 'danger', text: '【子框架】出错：' + (e && e.message ? e.message : e) });
    } finally {
      STATE.running = false;
      try { stopDialogWatch(); } catch (e) {   }
      postUp({
        __zero: 'done',
        total: STATE.stats.total,
        filled: STATE.stats.filled
      });
    }
  }

  function installTopListener() {
    if (WIN.__ZERO_LISTENER__) return;
    try { WIN.__ZERO_LISTENER__ = true; } catch (e) {   }

    window.addEventListener('message', (ev) => {
      const d = ev && ev.data;
      if (!d || !d.__zero) return;
      if (d.__zero === 'log') {
        log(String(d.text || ''), d.level || 'info');
      } else if (d.__zero === 'ready') {
        STATE.frameReady = (STATE.frameReady || 0) + 1;
      } else if (d.__zero === 'done') {
        STATE.frameDone = (STATE.frameDone || 0) + 1;
        STATE.frameTotal = (STATE.frameTotal || 0) + (Number(d.total) || 0);
        STATE.frameFilled = (STATE.frameFilled || 0) + (Number(d.filled) || 0);
      }
    });
  }

  function markManagedFrames() {
    let frames = [];
    try { frames = Array.from(document.querySelectorAll('iframe')); } catch (e) { return; }
    frames.forEach((f) => {
      try {
        const w = f.contentWindow;
        if (w) w.__ZERO_MANAGED__ = true;
      } catch (e) {   }
    });
  }

  function start(inFrame) {
    try {
      mountUI();
    } catch (e) {
      console.error('[ZERO] 界面挂载失败', e);

      try {
        const tip = document.createElement('div');
        tip.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000;background:#fff;' +
          'border:1px solid #d93025;border-radius:8px;padding:10px 12px;font-size:12px;color:#d93025;max-width:320px;';
        tip.textContent = 'ZERO 面板加载失败：' + (e && e.message ? e.message : e);
        document.documentElement.appendChild(tip);
      } catch (x) {   }
      return;
    }

    try { WIN.__ZERO_ALIVE__ = true; } catch (e) {   }
    try { WIN.__ZERO_MANAGED__ = true; } catch (e) {   }

    const page = detectPage();
    STATE.scene = detectScene(page);
    log('脚本已加载 v' + VERSION + (inFrame ? '（子框架内）' : '') + ' · ' + describePage(page) +
      ' · 场景：' + (SCENE_CN[STATE.scene] || STATE.scene), 'primary');

    if (!CONFIG.apiToken) {
      log('未填题库密钥，走公用API查题，遇到服务器繁忙会等一会再继续重试', 'primary');
    }
    log('如果没有识别到题目，点一下「诊断」，把结果发我就行', 'warn');

    setTimeout(() => {
      try {
        const qs = extractQuestions(document);
        let frames = [];
        try { frames = collectIframes(document); } catch (e) { frames = []; }
        const work = frames.filter(isWorkFrame);
        log('自检：本页 ' + qs.length + ' 道题 ｜ 页内框架 ' + frames.length + ' 个，其中任务点 ' + work.length + ' 个',
          qs.length || work.length ? 'success' : 'warn');
        if (!qs.length && !work.length) {
          log('自检：暂时没发现题目（可能页面还没加载完，或题目在别的框架里）—— 稍等一下，或点「诊断」看看', 'warn');
        }
      } catch (e) {   }
    }, 1500);

    if (CONFIG.autoRun) {
      log('已开启自动运行，3 秒后开始答题', 'primary');
      setTimeout(async () => {
        try { await run(false); } catch (e) {   }

        AUTO_WATCH.sig = autoWatchSig();
        startAutoWatch();
        log('自动开始看护已就绪（2 秒一拍）：后续出现新的任务点会自动处理', 'primary');
      }, 3000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})();
