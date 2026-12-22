/* ── Uygulama içi düzenleyici ──
   Solda Markdown (satır numaralı), sağda canlı önizleme; imlecin öğesi önizlemede
   işaretlenir, önizlemeye tıklanınca imleç md'de oraya gider. Açma: Ctrl+E (seçili
   metin, yoksa ekranda duran son tıklanan yer, yoksa görünen bölüm), Alt+Shift+tık
   (tıklanan yer), kenar çubuğunda ✎. md, tıklanan öğenin satırında ve tıklanan
   kelime seçili açılır (DATA değerinde {{BLOK:Anahtar}}). Ctrl+S kaydet, Esc /
   Ctrl+E kapat; kapanınca belge md'de imlecin durduğu öğeye gider. */

const ED_LINE_H = 20;            // textarea satır yüksekliği (ui.css ile aynı)
const ED_CLICK_TTL = 120000;     // son tıklanan yer bu kadar süre (ve ekranda durdukça) Ctrl+E'nin hedefi
let edState = null;              // { rel, mtime, original, eol, lang, isMd, openLine }
let edPreviewTimer = null;
let edLastClick = null;          // { at, target } — belgede son tıklanan yer

/* ── Belgedeki yer → md'deki yer ──
   Kaynak md-parser'ın işaretleridir: blok data-src + data-line (çok satırlı paragraf /
   uyarı kutusunda data-line … data-line-end), madde ve tablo satırı kendi data-line'ı.
   Tıklanan kelimenin öğedeki kaçıncı geçiş olduğu sayılır, md'de aynı geçiş seçilir;
   belgede üretilen metin (DATA değeri, şekil/tablo numarası, sayfa atfı) sayılmaz,
   md'de yer tutucu, bağlantı adresi, yorum ve etiket içi aranmaz. */
const ED_GENERATED = '.data-val, .data-missing, .xref-page, .cap-num';

/* Öğenin kaynağı: { src, line, end, lineEl } (scope dışındaysa null) */
function edSourceOf(el, scope) {
  if (!el || !el.closest) return null;
  const srcEl = el.closest('[data-src]');
  if (!srcEl || !srcEl.dataset.src || (scope && !scope.contains(srcEl))) return null;
  let lineEl = el.closest('[data-line]');
  if (!lineEl || !srcEl.contains(lineEl)) lineEl = srcEl;
  const line = Number(lineEl.dataset.line) || Number(srcEl.dataset.line) || 1;
  const single = lineEl.tagName === 'LI' || lineEl.tagName === 'TR';
  const end = single ? line : Math.max(line, Number(lineEl.dataset.lineEnd) || line);
  return { src: srcEl.dataset.src, line, end, lineEl };
}

function edWordRx(word, flags, bounded) {
  const esc = String(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(bounded ? `(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])` : esc, flags);
}

/* Metin düğümündeki konumun kelimesi (sayı ve kodlar bütün: "8,25", "Q0", "2.4") */
function edWordAt(node, offset) {
  const s = node.textContent || '';
  const isL = (c) => /[\p{L}\p{N}]/u.test(c || '');
  const inW = (i) => isL(s[i]) || (/[.,/-]/.test(s[i] || '') && isL(s[i - 1]) && isL(s[i + 1]));
  let a = Math.min(offset, s.length);
  if (!inW(a) && inW(a - 1)) a -= 1;
  if (!inW(a)) return null;
  while (a > 0 && inW(a - 1)) a -= 1;
  let b = a;
  while (b < s.length && inW(b)) b += 1;
  return { word: s.slice(a, b), start: a };
}

function edCaretAt(x, y) {
  if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
  }
  if (document.caretPositionFromPoint) {
    const c = document.caretPositionFromPoint(x, y);
    return c ? { node: c.offsetNode, offset: c.offset } : null;
  }
  return null;
}

/* Seçim başı öğe düğümündeyse (üç tık) ilk metin düğümüne çevrilir */
function edTextPos(node, offset) {
  if (!node) return null;
  if (node.nodeType === 3) return { node, offset };
  const from = node.childNodes[offset] || node;
  const t = document.createTreeWalker(from, NodeFilter.SHOW_TEXT).nextNode();
  return t ? { node: t, offset: 0 } : null;
}

/* Öğenin md'den gelen metni (üretilen metin boşlukla), stop düğümünün stopOfs konumuna kadar */
function edTextOf(root, stop, stopOfs) {
  let out = '';
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const gen = n.parentElement && n.parentElement.closest(ED_GENERATED);
    if (n === stop) { if (!gen) out += n.textContent.slice(0, stopOfs); break; }
    out += gen ? ' ' : n.textContent;
  }
  return out;
}

/* Sayfa sonunda bölünen paragraf / maddenin önceki parçaları: önceki sayfanın son öğesi, aynı kaynak satırı */
function edPrevParts(el) {
  const parts = [];
  let cur = el;
  while (parts.length < 20) {
    const content = cur.closest('.page-content');
    const block = content && content.firstElementChild;
    if (!block || !block.contains(cur) || block.tagName === 'TABLE') break;
    if (cur !== block && block.querySelector(cur.tagName) !== cur) break;
    let page = content.closest('.a4-page');
    do { page = page && page.previousElementSibling; } while (page && !page.classList.contains('a4-page'));
    const prev = page && page.querySelector('.page-content');
    const last = prev && prev.lastElementChild;
    if (!last) break;
    const cand = cur === block ? last : [...last.querySelectorAll(cur.tagName)].pop();
    if (!cand || cand.tagName !== cur.tagName || cand.dataset.line !== cur.dataset.line) break;
    const a = cand.closest('[data-src]');
    const b = cur.closest('[data-src]');
    if (!a || !b || a.dataset.src !== b.dataset.src) break;
    parts.unshift(cand);
    cur = cand;
  }
  return parts;
}

/* Kelimenin öğede (bölünmüşse önceki parçalarıyla) konumdan önceki geçiş sayısı */
function edCountBefore(lineEl, node, offset, word, bounded) {
  const before = edPrevParts(lineEl).map(p => edTextOf(p)).join(' ') + ' ' + edTextOf(lineEl, node, offset);
  return (before.match(edWordRx(word, 'gu', bounded)) || []).length;
}

/* DATA değeri: aynı anahtarın öğede kendinden önceki geçiş sayısı */
function edKeyTarget(t, dv) {
  const key = dv.dataset.key || '';
  const all = [...edPrevParts(t.el), t.el].flatMap(p => [...p.querySelectorAll('.data-val, .data-missing')]);
  t.key = key;
  t.keyNth = all.filter(x => x.dataset.key === key).indexOf(dv);
  if (t.keyNth < 0) t.keyNth = 0;
  return t;
}

/* Ekrandaki noktanın kaynağı: { src, line, end, el, word, nth | key, keyNth } */
function edPointTarget(x, y, el, scope) {
  const s = edSourceOf(el, scope);
  if (!s) return null;
  const t = { src: s.src, line: s.line, end: s.end, el: s.lineEl };
  const dv = el.closest('.data-val, .data-missing');
  if (dv && s.lineEl.contains(dv)) return edKeyTarget(t, dv);
  const pos = edCaretAt(x, y);
  if (pos && pos.node && pos.node.nodeType === 3 && s.lineEl.contains(pos.node) && !pos.node.parentElement.closest(ED_GENERATED)) {
    const w = edWordAt(pos.node, pos.offset);
    if (w) { t.word = w.word; t.nth = edCountBefore(s.lineEl, pos.node, w.start, w.word, true); }
  }
  return t;
}

/* scope içindeki seçim: seçili kısa metin md'de aynı geçişiyle seçilir (bulunamazsa ilk kelimesi) */
function edSelectionTarget(scope) {
  const sel = window.getSelection && window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount || !scope || !scope.contains(sel.anchorNode)) return null;
  const raw = sel.toString();
  const r = sel.getRangeAt(0);
  const pos = edTextPos(r.startContainer, r.startOffset);
  if (!pos) return null;
  const s = edSourceOf(pos.node.parentElement, scope);
  if (!s) return null;
  const t = { src: s.src, line: s.line, end: s.end, el: s.lineEl };
  const dv = pos.node.parentElement.closest('.data-val, .data-missing');
  if (dv && s.lineEl.contains(dv)) return edKeyTarget(t, dv);
  const text = raw.trim();
  if (!s.lineEl.contains(pos.node) || !text || text.length > 80 || /\n/.test(text)) return t;
  // Seçimin baştaki boşluğu atlanır
  let ofs = pos.offset;
  const lead = raw.length - raw.trimStart().length;
  if (lead && ofs + lead <= pos.node.textContent.length) ofs += lead;
  t.word = text;
  t.exact = true;
  t.nth = edCountBefore(s.lineEl, pos.node, ofs, text, false);
  const w = edWordAt(pos.node, ofs);
  if (w) { t.word2 = w.word; t.nth2 = edCountBefore(s.lineEl, pos.node, w.start, w.word, true); }
  return t;
}

/* md'de aranmayan yerler aynı uzunlukta boşlukla örtülür (konumlar değişmez) */
function edMaskSource(s) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  return s
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/\{\{[^{}]*\}\}/g, blank)
    .replace(/\]\([^)\n]*\)/g, (m) => ']' + blank(m.slice(1)))
    .replace(/<\/?[a-zA-Z][^>\n]*>/g, blank);
}

/* Hedefin md metnindeki yeri: { line, start, end } (kelime / yer tutucu bulunamazsa yalnız satır) */
function edLocate(text, t) {
  const lines = text.split('\n');
  const from = Math.min(lines.length, Math.max(1, Number(t.line) || 1));
  const to = Math.min(lines.length, Math.max(from, Number(t.end) || from));
  let base = 0;
  for (let i = 0; i < from - 1; i++) base += lines[i].length + 1;
  const chunk = lines.slice(from - 1, to).join('\n');
  let hit = null;
  if (t.key) {
    const want = t.key.replace(/\s+/g, ' ').trim();
    const rx = new RegExp(DATA_INLINE_RX.source, 'g');
    const hits = [];
    let m;
    while ((m = rx.exec(chunk))) {
      const ref = `${m[1].trim()}:${m[2].trim()}${m[3] ? '#' + m[3] : ''}`.replace(/\s+/g, ' ');
      if (ref === want) hits.push([m.index, m.index + m[0].length]);
    }
    if (hits.length) hit = hits[Math.min(t.keyNth || 0, hits.length - 1)];
  }
  const masked = edMaskSource(chunk);
  const find = (word, nth, bounded) => {
    if (!word) return null;
    for (const flags of ['gu', 'giu']) {
      const rx = edWordRx(word, flags, bounded);
      const hits = [];
      let m;
      while ((m = rx.exec(masked))) hits.push([m.index, m.index + m[0].length]);
      if (hits.length) return hits[Math.min(nth || 0, hits.length - 1)];
    }
    return null;
  };
  if (!hit) hit = find(t.word, t.nth, !t.exact);
  if (!hit) hit = find(t.word2, t.nth2, true);
  if (!hit) return { line: from };
  const start = base + hit[0];
  return { line: from + chunk.slice(0, hit[0]).split('\n').length - 1, start, end: base + hit[1] };
}

function edOnScreen(el) {
  const area = document.getElementById('contentArea');
  if (!el || !el.isConnected || !area) return false;
  const r = el.getBoundingClientRect();
  const a = area.getBoundingClientRect();
  return r.height > 0 && r.bottom > a.top && r.top < a.bottom;
}

/* Son tıklanan yer: süresi geçmediyse ve hâlâ ekrandaysa (belge yeniden çizildiyse aynı kaynak satırındaki öğe) */
function edRecentClick() {
  const k = edLastClick;
  if (!k || !k.target || Date.now() - k.at > ED_CLICK_TTL) return null;
  const t = k.target;
  if (t.el && t.el.isConnected) return edOnScreen(t.el) ? t : null;
  const c = document.getElementById('pagesContainer');
  const same = c ? [...c.querySelectorAll(`[data-line="${t.line}"]`)].filter(x => {
    const s = x.closest('[data-src]');
    return s && s.dataset.src === t.src;
  }) : [];
  return same.some(edOnScreen) ? t : null;
}

/* md'deki satırın belgedeki öğesi: aynı dosyada satırı en yakın önceki öğe (en içteki; bölünmüşse ilk parçası) */
function edDocElementOf(rel, line) {
  const c = document.getElementById('pagesContainer');
  if (!c) return null;
  let best = null;
  let bestLine = -1;
  for (const el of c.querySelectorAll('[data-line]')) {
    const l = Number(el.dataset.line);
    if (!(l <= line) || l < bestLine) continue;
    const s = el.closest('[data-src]');
    if (!s || s.dataset.src !== rel) continue;
    if (l > bestLine || (best && best.contains(el))) { best = el; bestLine = l; }
  }
  return best;
}

function edShowInDocument(rel, line) {
  const el = edDocElementOf(rel, line);
  if (!el) return;
  if (!edOnScreen(el) || el.getBoundingClientRect().top < document.getElementById('contentArea').getBoundingClientRect().top) {
    scrollToPage(el, { exact: true, center: true, instant: true });
  }
  flashElement(el);
}

function edEls() {
  return {
    overlay: document.getElementById('editorOverlay'),
    text: document.getElementById('edText'),
    gutter: document.getElementById('edGutter'),
    preview: document.getElementById('edPreview'),
    title: document.getElementById('edTitle'),
    status: document.getElementById('edStatus')
  };
}

function edDirty() {
  return !!edState && edEls().text.value !== edState.original;
}

/* target (isteğe bağlı): edPointTarget / edSelectionTarget sonucu — tıklanan kelime ya da DATA yer tutucusu seçilir */
async function openEditor(rel, line, target) {
  if (!rel) { showToast('Düzenlenecek dosya bulunamadı', 'error'); return; }
  if (edState && edDirty() && !window.confirm('Kaydedilmemiş değişiklikler var. Yine de başka dosya açılsın mı?')) return;
  const r = await window.dxApi.readFile(rel);
  if (!r || !r.ok) { showToast('Dosya açılamadı: ' + ((r && r.error) || rel), 'error'); return; }
  const lang = (rel.match(/\.([a-z]{2})\.md$/i) || [])[1] || currentLang;
  const e = edEls();
  e.text.value = r.text;
  // Tarayıcı satır sonlarını \n yapar: değişiklik bununla karşılaştırılır, kayıtta dosyanın satır sonu korunur.
  edState = { rel, mtime: r.mtime, original: e.text.value, eol: /\r\n/.test(r.text) ? '\r\n' : '\n', lang: lang.toLowerCase(), isMd: /\.md$/i.test(rel) };
  // Salt okunur klasör / önizleme: metin değiştirilemez (kaydedilemeyecek değişiklik birikmesin).
  e.text.readOnly = typeof DXFS !== 'undefined' && !DXFS.writable();
  e.title.textContent = rel.replace(/^projects\//, '');
  e.title.title = rel;
  e.overlay.classList.add('open');
  e.overlay.classList.toggle('no-preview', !edState.isMd);
  edRenderGutter();
  edRenderPreview();
  edUpdateStatus();
  e.text.focus();
  if (line || target) {
    const at = target ? edLocate(e.text.value, Object.assign({}, target, { line: Number(line) || target.line })) : { line: Number(line) };
    edGotoLine(at.line, at);
  }
  edState.openLine = edCaretLine();
}

/* Kapanınca belge, md'de imlecin durduğu öğeye gider (açıldığı satırdan başka yere geçildiyse) */
function closeEditor(force) {
  if (!edState) return;
  if (!force && edDirty() && !window.confirm('Kaydedilmemiş değişiklikler kaybolacak. Kapatılsın mı?')) return;
  const { rel, openLine, isMd } = edState;
  const line = edCaretLine();
  edEls().overlay.classList.remove('open');
  edState = null;
  if (isMd && line !== openLine) edShowInDocument(rel, line);
}

function isEditorOpen() {
  return !!edState;
}

/* Başka kılavuz açılırken (renderer.js) */
function closeEditorIfClean() {
  if (!edState || edDirty()) return;
  edEls().overlay.classList.remove('open');
  edState = null;
}

async function saveEditor() {
  if (!edState) return;
  const e = edEls();
  const text = e.text.value;
  const out = edState.eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
  let r = await window.dxApi.writeFile(edState.rel, out, edState.mtime, false);
  if (r && r.conflict) {
    if (!window.confirm('Dosya siz düzenlerken diskte değişti (VS Code veya başka bir araç).\n\nDiskteki sürümün üzerine yazılsın mı?')) return;
    r = await window.dxApi.writeFile(edState.rel, out, 0, true);
  }
  if (!r || !r.ok) { showToast('Kaydedilemedi: ' + ((r && r.error) || ''), 'error'); return; }
  edState.mtime = r.mtime;
  edState.original = text;
  edUpdateStatus();
  showToast('Kaydedildi', 'success');
  // İzleyici de yeniler; test/izleyicisiz ortamda doğrudan yenile.
  if (currentGuideId) reloadGuideFromDisk({ preserveScroll: true });
}

/* Ctrl+E: belgede seçili metin, yoksa son tıklanan yer (ekranda duruyorsa), yoksa görünen ilk blok */
function openEditorForView() {
  closeToolsMenu();
  const t = edSelectionTarget(document.getElementById('pagesContainer')) || edRecentClick();
  if (t) { openEditor(t.src, t.line, t); return; }
  const area = document.getElementById('contentArea');
  const top = area.getBoundingClientRect().top + 60;
  const candidates = [...document.querySelectorAll('#pagesContainer [data-src][data-line]')];
  const el = candidates.find(c => c.getBoundingClientRect().bottom > top) || candidates[0];
  if (!el) { showToast('Önce bir kılavuz açın', 'error'); return; }
  openEditor(el.dataset.src, el.dataset.line);
}

/* ── Satır numaraları, durum, satıra git ── */
function edRenderGutter() {
  const e = edEls();
  const n = e.text.value.split('\n').length;
  let html = '';
  for (let i = 1; i <= n; i++) html += i + '\n';
  e.gutter.textContent = html;
  e.gutter.scrollTop = e.text.scrollTop;
}

function edCaretLine() {
  const t = edEls().text;
  return t.value.slice(0, t.selectionStart).split('\n').length;
}

function edUpdateStatus() {
  const e = edEls();
  if (!edState) return;
  e.status.textContent = `${e.text.readOnly ? 'salt okunur · ' : ''}${edDirty() ? '● değiştirildi · ' : ''}satır ${edCaretLine()} · ${edState.lang.toUpperCase()}`;
  e.overlay.classList.toggle('dirty', edDirty());
}

let edCharW = 0;
/* Satıra gider: at.start … at.end verilmişse o kısım (tıklanan kelime), yoksa bütün satır seçilir */
function edGotoLine(line, at) {
  const t = edEls().text;
  const lines = t.value.split('\n');
  const idx = lines.slice(0, Math.max(0, line - 1)).reduce((s, l) => s + l.length + 1, 0);
  const has = at && at.start != null;
  t.setSelectionRange(has ? at.start : idx, has ? at.end : idx + (lines[line - 1] || '').length);
  t.scrollTop = Math.max(0, (line - 4) * ED_LINE_H);
  // Uzun satırda seçilen kelime yatayda da görünür
  if (!edCharW) {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = getComputedStyle(t).font;
    edCharW = ctx.measureText('0000000000').width / 10 || 7.2;
  }
  const x = (has ? at.start - idx : 0) * edCharW;
  t.scrollLeft = x > t.clientWidth - 80 ? Math.max(0, x - t.clientWidth / 3) : 0;
  edSyncPreview(line);
  edUpdateStatus();
}

/* ── Canlı önizleme ── */
function edRenderPreview() {
  if (!edState || !edState.isMd) return;
  const e = edEls();
  const prevLang = currentLang;
  currentLang = edState.lang;   // sinyal kelimesi / tablo başlığı kuralları dosyanın dili
  try {
    const blocks = applyHtmlFigureLayout(mdToBlocks(e.text.value, edState.rel));
    e.preview.replaceChildren(...blocks);
    applyHtmlFigureSmartFit(e.preview);
  } finally {
    currentLang = prevLang;
  }
  edSyncPreview(edCaretLine(), true);
}

/* Önizlemede satırın öğesi: satırı en yakın önceki öğe (madde, tablo satırı, blok) */
function edPreviewEl(line) {
  let best = null;
  for (const el of edEls().preview.querySelectorAll('[data-line]')) {
    if (Number(el.dataset.line) <= line) best = el; else break;
  }
  return best;
}

function edPreviewScrollTo(el) {
  const p = edEls().preview;
  const pr = p.getBoundingClientRect();
  const br = el.getBoundingClientRect();
  if (br.top < pr.top + 20 || br.bottom > pr.bottom - 20) {
    p.scrollTop += br.top - pr.top - p.clientHeight / 4;
  }
}

/* İmlecin satırının öğesi önizlemede işaretlenir; quiet değilse görünür yere kaydırılır */
function edSyncPreview(line, quiet) {
  const p = edEls().preview;
  const best = edPreviewEl(line);
  p.querySelectorAll('.ed-current').forEach(x => { if (x !== best) x.classList.remove('ed-current'); });
  if (!best) return;
  best.classList.add('ed-current');
  if (!quiet) edPreviewScrollTo(best);
}

/* ── Ekleme kalıpları ── */
const ED_SIGNALS = {
  tr: { danger: 'TEHLİKE', warning: 'UYARI', caution: 'DİKKAT', note: 'NOT', see: 'Bkz. Bölüm' },
  en: { danger: 'DANGER', warning: 'WARNING', caution: 'CAUTION', note: 'NOTE', see: 'See Chapter' },
  de: { danger: 'GEFAHR', warning: 'WARNUNG', caution: 'VORSICHT', note: 'HINWEIS', see: 'Siehe Kapitel' }
};

function edInsert(before, after = '', placeholder = '') {
  const t = edEls().text;
  const s = t.selectionStart;
  const eIdx = t.selectionEnd;
  const sel = t.value.slice(s, eIdx) || placeholder;
  t.setRangeText(before + sel + after, s, eIdx, 'end');
  if (!t.value.slice(s, eIdx) && placeholder) {
    t.setSelectionRange(s + before.length, s + before.length + placeholder.length);
  }
  t.focus();
  edOnInput();
}

function edInsertBlock(text) {
  const t = edEls().text;
  const s = t.selectionStart;
  const lineStart = t.value.lastIndexOf('\n', s - 1) + 1;
  const prefix = s > lineStart ? '\n\n' : (lineStart > 1 && t.value[lineStart - 2] !== '\n' ? '\n' : '');
  t.setRangeText(prefix + text + '\n', s, t.selectionEnd, 'end');
  t.focus();
  edOnInput();
}

function edInsertSignal(level) {
  const w = (ED_SIGNALS[edState.lang] || ED_SIGNALS.tr)[level];
  if (level === 'note') edInsertBlock(`**${w}:** `);
  else edInsertBlock(`**${w} — <tehlike türü>:** <olası yaralanma>. <önleme>.`);
}

function edInsertXref() {
  edInsert(`**${(ED_SIGNALS[edState.lang] || ED_SIGNALS.tr).see} `, '**', '2.4');
}

function edInsertTable() {
  edInsertBlock('| Başlık 1 | Başlık 2 |\n| :--- | :--- |\n| | |');
}

/* ── Olaylar ── */
function edOnInput() {
  edRenderGutter();
  edUpdateStatus();
  clearTimeout(edPreviewTimer);
  edPreviewTimer = setTimeout(edRenderPreview, 220);
}

function initEditor() {
  const e = edEls();
  if (!e.text) return;
  e.text.addEventListener('input', edOnInput);
  // Kaydırınca önizleme izler: imleç ekrandaysa imlecin öğesi, değilse en üstteki satırın öğesi görünür (işaret imleçte kalır)
  e.text.addEventListener('scroll', () => {
    e.gutter.scrollTop = e.text.scrollTop;
    if (!edState || !edState.isMd) return;
    const top = Math.floor(e.text.scrollTop / ED_LINE_H) + 1;
    const rows = Math.max(1, Math.floor(e.text.clientHeight / ED_LINE_H) - 1);
    const caret = edCaretLine();
    const el = edPreviewEl(caret >= top && caret < top + rows ? caret : top);
    if (el) edPreviewScrollTo(el);
  });
  ['click', 'keyup'].forEach(ev => e.text.addEventListener(ev, () => {
    edUpdateStatus();
    edSyncPreview(edCaretLine());
  }));
  // Önizlemeye tıklanınca imleç md'de o öğenin satırına, tıklanan kelimeye gider
  e.preview.addEventListener('click', (ev) => {
    if (!edState || !edState.isMd || ev.button !== 0) return;
    const t = edSelectionTarget(e.preview) || edPointTarget(ev.clientX, ev.clientY, ev.target, e.preview);
    if (!t) return;
    const at = edLocate(e.text.value, t);
    e.text.focus();
    edGotoLine(at.line, at);
  });
  // Belgede son tıklanan yer (Ctrl+E md'yi tam orada açar)
  document.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    const c = document.getElementById('pagesContainer');
    if (!c || !c.contains(ev.target)) return;
    edLastClick = { at: Date.now(), target: edPointTarget(ev.clientX, ev.clientY, ev.target, c) };
  }, true);
  e.text.addEventListener('keydown', (ev) => {
    ev.stopPropagation();   // uygulama kısayolları (Ctrl+B, Ctrl+F …) düzenleyicide çalışmasın
    if (ev.key === 'Tab') {
      ev.preventDefault();
      edInsert('   ');      // 3 boşluk = alt madde girintisi
    } else if (ev.ctrlKey && ev.key.toLowerCase() === 'e') {
      ev.preventDefault();  // Ctrl+E: belgeye dön (imlecin öğesi gösterilir)
      closeEditor();
    } else if (ev.ctrlKey && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      saveEditor();
    } else if (ev.ctrlKey && ev.key.toLowerCase() === 'b') {
      ev.preventDefault();
      edInsert('**', '**', 'kalın');
    } else if (ev.ctrlKey && ev.key.toLowerCase() === 'i') {
      ev.preventDefault();
      edInsert('*', '*', 'italik');
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      closeEditor();
    }
  });
}

/* Sekme kapatılırken / sayfa yenilenirken düzenleyicide kaydedilmemiş değişiklik varsa tarayıcı sorar. */
window.addEventListener('beforeunload', (e) => {
  if (!edDirty()) return;
  e.preventDefault();
  e.returnValue = '';
});
