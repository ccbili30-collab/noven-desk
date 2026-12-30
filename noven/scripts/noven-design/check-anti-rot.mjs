#!/usr/bin/env node
/**
 * Noven Design · 通用静态反腐化闸门（4 层体系化防腐化）
 *
 * 检查任意前端项目的源码目录：
 *  1. 零黑户色值：业务样式禁止私写硬编码 hex / rgb() / rgba()（上游 tokens 文件放行）
 *  2. 零私有曲线：业务样式禁止私写 cubic-bezier(...)（上游 tokens / motion 目录放行）
 *  3. 向上革命防双轨：凡标注 `// @replaced-by: <NewSymbol>` 的旧导出，全库零残留消费引用
 *  4. 静默零开销：扫描无豁免的 `setInterval(`，防止空闲后台空转（合法场景可加 `// @nd-allow: 原因`）
 *  5. 核心面零悬浮孤岛：拦截未声明容器槽位（data-nd-slot）、瞬态浮层（data-nd-overlay / dialog / menu）或 `@nd-allow:` 的 `position: fixed`
 *  6. 视觉与动效反模式提示（告警，可用 `--strict` 升级为阻断）：
 *     - 嵌套双层圆角边框（容器套容器双实线圆角框）
 *     - 伪变形动画反模式（用 opacity:0 + scale(0.x) 冒充原位连续变形）
 *  7. 可选词汇守卫（`--forbid-terms <csv>`）：产品仓在非开源鸣谢目录拦截旧品牌词回流（默认关闭）
 *
 * 用法：
 *   node scripts/check-anti-rot.mjs --root . --allow tokens/tokens.css
 *   node scripts/check-anti-rot.mjs --root ./src --allow src/styles/tokens.css --baseline anti-rot.json
 *   node scripts/check-anti-rot.mjs --root ./src --allow src/styles/tokens.css --forbid-terms "OldBrand,LegacyApp" --strict
 */
import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'tests', '__tests__']);
const STYLE_EXTS = new Set(['.css', '.scss', '.less']);
const CODE_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte']);
const TERM_SCAN_EXTS = new Set([...STYLE_EXTS, ...CODE_EXTS, '.html', '.md', '.json']);
const ATTRIBUTION_PREFIXES = ['license', 'notice', 'third_party', 'third-party', 'acknowledgment', 'attribution', 'changelog'];

const COLOR_RE = /\brgba?\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g;
const CURVE_RE = /\bcubic-bezier\([^)]*\)/g;
const INTERVAL_RE = /\bsetInterval\s*\(/g;
const REPLACED_BY_RE = /@replaced-by:\s*([A-Za-z0-9_./-]+)/;
const EXPORT_SYM_RE = /export\s+(?:async\s+)?(?:function|const|let|class|type|interface)\s+([A-Za-z_$][A-Za-z0-9_$]*)/;

const FIXED_CSS_RE = /\bposition\s*:\s*fixed\b/i;
const FIXED_JS_RE = /(?:\bposition\s*:\s*['"]fixed['"]|\.style\.position\s*=\s*['"]fixed['"])/;
const LEGAL_FIXED_SELECTOR_RE = /\[data-nd-(?:overlay|slot)|\[role\s*=\s*["']?(?:dialog|menu|tooltip|alertdialog)|(?:^|[\s>+~,(])(?:dialog|\.nd-menu\b|\.nd-tip\b|\.nd-modal\b|\.nd-dialog\b|\.nd-drawer\b|\.nd-popover\b|\.nd-toast\b|\.nd-command\b)/i;

const VISIBLE_BORDER_RE = /(?:^|[;{\s])border(?:-(?:top|right|bottom|left))?\s*:\s*(?!none\b|0(?:\s|;|$)|transparent\b)[^;{}]+/i;
const VISIBLE_RADIUS_RE = /(?:^|[;{\s])border-radius\s*:\s*(?!0(?:\s|px|rem|em|%|;|$)|none\b)[^;{}]+/i;
const KEYFRAMES_HEADER_RE = /^@(?:-\w+-)?keyframes\b/i;
const FAKE_MORPH_OPACITY_RE = /\bopacity\s*:\s*0(?:\.0+)?(?:\s|;|,|})/i;
const FAKE_MORPH_SCALE_RE = /\bscale(?:3d|X|Y)?\s*\(\s*0?\.\d+/i;
const JS_FAKE_MORPH_RE = /\.animate\s*\([\s\S]{0,240}?\bopacity\s*:\s*0(?:\.0+)?[\s\S]{0,160}?\bscale(?:3d|X|Y)?\s*\(\s*0?\.\d+/g;

function parseArgs(argv) {
  const opts = {
    root: '.',
    allow: [],
    skip: [],
    baseline: null,
    writeBaseline: false,
    json: false,
    strict: false,
    forbidTerms: []
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') opts.root = argv[++i];
    else if (arg === '--allow') opts.allow.push(argv[++i]);
    else if (arg === '--skip') opts.skip.push(argv[++i]);
    else if (arg === '--baseline') opts.baseline = argv[++i];
    else if (arg === '--write-baseline') opts.writeBaseline = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--strict') opts.strict = true;
    else if (arg === '--forbid-terms') {
      const raw = argv[++i] || '';
      for (const part of raw.split(',')) {
        const term = part.trim();
        if (term) opts.forbidTerms.push(term);
      }
    }
  }
  return opts;
}

function walk(dir, extraSkip, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name) || extraSkip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, extraSkip, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function stripCommentsAndAllows(text) {
  let inBlock = false;
  const kept = [];
  for (const raw of text.split('\n')) {
    const trimmed = raw.trim();
    if (inBlock) {
      if (trimmed.includes('*/')) inBlock = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlock = true;
      continue;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
    if (raw.includes('@nd-allow:')) continue;
    kept.push(raw);
  }
  return kept;
}

function matchesPrefix(rel, prefixes) {
  return prefixes.some(p => {
    const norm = p.replace(/\\/g, '/').replace(/^\.\//, '');
    return rel === norm || rel.startsWith(norm.endsWith('/') ? norm : norm + '/');
  });
}

function isAttributionFile(rel) {
  const base = path.basename(rel).toLowerCase();
  const segments = rel.toLowerCase().split('/');
  if (segments.some(seg => seg.includes('acknowledg') || seg.includes('third-party') || seg.includes('third_party') || seg === 'licenses')) {
    return true;
  }
  return ATTRIBUTION_PREFIXES.some(prefix => base === prefix || base.startsWith(prefix + '.') || base.startsWith(prefix + '-') || base.startsWith(prefix + '_'));
}

function extractStyleBlocks(text, ext) {
  if (STYLE_EXTS.has(ext)) return [text];
  if (ext === '.vue' || ext === '.svelte') {
    const blocks = [];
    const re = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
    let m;
    while ((m = re.exec(text)) !== null) blocks.push(m[1]);
    return blocks;
  }
  return [];
}

/**
 * 轻量 CSS 块解析器：提取每条规则的选择器链、自有声明文本、是否包含 @nd-allow 以及嵌套关系。
 */
function parseCssBlocks(cssText) {
  const blocks = [];
  const stack = [];
  let buf = '';
  let inComment = false;
  let commentBuf = '';
  let pendingAllow = false;

  for (let i = 0; i < cssText.length; i++) {
    const ch = cssText[i];
    const next = cssText[i + 1];

    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        if (commentBuf.includes('@nd-allow:')) {
          pendingAllow = true;
          if (stack.length) stack[stack.length - 1].allowed = true;
        }
        commentBuf = '';
        i++;
      } else {
        commentBuf += ch;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      inComment = true;
      commentBuf = '';
      i++;
      continue;
    }

    if (ch === '{') {
      const header = buf.trim();
      buf = '';
      const parent = stack.length ? stack[stack.length - 1] : null;
      const node = {
        header,
        parent,
        ownBody: '',
        fullBody: '',
        allowed: pendingAllow || Boolean(parent?.allowed),
        children: []
      };
      pendingAllow = false;
      if (parent) parent.children.push(node);
      stack.push(node);
      blocks.push(node);
      continue;
    }

    if (ch === '}') {
      const tail = buf;
      buf = '';
      const finished = stack.pop();
      if (finished) {
        finished.ownBody += tail;
        finished.fullBody += tail;
        if (stack.length) {
          stack[stack.length - 1].fullBody += `${finished.header}{${finished.fullBody}}`;
        }
      }
      pendingAllow = false;
      continue;
    }

    if (ch === ';') {
      if (stack.length) {
        const stmt = buf + ';';
        if (!pendingAllow) {
          stack[stack.length - 1].ownBody += stmt;
          stack[stack.length - 1].fullBody += stmt;
        }
        buf = '';
        pendingAllow = false;
        continue;
      }
    }

    buf += ch;
  }

  return blocks;
}

function hasVisibleBorderAndRadius(body) {
  return VISIBLE_BORDER_RE.test(body) && VISIBLE_RADIUS_RE.test(body);
}

function analyzeCssStructure(cssText) {
  const blocks = parseCssBlocks(cssText);
  let floatingCount = 0;
  let nestedBorderCount = 0;
  let fakeMorphCount = 0;

  const borderedSimpleSelectors = new Set();
  const borderedRules = [];

  for (const block of blocks) {
    const header = block.header.replace(/\s+/g, ' ').trim();
    if (!header) continue;

    // 1. 伪变形动画反模式（@keyframes 中 opacity:0 + scale(0.x)）
    if (KEYFRAMES_HEADER_RE.test(header)) {
      if (!block.allowed && FAKE_MORPH_OPACITY_RE.test(block.fullBody) && FAKE_MORPH_SCALE_RE.test(block.fullBody)) {
        fakeMorphCount++;
      }
      continue;
    }

    if (header.startsWith('@')) continue;

    // 收集完整选择器上下文（含嵌套父选择器）
    const chain = [];
    for (let cur = block; cur; cur = cur.parent) {
      if (cur.header && !cur.header.startsWith('@')) chain.unshift(cur.header);
    }
    const fullSelector = chain.join(' ');

    // 2. 未声明归属的 position: fixed 悬浮孤岛定位
    if (!block.allowed && FIXED_CSS_RE.test(block.ownBody)) {
      if (!LEGAL_FIXED_SELECTOR_RE.test(fullSelector)) {
        floatingCount++;
      }
    }

    // 3. 嵌套双层圆角边框提示
    const selfBordered = !block.allowed && hasVisibleBorderAndRadius(block.ownBody);
    if (selfBordered) {
      borderedRules.push(block);
      // 检查原生 CSS 嵌套父级是否也已带实边框圆角
      let parentBordered = false;
      for (let p = block.parent; p; p = p.parent) {
        if (!p.allowed && !p.header.startsWith('@') && hasVisibleBorderAndRadius(p.ownBody)) {
          parentBordered = true;
          break;
        }
      }
      if (parentBordered) {
        nestedBorderCount++;
      } else {
        for (const rawSel of header.split(',')) {
          const sel = rawSel.trim();
          // 记录独立单层容器选择器（如 .card / .panel），供后代双框检查
          const tokens = sel.split(/[\s>+~]+/).filter(Boolean);
          if (tokens.length === 1) borderedSimpleSelectors.add(tokens[0]);
        }
      }
    }
  }

  // 检查显式后代/子代选择器双框（如 .card .card-inner / .panel > .panel）
  for (const block of borderedRules) {
    if (block.parent && !block.parent.header.startsWith('@')) continue;
    for (const rawSel of block.header.split(',')) {
      const sel = rawSel.trim();
      const parts = sel.split(/\s*(?:>| )\s*/).filter(Boolean);
      if (parts.length < 2) continue;
      const ancestorParts = parts.slice(0, -1);
      if (ancestorParts.some(part => borderedSimpleSelectors.has(part))) {
        nestedBorderCount++;
        break;
      }
    }
  }

  return { floatingCount, nestedBorderCount, fakeMorphCount };
}

function buildTermRegex(term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (/^[A-Za-z0-9_-]+$/.test(term)) {
    return new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'gi');
  }
  return new RegExp(escaped, 'gi');
}

export function scanProject({ root = '.', allow = [], skip = [], forbidTerms = [] } = {}) {
  const absRoot = path.resolve(root);
  const extraSkip = new Set(skip);
  const files = walk(absRoot, extraSkip).sort();
  const termMatchers = (forbidTerms || [])
    .map(t => String(t).trim())
    .filter(Boolean)
    .map(term => ({ term, re: buildTermRegex(term) }));

  const colors = {};
  const curves = {};
  const intervals = {};
  const floatingIslands = {};
  const nestedBorders = {};
  const fakeMorphs = {};
  const retired = [];
  const codeDocs = [];
  const forbiddenTerms = [];

  for (const abs of files) {
    const rel = path.relative(absRoot, abs).replace(/\\/g, '/');
    if (matchesPrefix(rel, skip)) continue;
    const ext = path.extname(rel).toLowerCase();
    const isStyle = STYLE_EXTS.has(ext);
    const isCode = CODE_EXTS.has(ext);
    const isTermTarget = termMatchers.length > 0 && TERM_SCAN_EXTS.has(ext) && !isAttributionFile(rel);

    if (!isStyle && !isCode && !isTermTarget) continue;

    const text = fs.readFileSync(abs, 'utf8');
    const isUpstream = matchesPrefix(rel, allow);

    if (isTermTarget) {
      const scanLines = text.split('\n').filter(line => !line.includes('@nd-allow:'));
      const scanBody = scanLines.join('\n');
      for (const { term, re } of termMatchers) {
        re.lastIndex = 0;
        const hits = scanBody.match(re);
        if (hits && hits.length > 0) {
          forbiddenTerms.push({ file: rel, term, count: hits.length });
        }
      }
    }

    if (!isStyle && !isCode) continue;

    if (isCode) {
      codeDocs.push({ rel, text });
      const rawLines = text.split('\n');
      for (let i = 0; i < rawLines.length; i++) {
        const rep = rawLines[i].match(REPLACED_BY_RE);
        if (!rep) continue;
        for (let j = i + 1; j <= Math.min(i + 4, rawLines.length - 1); j++) {
          const exp = rawLines[j].match(EXPORT_SYM_RE);
          if (exp) {
            retired.push({ symbol: exp[1], replacement: rep[1], definedIn: rel });
            break;
          }
        }
      }
    }

    const lines = stripCommentsAndAllows(text);

    if (!isUpstream) {
      let cCount = 0;
      let bCount = 0;
      for (const line of lines) {
        if (isStyle) {
          cCount += (line.match(COLOR_RE) || []).length;
          bCount += (line.match(CURVE_RE) || []).length;
        }
      }
      if (cCount > 0) colors[rel] = cCount;
      if (bCount > 0) curves[rel] = bCount;

      let floatCount = 0;
      let nestedCount = 0;
      let fakeCount = 0;

      for (const cssBlock of extractStyleBlocks(text, ext)) {
        const cssRes = analyzeCssStructure(cssBlock);
        floatCount += cssRes.floatingCount;
        nestedCount += cssRes.nestedBorderCount;
        fakeCount += cssRes.fakeMorphCount;
      }

      if (isCode) {
        let iCount = 0;
        for (const line of lines) {
          iCount += (line.match(INTERVAL_RE) || []).length;
          if (FIXED_JS_RE.test(line)) floatCount++;
        }
        if (iCount > 0) intervals[rel] = iCount;

        const cleanCode = lines.join('\n');
        JS_FAKE_MORPH_RE.lastIndex = 0;
        const jsFakeMatches = cleanCode.match(JS_FAKE_MORPH_RE);
        if (jsFakeMatches) fakeCount += jsFakeMatches.length;
      }

      if (floatCount > 0) floatingIslands[rel] = floatCount;
      if (nestedCount > 0) nestedBorders[rel] = nestedCount;
      if (fakeCount > 0) fakeMorphs[rel] = fakeCount;
    }
  }

  const retiredUsages = [];
  for (const item of retired) {
    const symRe = new RegExp(`\\b${item.symbol}\\b`);
    for (const doc of codeDocs) {
      if (doc.rel === item.definedIn) continue;
      if (symRe.test(doc.text)) {
        retiredUsages.push({ ...item, usedIn: doc.rel });
      }
    }
  }

  return {
    colors,
    curves,
    intervals,
    retiredUsages,
    floatingIslands,
    nestedBorders,
    fakeMorphs,
    forbiddenTerms
  };
}

export function evaluateReport(report, baseline = {}, { strict = false } = {}) {
  const failures = [];
  const warnings = [];

  const checkMap = (target, label, current, base = {}) => {
    for (const [file, count] of Object.entries(current || {})) {
      const limit = base[file] || 0;
      if (count > limit) {
        target.push(`${label} 超标: ${file} (当前 ${count}，允许上限 ${limit})`);
      }
    }
  };

  checkMap(failures, '硬编码色值', report.colors, baseline.colors);
  checkMap(failures, '私有动效曲线', report.curves, baseline.curves);
  checkMap(failures, '空转定时器 setInterval', report.intervals, baseline.intervals);
  checkMap(failures, '未声明归属的悬浮孤岛定位 (position: fixed)', report.floatingIslands, baseline.floatingIslands);

  for (const u of report.retiredUsages || []) {
    failures.push(`向上革命残留引用: ${u.usedIn} 仍在引用已退役符号 ${u.symbol}（应替换为 ${u.replacement}）`);
  }
  for (const hit of report.forbiddenTerms || []) {
    failures.push(`禁用词回流: ${hit.file} 命中 "${hit.term}" (${hit.count} 处)`);
  }

  const warnTarget = strict ? failures : warnings;
  checkMap(warnTarget, '嵌套双层圆角边框提示', report.nestedBorders, baseline.nestedBorders);
  checkMap(warnTarget, '伪变形动画反模式提示（禁止独立淡入缩放冒充连续变形）', report.fakeMorphs, baseline.fakeMorphs);

  return { failures, warnings };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseArgs(process.argv.slice(2));
  const report = scanProject(opts);

  if (opts.writeBaseline && opts.baseline) {
    fs.writeFileSync(opts.baseline, JSON.stringify({
      colors: report.colors,
      curves: report.curves,
      intervals: report.intervals,
      floatingIslands: report.floatingIslands
    }, null, 2) + '\n', 'utf8');
    console.log(`已写入基线: ${opts.baseline}`);
    process.exit(0);
  }

  const baseline = opts.baseline && fs.existsSync(opts.baseline)
    ? JSON.parse(fs.readFileSync(opts.baseline, 'utf8'))
    : { colors: {}, curves: {}, intervals: {}, floatingIslands: {} };

  const { failures, warnings } = evaluateReport(report, baseline, { strict: opts.strict });

  if (opts.json) {
    console.log(JSON.stringify({ ok: failures.length === 0, failures, warnings, report }, null, 2));
  } else if (failures.length === 0) {
    console.log('Noven Design 反腐化闸门通过（0 黑户色值，0 私有曲线，0 退役符号残留，0 空转定时器，0 悬浮孤岛）。');
    if (warnings.length > 0) {
      console.warn(`附加架构提示 (${warnings.length} 项，传入 --strict 可升格为阻断):`);
      for (const line of warnings) console.warn('  ! ' + line);
    }
  } else {
    console.error(`Noven Design 反腐化闸门拦截 ${failures.length} 项问题:`);
    for (const line of failures) console.error('  - ' + line);
    if (warnings.length > 0) {
      console.warn(`附加架构提示 (${warnings.length} 项):`);
      for (const line of warnings) console.warn('  ! ' + line);
    }
  }
  process.exit(failures.length === 0 ? 0 : 1);
}
