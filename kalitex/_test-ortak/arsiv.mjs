// KaliteX TEST MODU (dört uygulama) — formların bilgisayardaki arşiv kopyası
//
// supabase-okuma-kapat.sql çalıştırıldıktan sonra formlar girişsiz okunamaz; test modundaki giriş ise taklittir. Supabase
// okumayı reddedince test sayfası (arsiv-istemci.js) aynı sorguyu buraya sorar, yanıt docx-veri deposundaki günlük
// arşivden verilir: DolfinX/docx-veri/kalitex/veri/formlar (GitHub'dan en son alındığı günün formları). Yalnızca okunur.
// Formlarda kişi adı vardır: yanıt yalnızca bu bilgisayara ve açılışta yazılan telefon adresiyle giren cihaza verilir.

import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const ARSIV = process.env.KX_TEST_ARSIV || path.resolve(BURASI, '../../../docx-veri/kalitex/veri/formlar');

/** Telefon adresinin sonundaki anahtar (?test=…); her açılışta yenidir */
export const ANAHTAR = Array.from({ length: 5 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');

const formlar = () => fs.readdirSync(ARSIV).filter((d) => d.endsWith('.json')).map((d) => JSON.parse(fs.readFileSync(path.join(ARSIV, d), 'utf8')));
// Arşivde olmayan tablolar. kx_ayarlar: bir kez yapılan atama geçişleri yapılmış görünür, uygulama yeniden denemez
const BOS = {
  kx_ayarlar: ['kbn_gecis', 'mst_eco_02', 'risk_analizi_maddeleri'].map((anahtar) => ({ anahtar, deger: {} })),
  projeler: [], proje_atama: [], ekip_ayarlar: [],
};

/** PostgREST sorgusunun uygulamaların kullandığı kadarı: select, order, limit, offset, Range, eq ve in süzgeçleri */
export function sorgula(satirlar, q, range) {
  let s = [...satirlar];
  for (const [k, v] of q) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    const ic = /^in\.\((.*)\)$/s.exec(v);
    const degerler = ic ? (ic[1].match(/"(?:\\.|[^"\\])*"|[^,"]+/g) || []).map((x) => x.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1')) : [v.replace(/^eq\./, '')];
    s = s.filter((r) => degerler.includes(String(r[k])));
  }
  const sira = (q.get('order') || '').split(',').filter(Boolean).map((x) => x.split('.'));
  s.sort((a, b) => {
    for (const [k, yon] of sira) {
      const x = String(a[k] ?? ''), y = String(b[k] ?? '');
      if (x !== y) return (x < y ? -1 : 1) * (yon === 'desc' ? -1 : 1);
    }
    return 0;
  });
  const r = /^(\d+)-(\d+)$/.exec(range || '');
  const bas = r ? +r[1] : +(q.get('offset') || 0), son = r ? +r[2] + 1 : bas + +(q.get('limit') || 1000);
  const sutunlar = (q.get('select') || '*').split(',');
  return s.slice(bas, son).map((x) => (sutunlar[0] === '*' ? x : Object.fromEntries(sutunlar.map((k) => [k, x[k] ?? null]))));
}

/** Tablonun arşivdeki satırları; tanınmıyorsa ya da docx-veri bu bilgisayarda yoksa null (DOCX'in test modu da bunu okur) */
export function arsivTablosu(ad) {
  if (Object.hasOwn(BOS, ad)) return BOS[ad];
  try { return ad === 'kf_forms' ? formlar() : null; } catch { return null; }
}

/** Test sunucusu her istekte önce bunu çağırır; istek burada yanıtlandıysa true döner */
export function arsivIstegi(req, res, u) {
  const yanit = (kod, tur, govde) => {
    res.writeHead(kod, { 'Content-Type': tur + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(govde);
    return true;
  };
  const cerez = 'kxt' + req.socket.localPort + '=' + ANAHTAR;
  if (u.searchParams.get('test') === ANAHTAR) res.setHeader('Set-Cookie', cerez + '; Path=/; HttpOnly; SameSite=Strict');
  if (u.pathname === '/__test/arsiv.js') return yanit(200, 'text/javascript', fs.readFileSync(path.join(BURASI, 'arsiv-istemci.js')));
  const m = /^\/__test\/arsiv\/(\w+)$/.exec(u.pathname);
  if (!m) return false;
  // Bu bilgisayar: adres çubuğundaki ad da yerel olmalı (başka bir site, adını bu bilgisayara yönlendirip okuyamasın)
  const yerel = /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/.test(req.socket.remoteAddress || '') && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
  if (!yerel && !(req.headers.cookie || '').split('; ').includes(cerez)) {
    return yanit(403, 'text/plain', 'Formları telefonda görmek için test penceresinde yazan "Telefonda" adresini sonundaki ?test=… ile birlikte açın.');
  }
  const satirlar = arsivTablosu(m[1]);
  if (!satirlar) return yanit(404, 'text/plain', m[1] === 'kf_forms' ? 'Formlar görünmüyor: girişsiz okunamıyor ve docx-veri klasörü bulunamadı (docx klasörünün yanında olmalı).' : '');
  return yanit(200, 'application/json', JSON.stringify(sorgula(satirlar, u.searchParams, req.headers.range)));
}
