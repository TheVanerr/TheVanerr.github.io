/* Ortak yardımcılar: kaçış, zengin metin (md satır içi → HTML), sayı biçimleri, tarih. DOM'a bağlı değildir. */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.RaUtil = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const pad2 = (n) => String(n).padStart(2, '0');
  const todayStr = () => {
    const d = new Date();
    return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
  };
  const strip = (s) => String(s || '').replace(/<[^>]+>/g, '');

  /** Metin: HTML kaçışlı; b/i/sub/sup/br etiketleri, **kalın**, *eğik* ve &lt; gibi varlıklar korunur.
      [..] doldurulacak alan (sarı) olur; [K1] gibi kaynak etiketleri normal metin kalır. */
  function rich(s) {
    let h = esc(s)
      .replace(/&lt;(\/?)(b|i|sub|sup|br|u)\s*\/?&gt;/g, '<$1$2>')
      .replace(/&amp;(lt|gt|shy|nbsp|amp|ndash|mdash);/g, '&$1;')
      .replace(/\*\*([^*\n][^*]*?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])/g, '$1<i>$2</i>');
    h = h.replace(/\[([^\]\n]{1,80})\]/g, (m, t) => (/^K\d+$/.test(t) ? m : `<span class="tbd">[${t}]</span>`));
    return h.replace(/\n/g, '<br>');
  }

  /** "0,06" / ">599.9" / "1 500" → { n, gt, lt, d } (d: ondalık hane) */
  function parseNum(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return null;
    const gt = /^[>≥]/.test(s);
    const lt = /^[<≤]/.test(s);
    const t = s.replace(/^[><≥≤]\s*/, '').replace(/\s+/g, '').replace(',', '.');
    const n = parseFloat(t);
    if (Number.isNaN(n)) return null;
    const m = t.match(/\.(\d+)/);
    return { n, gt, lt, d: m ? m[1].length : 0 };
  }
  const num = (v) => { const p = parseNum(v); return p ? p.n : null; };

  /** Ondalık ayraçlı biçim (TR/DE virgül, EN nokta) */
  const fmtDec = (v, d, dec) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(d).replace('.', dec || ','));
  const fmtInt = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  /** Dosya adı için güvenli metin */
  const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|[\]]+/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'rapor';

  /* PDF dosya adı (DOCX ortak kuralı): "<proje klasör adı> <İNGİLİZCE BELGE ADI>.pdf", ör. "1234567-FIRMA-MAKINE 1 LVD TEST REPORT.pdf".
     Dil, rev ve doküman no eklenmez; boşluklar korunur, yalnız Windows'ta yasak karakterler "-" olur. */
  const PDF_DOC = { risk: 'RISK ASSESSMENT REPORT', lvd: 'LVD TEST REPORT' };
  const fileSafe = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-').replace(/\s+/g, ' ').trim();
  /** Proje klasör adı <seri>-<FİRMA>-<MODEL>; sonEk: sondaki sıra eki (-01, LVD yeniden test) atılır.
      Adda 7 haneli seri yoksa [seri, müşteri, model] alanlarından kurulur (boş olan atlanır). */
  function pdfBase(folder, fields, sonEk) {
    let f = fileSafe(folder);
    if (sonEk) f = f.replace(/\s*-\s*[0-9]{1,2}$/, '');
    if (/(?:^|[^0-9])[0-9]{7}(?![0-9])/.test(f)) return f;
    const k = (fields || []).map(fileSafe).filter(Boolean).join('-');
    return k || f || 'rapor';
  }
  const pdfName = (base, tur) => `${fileSafe(base) || 'rapor'} ${PDF_DOC[tur] || String(tur || '').toUpperCase()}.pdf`;

  /** Yol birleştirme: "projects/a" + "foto/x.jpg" → "projects/a/foto/x.jpg"; ".." desteklenir */
  function joinPath(dir, rel) {
    if (!rel) return dir || '';
    if (/^(https?:|data:|blob:)/.test(rel)) return rel;
    const parts = (rel.startsWith('/') ? [] : String(dir || '').split('/')).concat(String(rel).split('/'));
    const out = [];
    for (const p of parts) {
      if (!p || p === '.') continue;
      if (p === '..') out.pop();
      else out.push(p);
    }
    return out.join('/');
  }

  /** Rapor silme onayı (risk analizi ve LVD): "<raporun tam adı> / Onaylıyorum" yazılmadan sil düğmesi açılmaz.
      Eğik çizgi çevresindeki boşluk, fazla boşluk ve büyük / küçük harf farkı önemsenmez; ad ve kelime aynı olmalıdır. */
  const delPhrase = (name) => `${name} / Onaylıyorum`;
  // Türkçe küçük harf: I → ı, İ → i; ad Latin harfli olabileceğinden (TESTI ↔ testi) ı ile i aynı sayılır
  const delNorm = (s) => String(s || '').replace(/\s*\/\s*/g, ' / ').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr').replace(/ı/g, 'i');
  const delOk = (input, name) => delNorm(input) === delNorm(delPhrase(name));

  /** Onay kutuları ve imza satırları (risk analizi kapağı, LVD kapağı ve onay tablosu). Kontrol eden ve onaylayan
      aynı kişiyse tek satır olur ("Kontrol eden ve onaylayan"): unvanı ve imzası onaylayanınki, yoksa kontrol edeninki.
      A: { prepared, checked, approved, titles: { … } }, Sg: { prepared, checked, approved } (imza görseli yolu).
      Dönüş: [{ role: 'prepared' | 'checked' | 'approved' | 'both', name, title, sign }]; role sırası etiket dizisinin sırasıdır. */
  const SIGN_ROLE = { prepared: 0, checked: 1, approved: 2, both: 3 };
  function signRows(A, Sg) {
    A = A || {};
    Sg = Sg || {};
    const Tt = A.titles || {};
    const hasTitle = (t) => !!(t && String(t.tr || t.en || t.de || '').trim());
    const row = (role) => ({ role, name: A[role] || '', title: Tt[role] || null, sign: Sg[role] || '' });
    const key = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');
    const c = row('checked');
    const a = row('approved');
    if (!key(c.name) || key(c.name) !== key(a.name)) return [row('prepared'), c, a];
    return [row('prepared'), { role: 'both', name: a.name, title: hasTitle(a.title) ? a.title : c.title, sign: a.sign || c.sign }];
  }

  return { esc, pad2, todayStr, strip, rich, parseNum, num, fmtDec, fmtInt, safeName, PDF_DOC, pdfBase, pdfName, joinPath, delPhrase, delOk, SIGN_ROLE, signRows };
});
