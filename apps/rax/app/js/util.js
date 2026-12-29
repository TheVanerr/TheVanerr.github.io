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

  /* Firma kodu (klasör adlarındaki FİRMA): büyük harf, Türkçe harf İngilizce harfe, yalnız A-Z ve 0-9, en çok 6 karakter
     ("ORNEKFIRMA GmbH" → "ORNEKF", "Örnekçi" → "ORNEKC"). Asıl tanım DOCX'te kabuk/makine-cekirdek.js > firmaKodu; bu yerel kopya
     onunla aynı kalmalı (uygulama dosyadan da açıldığı için kabuktan yüklenmez). */
  const FIRMA_HARF = { 'Ç': 'C', 'Ğ': 'G', 'İ': 'I', 'Ö': 'O', 'Ş': 'S', 'Ü': 'U', 'Â': 'A', 'Î': 'I', 'Û': 'U' };
  const FIRMA_EN = 6;
  function firmaKodu(s) {
    return String(s == null ? '' : s).toLocaleUpperCase('tr-TR')
      .replace(/[ÇĞİÖŞÜÂÎÛ]/g, (c) => FIRMA_HARF[c]).replace(/[^A-Z0-9]/g, '').slice(0, FIRMA_EN);
  }
  /** Klasör parçası: büyük harf, yasak karakter yok, en çok 40 karakter (model adı) */
  const slug = (s) => String(s || '').trim().toLocaleUpperCase('tr').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').slice(0, 40);
  /** Yeni klasör adı "<iş no>-<FİRMA KODU>-<MODEL>" (projects/, lvd/); boş parça atlanır (makine raporu: "<iş no>-<FİRMA KODU>").
      Eski adlı klasörler olduğu gibi okunur; bu yalnız yeni klasör kurarken kullanılır. */
  const klasorAdi = (no, musteri, model) => [String(no || '').trim(), firmaKodu(musteri), slug(model)].filter(Boolean).join('-');

  /* PDF dosya adı (DOCX ortak kuralı): "<proje klasör adı> <İNGİLİZCE BELGE ADI>.pdf", ör. "1234567-FIRMA-MAKINE 1 LVD TEST REPORT.pdf".
     Dil, rev ve doküman no eklenmez; boşluklar korunur, yalnız Windows'ta yasak karakterler "-" olur. */
  const PDF_DOC = { risk: 'RISK ASSESSMENT REPORT', lvd: 'LVD TEST REPORT' };
  const fileSafe = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-').replace(/\s+/g, ' ').trim();
  /** Proje klasör adı <seri>-<FİRMA>-<MODEL>; sonEk: sondaki sıra eki (-01, LVD yeniden test) atılır.
      Adda 7 haneli seri yoksa [seri, müşteri, model] alanlarından kurulur (boş olan atlanır; müşteri firma koduna iner).
      Standart paketin adı modelidir ("KBN 1B 1350"), belgesindeki no da onun tireli hâli: ad olduğu gibi kalır. */
  function pdfBase(folder, fields, sonEk) {
    let f = fileSafe(folder);
    if (sonEk) f = f.replace(/\s*-\s*[0-9]{1,2}$/, '');
    if (/(?:^|[^0-9])[0-9]{7}(?![0-9])/.test(f) || (f && f.replace(/ /g, '-') === String((fields || [])[0] || ''))) return f;
    const k = (fields || []).map((v, i) => (i === 1 ? firmaKodu(v) : fileSafe(v))).filter(Boolean).join('-');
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

  return { esc, pad2, todayStr, strip, rich, parseNum, num, fmtDec, fmtInt, safeName, firmaKodu, slug, klasorAdi, PDF_DOC, pdfBase, pdfName, joinPath, delPhrase, delOk, SIGN_ROLE, signRows };
});
