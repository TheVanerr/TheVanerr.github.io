/*
 * KaliteX — TEST MODU
 * Bu dosyayı yalnızca yerel test sunucusu (_test/sunucu.mjs) sayfaya ekler.
 * Yayındaki uygulamada (GitHub Pages) yoktur.
 *
 * Ne yapar:
 * - Gerçek veriler Supabase'den OKUNUR. Hiçbir şey YAZILMAZ. Girişsiz okuma kapalıysa (supabase-okuma-kapat.sql) formlar
 *   bilgisayardaki arşiv kopyasından gelir (_test-ortak/arsiv.mjs), Proje Havuzu boş görünür.
 * - Kaydet / sil / yükle istekleri tarayıcıdan çıkmadan durdurulur ve uygulamaya
 *   "başarılı" yanıtı verilir. Yazılanlar bu tarayıcıdaki test kaydına (IndexedDB)
 *   eklenir ve sonraki okumalarda gerçek verinin üstüne uygulanır. Böylece
 *   kaydettiğin şeyi sayfayı yenileyince de görürsün; gerçek veritabanı değişmez.
 * - Google Drive / Sheets'e giden yazma istekleri de durdurulur.
 * - Service Worker kaydedilmez.
 * - localhost ayrı bir site sayılır: yayındaki uygulamanın yerel verisine dokunulmaz.
 */
(function () {
  'use strict';
  if (window.__KX_TEST) return;
  const T = window.__KX_TEST = { tutulan: [], surum: window.__KX_TEST_SURUM ?? null };
  const LS_DUZ = 'kx_test_duzenleyici';
  const SAHTE_JETON = 'kx-test-jetonu';
  const gercekFetch = window.fetch.bind(window);

  // ── Düzenleyici benzetimi (varsayılan: açık) ─────────────────────────────
  const duzenleyici = localStorage.getItem(LS_DUZ) !== '0';
  try {
    if (duzenleyici) {
      localStorage.setItem('kx_editor_session', JSON.stringify({
        token: SAHTE_JETON, refresh_token: null, email: 'test@localhost', name: 'Test modu',
        expires_at: Math.floor(Date.now() / 1000) + 7 * 86400
      }));
    } else {
      localStorage.removeItem('kx_editor_session');
    }
  } catch (e) { /* yoksay */ }

  // ── Service Worker kapalı ────────────────────────────────────────────────
  if ('serviceWorker' in navigator) {
    try { navigator.serviceWorker.register = () => new Promise(() => {}); } catch (e) { /* yoksay */ }
    navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
  }

  // ── Test kaydı (IndexedDB) ───────────────────────────────────────────────
  // Her yazma bir işlem olarak sırayla saklanır; okurken gerçek verinin üstüne sırayla uygulanır.
  const ANAHTAR = {
    model_atama: ['model_id', 'parametre_kod'],
    proje_atama: ['project_id', 'parametre_kod'],
    projeler: ['id'],
    kf_forms: ['id'],
    kx_ayarlar: ['anahtar'],
    kalite_parametreleri: ['kod'],
    kf_form_izleri: ['form_id'],
    kf_form_yedekleri: ['id']
  };
  let _db = null, _ops = null, _surum = 0;
  function db() {
    return _db || (_db = new Promise((res, rej) => {
      const r = indexedDB.open('kx_test_yerel', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('ops', { keyPath: 'seq', autoIncrement: true });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
  }
  function islemler() {
    return _ops || (_ops = db().then(d => new Promise((res, rej) => {
      const q = d.transaction('ops').objectStore('ops').getAll();
      q.onsuccess = () => res(q.result || []);
      q.onerror = () => rej(q.error);
    })));
  }
  async function islemEkle(op) {
    const list = await islemler();
    const d = await db();
    op.seq = await new Promise((res, rej) => {
      const q = d.transaction('ops', 'readwrite').objectStore('ops').add(op);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
    list.push(op);
    _surum++;
  }

  // ── PostgREST sorgu yardımcıları ────────────────────────────────────────
  const OZEL = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
  function inListe(s) {
    s = s.trim();
    if (s[0] === '(') s = s.slice(1);
    if (s.endsWith(')')) s = s.slice(0, -1);
    const out = [];
    let i = 0;
    while (i < s.length) {
      if (s[i] === '"') {
        let j = i + 1, t = '';
        while (j < s.length && s[j] !== '"') {
          if (s[j] === '\\' && j + 1 < s.length) { t += s[j + 1]; j += 2; } else t += s[j++];
        }
        out.push(t);
        i = j + 1;
        while (i < s.length && s[i] !== ',') i++;
        i++;
      } else {
        let j = s.indexOf(',', i);
        if (j < 0) j = s.length;
        out.push(s.slice(i, j).trim());
        i = j + 1;
      }
    }
    return out;
  }
  function filtreler(sp) {
    const f = [];
    sp.forEach((v, k) => {
      if (OZEL.has(k)) return;
      const m = /^(not\.)?(eq|neq|gt|gte|lt|lte|in|is|like|ilike)\.([\s\S]*)$/.exec(v);
      if (!m) { f.push({ k, op: '?' }); return; }
      f.push({ k, not: !!m[1], op: m[2], v: m[2] === 'in' ? inListe(m[3]) : m[3] });
    });
    return f;
  }
  function kars(a, b) {
    if (typeof a === 'number' && b !== '' && !isNaN(Number(b))) return a - Number(b);
    a = String(a); b = String(b);
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function uyar(row, f) {
    for (const c of f) {
      const rv = row[c.k];
      let ok;
      switch (c.op) {
        case 'eq': ok = rv != null && String(rv) === c.v; break;
        case 'neq': ok = rv != null && String(rv) !== c.v; break;
        case 'in': ok = rv != null && c.v.includes(String(rv)); break;
        case 'is': ok = c.v === 'null' ? rv == null : c.v === 'true' ? rv === true : c.v === 'false' ? rv === false : false; break;
        case 'gt': case 'gte': case 'lt': case 'lte': {
          if (rv == null) { ok = false; break; }
          const d = kars(rv, c.v);
          ok = c.op === 'gt' ? d > 0 : c.op === 'gte' ? d >= 0 : c.op === 'lt' ? d < 0 : d <= 0;
          break;
        }
        case 'like': case 'ilike': {
          const re = new RegExp('^' + c.v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*') + '$', c.op === 'ilike' ? 'i' : '');
          ok = rv != null && re.test(String(rv));
          break;
        }
        default: ok = false; // bilinmeyen filtre: hiçbir satıra uymaz (temkinli)
      }
      if (c.not) ok = !ok;
      if (!ok) return false;
    }
    return true;
  }
  function sirala(rows, order) {
    const keys = order.split(',').map(p => {
      const [c, ...m] = p.trim().split('.');
      const desc = m.includes('desc');
      return { c, desc, nf: m.includes('nullsfirst') ? true : m.includes('nullslast') ? false : desc };
    });
    return rows.map((r, i) => [r, i]).sort((A, B) => {
      for (const k of keys) {
        const a = A[0][k.c], b = B[0][k.c];
        if (a == null || b == null) {
          if (a == null && b == null) continue;
          return (a == null) === k.nf ? -1 : 1;
        }
        const d = (typeof a === 'number' && typeof b === 'number') ? a - b : (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
        if (d) return k.desc ? -d : d;
      }
      return A[1] - B[1];
    }).map(x => x[0]);
  }
  function sec(row, select) {
    if (!select || select.trim() === '*') return row;
    const o = {};
    select.split(',').forEach(c => {
      c = c.trim();
      if (!c) return;
      const i = c.indexOf(':');
      const ad = i > 0 ? c.slice(0, i) : c, kaynak = i > 0 ? c.slice(i + 1) : c;
      o[ad] = row[kaynak] === undefined ? null : row[kaynak];
    });
    return o;
  }
  function anahtar(row, cols) { return cols.map(c => String(row[c] ?? '')).join('\u0001'); }
  function uygula(remote, ops) {
    let rows = remote.slice();
    let idx = null, idxCols = '';
    const numId = rows.length && typeof rows[0].id === 'number';
    let sonId = numId ? rows.reduce((m, r) => Math.max(m, r.id || 0), 0) : 0;
    for (const op of ops) {
      if (op.k === 'u') {
        if (!idx || idxCols !== op.key.join()) {
          idx = new Map(rows.map((r, i) => [anahtar(r, op.key), i]));
          idxCols = op.key.join();
        }
        for (const row of op.rows) {
          const k = anahtar(row, op.key);
          const i = idx.get(k);
          if (i !== undefined) rows[i] = Object.assign({}, rows[i], row);
          else {
            const yeni = Object.assign({}, row);
            if (numId && yeni.id === undefined) yeni.id = ++sonId;
            idx.set(k, rows.length);
            rows.push(yeni);
          }
        }
      } else if (op.k === 'd') {
        rows = rows.filter(r => !uyar(r, op.f));
        idx = null;
      } else if (op.k === 'p') {
        rows = rows.map(r => uyar(r, op.f) ? Object.assign({}, r, op.set) : r);
      }
    }
    return rows;
  }

  // ── Form taşıma (v34) benzetimi ─────────────────────────────────────────
  // supabase-form-tasima.sql'in tarayıcıdaki karşılığı: kx_form_tasi / kx_form_aktar / kx_form_geri_al işlevleri
  // ve kf_forms koruması (eski kopya, model kilidi, silinmiş form izi). Sonuçlar yine yalnızca test kaydına yazılır.
  // Panelden "Form taşıma kurulumu: YOK" seçilirse Supabase'de SQL çalıştırılmamış gibi davranılır.
  const LS_TASIMA = 'kx_test_tasima_sql';
  const tasimaKurulu = () => localStorage.getItem(LS_TASIMA) !== '0';
  // ==TASIMA-CEKIRDEK-BASI== (Node eşlik testi bu bölümü okuyup gerçek SQL ile karşılaştırır)
  function tasimaCekirdegi() {
    const KUCUK = 'abcçdefgğhıijklmnoöpqrsştuüvwxyzİ', BUYUK = 'ABCÇDEFGĞHIIJKLMNOÖPQRSŞTUÜVWXYZI';
    const norm = s => Array.from(String(s == null ? '' : s).replace(/\s+/g, '')).map(c => { const i = KUCUK.indexOf(c); return i < 0 ? c : BUYUK[i]; }).join('');
    const seri = ad => String(ad == null ? '' : ad).split('-')[0].replace(/^ +| +$/g, '');
    const hata = (message, ek) => { const e = new Error(message); e.kx = Object.assign({ code: 'P0001', details: null, hint: null, message }, ek || {}); return e; };
    const zaman = ms => new Date(ms).toISOString().replace('Z', '+00:00');
    const ayniAn = (a, b) => a != null && b != null && !isNaN(Date.parse(a)) && Date.parse(a) === Date.parse(b);
    const kopya = x => x == null ? x : JSON.parse(JSON.stringify(x));
    const nesne = d => !!d && typeof d === 'object' && !Array.isArray(d);
    const gecmisAl = d => { const t = nesne(d) ? d.tasima : undefined; const g = nesne(t) ? t.gecmis : undefined; return Array.isArray(g) ? g.slice() : []; };
    const tasimaAl = d => (nesne(d) && Object.prototype.hasOwnProperty.call(d, 'tasima') ? d.tasima : undefined);
    const kanonik = v => Array.isArray(v) ? '[' + v.map(kanonik).join(',') + ']'
      : nesne(v) ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + kanonik(v[k])).join(',') + '}' : JSON.stringify(v);
    const jsonEsit = (a, b) => (a === undefined || b === undefined) ? a === b : kanonik(a) === kanonik(b);
    const gecerliVeri = d => nesne(d) && d._v != null && String(d._v) === '2' && Array.isArray(d.rows);
    const ozetAl = o => nesne(o) && JSON.stringify(o).length <= 8000 ? o : {};
    const projeMi = id => String(id == null ? '' : id).startsWith('proje:');
    const tasimaVerisi = (veri, gecmis) => { const d = Object.assign({}, veri); delete d.tasima; d.tasima = { gecmis }; return d; };
    function yedekEkle(db, formId, sebep, kayit, simdi) {
      const y = { id: ++db.sonYedekId, form_id: formId, sebep, zaman: zaman(simdi), kayit: kopya(kayit) };
      db.yedekler.push(y);
      db.degisen.yedekler.push(y);
      return y.id;
    }
    function formYaz(db, row) { db.forms.set(row.id, row); db.degisen.forms.set(row.id, row); }
    function izYaz(db, iz) { db.izler.set(iz.form_id, iz); db.degisen.izler.set(iz.form_id, iz); }
    function izSil(db, id) { db.izler.delete(id); db.degisen.izler.set(id, null); }
    // kf_forms_silme_izi (AFTER DELETE)
    function silmeIzi(db, eski, islem, hedef, simdi, tasimaIci) {
      izYaz(db, { form_id: eski.id, islem: islem || 'silindi', hedef_id: hedef || null, zaman: zaman(simdi) });
      if (!tasimaIci) yedekEkle(db, eski.id, 'silindi', eski, simdi);
    }
    // kf_forms_koruma (BEFORE INSERT OR UPDATE) — uygulamanın normal kaydı (PostgREST upsert)
    function koruma(db, yeni) {
      const eski = db.forms.get(yeni.id);
      if (!eski) {
        const iz = db.izler.get(yeni.id);
        if (iz) {
          throw hata('KX_SILINMIS_FORM', {
            details: JSON.stringify({ islem: iz.islem, hedef_id: iz.hedef_id == null ? null : iz.hedef_id, zaman: iz.zaman }),
            hint: 'Bu form silinmiş ya da başka bir forma aktarılmış; eski bir kopyadan geri yüklenemez.'
          });
        }
        return;
      }
      const son = Object.assign({}, eski, yeni); // ON CONFLICT DO UPDATE: gönderilen sütunlar değişir
      if ((son.model_id == null ? null : son.model_id) !== (eski.model_id == null ? null : eski.model_id)) {
        throw hata('KX_MODEL_KILITLI', { hint: 'Formun modeli yalnızca "Formu taşı" ile değiştirilebilir.' });
      }
      if (!jsonEsit(tasimaAl(son.data), tasimaAl(eski.data))) {
        throw hata('KX_ESKI_KOPYA', { hint: 'Bu form başka bir cihazda taşınmış ya da aktarılmış; taşımadan önceki eski kopya üstüne yazılamaz.' });
      }
    }
    function tasi(db, a, simdi) {
      const f = db.forms.get(a.p_id);
      if (!f) throw hata('KX_FORM_YOK');
      if (!ayniAn(f.updated_at, a.p_beklenen)) throw hata('KX_FORM_DEGISTI');
      if (!a.p_model_id || !a.p_model_label || projeMi(f.model_id) || projeMi(a.p_model_id)) throw hata('KX_GECERSIZ');
      if (a.p_model_id === f.model_id) throw hata('KX_AYNI_MODEL');
      if (!gecerliVeri(a.p_data)) throw hata('KX_GECERSIZ');
      if (norm(a.p_onay) !== norm(seri(f.name) + ' ' + a.p_model_label)) throw hata('KX_ONAY');
      const kisa = String(a.p_ad == null ? '' : a.p_ad).replace(/^ +| +$/g, '');
      const ad = kisa ? kisa : f.name;
      const yedek = yedekEkle(db, f.id, 'tasima', f, simdi);
      const giris = {
        tur: 'model', zaman: zaman(simdi), yedek,
        once_model_id: f.model_id == null ? null : f.model_id, once_model: f.model_label == null ? null : f.model_label, once_ad: f.name == null ? null : f.name,
        model_id: a.p_model_id, model: a.p_model_label, ad, ozet: ozetAl(a.p_ozet)
      };
      const yeni = Object.assign({}, f, { model_id: a.p_model_id, model_label: a.p_model_label, name: ad, data: tasimaVerisi(a.p_data, gecmisAl(f.data).concat([giris])), updated_at: zaman(simdi) });
      formYaz(db, yeni);
      return kopya(yeni);
    }
    function aktar(db, a, simdi) {
      if (a.p_kaynak == null || a.p_hedef == null || a.p_kaynak === a.p_hedef) throw hata('KX_GECERSIZ');
      const k = db.forms.get(a.p_kaynak), h = db.forms.get(a.p_hedef);
      if (!k || !h) throw hata('KX_FORM_YOK');
      if (!ayniAn(k.updated_at, a.p_kaynak_beklenen) || !ayniAn(h.updated_at, a.p_hedef_beklenen)) throw hata('KX_FORM_DEGISTI');
      if (projeMi(k.model_id) || projeMi(h.model_id)) throw hata('KX_GECERSIZ');
      if (!gecerliVeri(a.p_data)) throw hata('KX_GECERSIZ');
      const beklenen = h.model_label == null ? '' : seri(k.name) + ' ' + h.model_label;
      if (norm(a.p_onay) !== norm(beklenen)) throw hata('KX_ONAY');
      const yk = yedekEkle(db, k.id, 'aktarma_kaynak', k, simdi);
      const yh = yedekEkle(db, h.id, 'aktarma_hedef', h, simdi);
      const giris = {
        tur: 'aktarma', zaman: zaman(simdi), yedek: yh, kaynak_yedek: yk,
        kaynak_id: k.id, kaynak_ad: k.name == null ? null : k.name, kaynak_model_id: k.model_id == null ? null : k.model_id, kaynak_model: k.model_label == null ? null : k.model_label,
        ozet: ozetAl(a.p_ozet)
      };
      const yeni = Object.assign({}, h, { data: tasimaVerisi(a.p_data, gecmisAl(h.data).concat([giris])), updated_at: zaman(simdi) });
      formYaz(db, yeni);
      db.forms.delete(k.id);
      db.degisen.forms.set(k.id, null);
      silmeIzi(db, k, 'aktarildi', h.id, simdi, true);
      return kopya(yeni);
    }
    function geriAl(db, a, simdi) {
      const f = db.forms.get(a.p_id);
      if (!f) throw hata('KX_FORM_YOK');
      if (!ayniAn(f.updated_at, a.p_beklenen)) throw hata('KX_FORM_DEGISTI');
      const g = gecmisAl(f.data);
      if (!g.length) throw hata('KX_GECMIS_YOK');
      const giris = g[g.length - 1];
      if (!ayniAn(f.updated_at, nesne(giris) ? giris.zaman : null)) throw hata('KX_SONRADAN_DEGISTI');
      if (norm(a.p_onay) !== norm(seri(f.name) + ' GERİ AL')) throw hata('KX_ONAY');
      const once = db.yedekler.find(y => String(y.id) === String(giris.yedek) && y.form_id === f.id);
      if (!once) throw hata('KX_YEDEK_YOK');
      let kaynak = null;
      if (giris.tur === 'aktarma') {
        const ky = db.yedekler.find(y => String(y.id) === String(giris.kaynak_yedek) && y.form_id === giris.kaynak_id);
        if (!ky) throw hata('KX_YEDEK_YOK');
        if (db.forms.has(ky.kayit.id)) throw hata('KX_GECERSIZ');
        kaynak = ky.kayit;
      }
      yedekEkle(db, f.id, 'geri_al', f, simdi);
      const r = once.kayit;
      const yeni = Object.assign({}, f, { name: r.name, model_id: r.model_id, model_label: r.model_label, saved_at: r.saved_at, data: kopya(r.data), updated_at: zaman(simdi) });
      formYaz(db, yeni);
      let k = null;
      if (kaynak) {
        izSil(db, kaynak.id);
        k = Object.assign(kopya(kaynak), { updated_at: zaman(simdi) });
        formYaz(db, k);
      }
      return { form: kopya(yeni), kaynak: k ? kopya(k) : null };
    }
    return { norm, seri, gecmisAl, koruma, silmeIzi, tasi, aktar, geriAl };
  }
  // ==TASIMA-CEKIRDEK-SONU==
  function tasimaYeniDb(forms, izler, yedekler) {
    return {
      forms: new Map(forms.map(r => [r.id, r])), izler: new Map(izler.map(r => [r.form_id, r])), yedekler: yedekler.slice(),
      sonYedekId: yedekler.reduce((m, y) => Math.max(m, Number(y.id) || 0), 0),
      degisen: { forms: new Map(), izler: new Map(), yedekler: [] }
    };
  }
  // Test kaydıyla birleşmiş tablo (Supabase'de tablo yoksa ya da okunamıyorsa yalnızca test kaydı)
  async function tabloOku(origin, h, tablo) {
    const ops = (await islemler()).filter(o => o.t === tablo);
    let remote = [];
    try { remote = await hepsiniOku(origin + '/rest/v1/' + tablo + '?select=*', new Headers(h)); }
    catch (e) { if (!(e.yanit && e.yanit.status >= 400 && e.yanit.status < 500)) throw e; }
    return uygula(remote, ops);
  }
  async function formlariOku(origin, h, ids) {
    ids = [...new Set(ids.filter(x => x != null && x !== '').map(String))];
    if (!ids.length) return [];
    const ops = (await islemler()).filter(o => o.t === 'kf_forms');
    const liste = encodeURIComponent('(' + ids.map(v => '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',') + ')');
    let remote;
    try { remote = await hepsiniOku(origin + '/rest/v1/kf_forms?select=*&id=in.' + liste, new Headers(h)); }
    catch (e) { if (e.yanit) throw new Error('kf_forms okunamadı (' + e.yanit.status + ')'); throw e; }
    const set = new Set(ids);
    return uygula(remote, ops).filter(r => set.has(String(r.id)));
  }
  async function tasimaDb(origin, h, ids) {
    return tasimaYeniDb(await formlariOku(origin, h, ids), await tabloOku(origin, h, 'kf_form_izleri'), await tabloOku(origin, h, 'kf_form_yedekleri'));
  }
  async function tasimaKaydet(db) {
    const esit = (k, v) => [{ k, not: false, op: 'eq', v: String(v) }];
    for (const [id, row] of db.degisen.forms) await islemEkle(row ? { k: 'u', t: 'kf_forms', rows: [row], key: ['id'] } : { k: 'd', t: 'kf_forms', f: esit('id', id) });
    for (const [id, row] of db.degisen.izler) await islemEkle(row ? { k: 'u', t: 'kf_form_izleri', rows: [row], key: ['form_id'] } : { k: 'd', t: 'kf_form_izleri', f: esit('form_id', id) });
    for (const y of db.degisen.yedekler) await islemEkle({ k: 'u', t: 'kf_form_yedekleri', rows: [y], key: ['id'] });
  }
  const TASIMA_ISLEVLERI = ['kx_form_tasi', 'kx_form_aktar', 'kx_form_geri_al'];
  async function rpcYaz(url, fn, input, init) {
    let veri = {};
    try { veri = JSON.parse((init && init.body) || '{}') || {}; } catch (e) { veri = {}; }
    if (fn === 'kx_is_editor') return json(200, duzenleyici);
    if (!tasimaKurulu() || !TASIMA_ISLEVLERI.includes(fn)) {
      tut('POST', 'işlev ' + fn + ' (kurulu değil)', 0);
      return json(404, {
        code: 'PGRST202', hint: null,
        details: 'Searched for the function public.' + fn + ' with parameters, but no matches were found in the schema cache.',
        message: 'Could not find the function public.' + fn + ' in the schema cache'
      });
    }
    const h = okumaBasligi(input, init);
    const C = tasimaCekirdegi();
    let db = await tasimaDb(url.origin, h, fn === 'kx_form_aktar' ? [veri.p_kaynak, veri.p_hedef] : [veri.p_id]);
    if (fn === 'kx_form_geri_al') {
      // Aktarma geri alınıyorsa kaynak formun durumu da gerekir
      const f = db.forms.get(veri.p_id), g = f ? C.gecmisAl(f.data) : [], son = g[g.length - 1];
      if (son && son.tur === 'aktarma' && son.kaynak_id) db = await tasimaDb(url.origin, h, [veri.p_id, son.kaynak_id]);
    }
    const simdi = Date.now();
    try {
      const sonuc = fn === 'kx_form_tasi' ? C.tasi(db, veri, simdi) : fn === 'kx_form_aktar' ? C.aktar(db, veri, simdi) : C.geriAl(db, veri, simdi);
      await tasimaKaydet(db);
      tut('POST', 'işlev ' + fn, 0);
      return json(200, sonuc);
    } catch (e) {
      if (!e.kx) throw e;
      tut('POST', 'işlev ' + fn + ' — reddedildi: ' + e.kx.message, 0);
      return json(400, e.kx);
    }
  }

  // ── İstek başlıkları ─────────────────────────────────────────────────────
  function basliklar(input, init) {
    const h = new Headers(input instanceof Request ? input.headers : undefined);
    if (init && init.headers) new Headers(init.headers).forEach((v, k) => h.set(k, v));
    return h;
  }
  // Sahte jeton gerçek sunucuya gitmez: okumalar herkese açık anahtarla yapılır.
  function okumaBasligi(input, init) {
    const h = basliklar(input, init);
    if ((h.get('Authorization') || '').indexOf(SAHTE_JETON) >= 0) h.set('Authorization', 'Bearer ' + (h.get('apikey') || ''));
    return h;
  }
  function json(status, veri) {
    return new Response(JSON.stringify(veri), { status, headers: { 'Content-Type': 'application/json' } });
  }

  // ── Okuma: test kaydı varsa gerçek verinin üstüne uygula ─────────────────
  const _onbellek = new Map();
  async function hepsiniOku(url, h) {
    const out = [];
    for (let off = 0; ; off += 1000) {
      h.set('Range', off + '-' + (off + 999));
      h.set('Range-Unit', 'items');
      const r = await __kxTestOku(url, { method: 'GET', headers: h }, duzenleyici);
      if (!r.ok) { const e = new Error('okuma'); e.yanit = r; throw e; }
      const c = await r.json();
      out.push(...c);
      if (c.length < 1000) break;
    }
    return out;
  }
  async function birlesikOku(url, input, init, tablo) {
    const ops = (await islemler()).filter(o => o.t === tablo);
    if (!ops.length) return __kxTestOku(url.href, Object.assign({}, init, { headers: okumaBasligi(input, init) }), duzenleyici);
    const sp = url.searchParams;
    const anah = tablo + '?' + sp.toString();
    let tam = _onbellek.get(anah);
    if (!tam || tam.surum !== _surum || Date.now() - tam.an > 15000) {
      const q = new URLSearchParams(sp);
      q.set('select', '*');
      q.delete('limit'); q.delete('offset');
      let remote;
      try { remote = await hepsiniOku(url.origin + url.pathname + '?' + q.toString(), okumaBasligi(input, init)); }
      catch (e) { if (e.yanit) return e.yanit; throw e; }
      let rows = uygula(remote, ops).filter(r => uyar(r, filtreler(sp)));
      if (sp.get('order')) rows = sirala(rows, sp.get('order'));
      const s = sp.get('select');
      if (s) rows = rows.map(r => sec(r, s));
      tam = { an: Date.now(), surum: _surum, rows };
      _onbellek.set(anah, tam);
    }
    let bas = 0, son = tam.rows.length - 1;
    const range = basliklar(input, init).get('Range');
    const m = range && /^\s*(\d+)-(\d*)\s*$/.exec(range);
    if (m) { bas = +m[1]; if (m[2] !== '') son = Math.min(son, +m[2]); }
    if (sp.get('offset')) bas = +sp.get('offset');
    if (sp.get('limit')) son = Math.min(son, bas + (+sp.get('limit')) - 1);
    return json(200, tam.rows.slice(bas, son + 1));
  }

  // Bulut fotoğrafları test modunda gösterilmez (özel alan; gerçek giriş gerekir)
  let _yerTutucu = null;
  function yerTutucu() {
    return _yerTutucu || (_yerTutucu = new Promise(res => {
      const c = document.createElement('canvas');
      c.width = 480; c.height = 360;
      const x = c.getContext('2d');
      x.fillStyle = '#e5e7eb'; x.fillRect(0, 0, 480, 360);
      x.fillStyle = '#92400e'; x.font = '700 30px sans-serif'; x.textAlign = 'center';
      x.fillText('TEST MODU', 240, 165);
      x.font = '500 20px sans-serif'; x.fillStyle = '#374151';
      x.fillText('bulut fotoğrafı gösterilmez', 240, 205);
      c.toBlob(b => res(b), 'image/jpeg', 0.8);
    }));
  }

  // ── Yazma: durdur, test kaydına ekle, başarılı yanıt ver ────────────────
  function tut(method, ne, adet) {
    T.tutulan.push({ an: new Date(), method, ne, adet });
    if (T.tutulan.length > 300) T.tutulan.shift();
    arayuzGuncelle();
  }
  // Sunucudaki kf_forms tetikleyicileri: kayıt koruması (reddederse 400 yanıtı döner) ve silinen formun izi + yedeği
  async function kfFormsTetikleyici(url, method, op, f, input, init) {
    const h = okumaBasligi(input, init);
    const C = tasimaCekirdegi();
    if (op.k === 'u') {
      const db = await tasimaDb(url.origin, h, op.rows.map(r => r && r.id));
      try {
        op.rows.forEach(r => { C.koruma(db, r); db.forms.set(r.id, Object.assign({}, db.forms.get(r.id) || {}, r)); });
      } catch (e) {
        if (!e.kx) throw e;
        tut(method, 'kf_forms — sunucu reddetti: ' + e.kx.message, 0);
        return json(400, e.kx);
      }
      return null;
    }
    if (op.k === 'd') {
      const idF = f.find(c => c.k === 'id' && !c.not && (c.op === 'eq' || c.op === 'in'));
      if (!idF) return null;
      const db = await tasimaDb(url.origin, h, idF.op === 'in' ? idF.v : [idF.v]);
      const simdi = Date.now();
      for (const r of [...db.forms.values()]) if (uyar(r, f)) C.silmeIzi(db, r, null, null, simdi, false);
      await tasimaKaydet(db);
    }
    return null;
  }
  async function supabaseYaz(url, method, input, init) {
    const yol = url.pathname;
    if (yol.startsWith('/rest/v1/rpc/') && method === 'POST') return rpcYaz(url, decodeURIComponent(yol.slice(13).split('/')[0]), input, init);
    if (yol.startsWith('/rest/v1/')) {
      const tablo = decodeURIComponent(yol.slice(9).split('/')[0]);
      const body = init && init.body;
      let veri = null;
      if (typeof body === 'string' && body) { try { veri = JSON.parse(body); } catch (e) { /* yoksay */ } }
      const f = filtreler(url.searchParams);
      let op = null, adet = 0;
      if (method === 'POST' || method === 'PUT') {
        const rows = Array.isArray(veri) ? veri : veri ? [veri] : [];
        const oc = url.searchParams.get('on_conflict');
        op = { k: 'u', t: tablo, rows, key: oc ? oc.split(',').map(s => s.trim()) : (ANAHTAR[tablo] || ['id']) };
        adet = rows.length;
      } else if (method === 'PATCH') op = { k: 'p', t: tablo, f, set: veri || {} };
      else if (method === 'DELETE') op = { k: 'd', t: tablo, f };
      if (op && tablo === 'kf_forms' && tasimaKurulu()) {
        const red = await kfFormsTetikleyici(url, method, op, f, input, init);
        if (red) return red;
      }
      if (op) await islemEkle(op);
      tut(method, tablo, adet);
      const pref = basliklar(input, init).get('Prefer') || '';
      if (/return=representation/.test(pref)) return json(method === 'POST' ? 201 : 200, op && op.k === 'u' ? op.rows : []);
      return new Response(null, { status: method === 'POST' ? 201 : 204 });
    }
    if (yol.startsWith('/storage/v1/')) {
      tut(method, 'fotoğraf deposu', 0);
      if (method === 'DELETE') return json(200, []);
      return json(200, { Key: yol.replace(/^\/storage\/v1\/object\//, ''), Id: 'test-' + Date.now() });
    }
    tut(method, 'supabase ' + yol, 0);
    return json(400, { error: 'test modu: yazma kapalı' });
  }

  window.fetch = async function (input, init) {
    let url;
    try { url = new URL(input instanceof Request ? input.url : String(input), location.href); }
    catch (e) { return gercekFetch(input, init); }
    const method = String((init && init.method) || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (url.origin === location.origin) return gercekFetch(input, init);
    const okuma = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';

    if (/\.supabase\.co$/i.test(url.hostname)) {
      if (url.pathname.startsWith('/auth/v1/')) {
        if (okuma && (basliklar(input, init).get('Authorization') || '').indexOf(SAHTE_JETON) >= 0)
          return json(200, { email: 'test@localhost', user_metadata: { name: 'Test modu' } });
        if (!okuma) { tut(method, 'oturum', 0); return json(400, { error: 'test modu' }); }
        return gercekFetch(input, init);
      }
      if (okuma && url.pathname.startsWith('/rest/v1/')) {
        const tablo = decodeURIComponent(url.pathname.slice(9).split('/')[0]);
        return birlesikOku(url, input, init, tablo);
      }
      if (okuma && url.pathname.startsWith('/storage/v1/object/')) {
        const r = await gercekFetch(url.href, Object.assign({}, init, { headers: okumaBasligi(input, init) }));
        if (r.ok) return r;
        return new Response(await yerTutucu(), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
      }
      // Dosya listesi bir okumadır (POST olsa da)
      if (method === 'POST' && url.pathname.startsWith('/storage/v1/object/list/'))
        return gercekFetch(url.href, Object.assign({}, init, { headers: okumaBasligi(input, init) }));
      if (okuma) return gercekFetch(url.href, Object.assign({}, init, { headers: okumaBasligi(input, init) }));
      return supabaseYaz(url, method, input, init);
    }

    if (okuma) return gercekFetch(input, init);
    // Drive / Sheets / diğer dış adreslere yazma: durdur
    tut(method, url.hostname + url.pathname.replace(/\/[^/]{20,}/g, '/…'), 0);
    const kimlik = 'kx-test-' + Date.now();
    return json(200, { id: kimlik, spreadsheetId: kimlik, name: 'test', files: [] });
  };

  // ── Görünüm ─────────────────────────────────────────────────────────────
  let _pil = null, _panel = null;
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function arayuzGuncelle() {
    if (!_pil) return;
    const n = T.tutulan.length;
    const yeni = T.yeniSurum;
    _pil.innerHTML = yeni
      ? '🔄 Değişiklik var — yenile'
      : '🧪 TEST' + (n ? ' · <b>' + n + '</b> yazma tutuldu' : '');
    _pil.classList.toggle('kxt-yeni', !!yeni);
    if (_panel && _panel.style.display !== 'none') panelCiz();
  }
  function panelCiz() {
    const son = T.tutulan.slice(-25).reverse();
    _panel.innerHTML =
      '<div class="kxt-bas"><b>🧪 Test modu</b><button data-k="kapat" aria-label="Kapat">✕</button></div>' +
      '<p>Gerçek veriler yalnızca <b>okunuyor</b>. Kaydet, sil ve yükle işlemleri Supabase\'e ve Drive\'a <b>gitmiyor</b>; yalnızca bu tarayıcıda tutuluyor.</p>' +
      '<div class="kxt-satir"><span>Düzenleyici gibi kullan</span><button data-k="duz" class="' + (duzenleyici ? 'kxt-acik' : '') + '">' + (duzenleyici ? 'AÇIK' : 'KAPALI') + '</button></div>' +
      '<div class="kxt-satir"><span>Form taşıma SQL\'i Supabase\'de<br><small style="color:#6b7280">supabase-form-tasima.sql (v34)</small></span><button data-k="tasima" class="' + (tasimaKurulu() ? 'kxt-acik' : '') + '">' + (tasimaKurulu() ? 'KURULU' : 'YOK') + '</button></div>' +
      '<div class="kxt-alt">Tutulan yazma: <b>' + T.tutulan.length + '</b> (bu oturum)</div>' +
      (son.length ? '<ul>' + son.map(x => '<li><code>' + esc(x.an.toLocaleTimeString('tr-TR')) + '</code> ' + esc(x.method) + ' ' + esc(x.ne) + (x.adet ? ' · ' + x.adet + ' satır' : '') + '</li>').join('') + '</ul>' : '') +
      '<button data-k="sifirla" class="kxt-genis">Test verisini sıfırla (gerçek veriyi baştan oku)</button>' +
      '<div class="kxt-not">Bulut fotoğrafları test modunda gösterilmez. Test modunda çektiğin fotoğraflar yalnızca bu tarayıcıda kalır.</div>';
  }
  function arayuzKur() {
    const st = document.createElement('style');
    st.textContent = `
      .kxt-cerceve{position:fixed;inset:0;border:3px solid #f59e0b;pointer-events:none;z-index:2147483000}
      .kxt-pil{position:fixed;left:8px;bottom:8px;z-index:2147483001;background:#f59e0b;color:#1f2937;border:none;border-radius:999px;
        padding:4px 10px;font:600 11px/1.3 system-ui,sans-serif;box-shadow:0 2px 6px rgba(0,0,0,.25);cursor:pointer;opacity:.95}
      .kxt-pil.kxt-yeni{background:#2563eb;color:#fff;font-size:12px;padding:6px 12px}
      .kxt-panel{position:fixed;left:8px;bottom:40px;z-index:2147483002;width:min(360px,calc(100vw - 16px));max-height:70vh;overflow:auto;
        background:#fff;color:#1f2937;border:2px solid #f59e0b;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.25);padding:12px;
        font:13px/1.45 system-ui,sans-serif}
      .kxt-panel p{margin:6px 0 10px}
      .kxt-panel ul{margin:6px 0 10px;padding-left:16px;max-height:160px;overflow:auto;font-size:12px}
      .kxt-panel code{color:#6b7280}
      .kxt-bas{display:flex;justify-content:space-between;align-items:center;font-size:14px}
      .kxt-bas button{border:none;background:none;font-size:16px;cursor:pointer;padding:2px 6px}
      .kxt-satir{display:flex;justify-content:space-between;align-items:center;margin:8px 0}
      .kxt-satir button{border:1px solid #d1d5db;background:#f3f4f6;border-radius:8px;padding:4px 10px;font-weight:700;cursor:pointer}
      .kxt-satir button.kxt-acik{background:#16a34a;border-color:#16a34a;color:#fff}
      .kxt-genis{width:100%;margin-top:6px;border:1px solid #f59e0b;background:#fffbeb;border-radius:8px;padding:8px;font-weight:600;cursor:pointer}
      .kxt-alt{font-size:12px;color:#374151}
      .kxt-not{margin-top:8px;font-size:11px;color:#6b7280}`;
    document.head.appendChild(st);
    const c = document.createElement('div');
    c.className = 'kxt-cerceve';
    document.body.appendChild(c);
    _pil = document.createElement('button');
    _pil.className = 'kxt-pil';
    _pil.type = 'button';
    _pil.onclick = () => {
      if (T.yeniSurum) { location.reload(); return; }
      const ac = _panel.style.display === 'none';
      _panel.style.display = ac ? '' : 'none';
      if (ac) panelCiz();
    };
    document.body.appendChild(_pil);
    _panel = document.createElement('div');
    _panel.className = 'kxt-panel';
    _panel.style.display = 'none';
    _panel.onclick = e => {
      const k = e.target.closest('button') && e.target.closest('button').dataset.k;
      if (k === 'kapat') _panel.style.display = 'none';
      else if (k === 'duz') { localStorage.setItem(LS_DUZ, duzenleyici ? '0' : '1'); location.reload(); }
      else if (k === 'tasima') { localStorage.setItem(LS_TASIMA, tasimaKurulu() ? '0' : '1'); panelCiz(); }
      else if (k === 'sifirla') {
        if (confirm('Bu tarayıcıdaki test verisi silinecek ve gerçek veriler baştan okunacak. Gerçek veritabanı etkilenmez.')) location.href = '/__test/sifirla';
      }
    };
    document.body.appendChild(_panel);
    arayuzGuncelle();
    document.title = '🧪 ' + document.title;
  }

  document.addEventListener('DOMContentLoaded', () => {
    // Gerçek Google girişi yerel adreste çalışmaz: giriş/çıkış düğmeleri test modunda düzenleyici benzetimini açıp kapatır.
    if (typeof window.authLoginWithGoogle === 'function') {
      window.authLoginWithGoogle = () => { localStorage.setItem(LS_DUZ, '1'); location.reload(); };
    }
    if (typeof window.authSignOut === 'function') {
      const cikis = window.authSignOut;
      window.authSignOut = function () { localStorage.setItem(LS_DUZ, '0'); return cikis.apply(this, arguments); };
    }
    arayuzKur();
  });

  // kalite.html değişince "yenile" uyarısı
  async function surumBak() {
    if (document.hidden) return;
    try {
      const r = await gercekFetch('/__test/surum', { cache: 'no-store' });
      const j = await r.json();
      if (T.surum === null) T.surum = j.m;
      else if (j.m !== T.surum && !T.yeniSurum) { T.yeniSurum = true; arayuzGuncelle(); }
    } catch (e) { /* sunucu kapalı olabilir */ }
  }
  surumBak();
  setInterval(surumBak, 4000);
})();
