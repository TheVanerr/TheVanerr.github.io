/* DOCX ana ekranının çekirdeği (iş masası): makine × belge tablosu, makinede kalan işler, belgenin son değişikliği, arama
   ve uyarılar. Tarayıcıya bağlı değildir; Node testi aynı kodu çalıştırır (araclar/masa-test.js). Ekran: kabuk/masa.js
   Girdi makine sayfasının makineleridir (kabuk/makine-cekirdek.js > topla); burada hiçbir şey okunmaz, yazılmaz.
   Belgenin durumu (en ağırı gösterilir):
     gonderilmedi: değişiklik yalnız bu bilgisayarda · degisti: onaydan sonra değişti · onaysiz: PDF'i var, onaylanmadı ·
     var: onaylanmayan tür (makine kodları) ya da onay kayıtları okunamadı · belirsiz: onaylı, kaynağı şimdi okunamıyor ·
     onayli: onaydan beri değişmedi */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./makine-cekirdek.js'));
  else root.DocxMasaCekirdek = factory(root.DocxMakineCekirdek);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const SURUM = 1; // saklanan tablonun biçimi (kabuk/masa.js, localStorage docx_masa): alanlar değişirse artırılır
  const GUN = 86400000;
  const EN_MAKINE = 10; // tabloda en çok bu kadar makine (son değişen önce)
  const EN_SON = 12; // son açılan belgelerde en çok
  const EN_SONUC = 40; // aramada en çok
  const UYARI_GUN = 14; // GitHub anahtarının bitişine bu kadar gün kala uyarılır (kabuk/anahtar.js ile aynı)

  const tek = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  /* ─── Belgenin son değişikliği: depodaki son kaydı (commit) ──
     Uygulamanın bu cihazdaki kopyası indirdiği dosyaya indirme anını yazar, R&AX'in hiç zamanı yoktur: gerçek zaman
     depodadır. Kayıt belgenin dosya kimlikleriyle saklanır, dosyalar değişmedikçe yeniden sorulmaz. */

  /** Metnin kısa özeti (53 bit): yalnız önbellek imzası için */
  function kisaOzet(metin) {
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let i = 0; i < metin.length; i += 1) {
      const c = metin.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  const depodakiler = (b) => (b.dosyalar || []).filter((f) => f.sha);

  /** Belgenin depodaki yolu, uygulamanın veri klasörüne göre (tek dosyaysa dosya, çoksa ortak klasörü); depoda değilse '' */
  function degisimYolu(b) {
    const yollar = depodakiler(b).map((f) => f.yol);
    if (!yollar.length) return '';
    if (yollar.length === 1) return yollar[0].replace(/\/$/, '');
    let ortak = null;
    for (const y of yollar) {
      const p = y.split('/').slice(0, -1);
      if (!ortak) { ortak = p; continue; }
      let i = 0;
      while (i < ortak.length && i < p.length && ortak[i] === p[i]) i += 1;
      ortak = ortak.slice(0, i);
    }
    return ortak.join('/');
  }

  /** Belgenin dosya kimliklerinin imzası: aynıysa saklanan zaman geçerlidir; depoda değilse '' */
  function degisimImzasi(b) {
    const d = depodakiler(b);
    if (!d.length) return '';
    return d.length === 1 ? d[0].sha.slice(0, 16) : kisaOzet(d.map((f) => `${f.yol}:${f.sha}`).sort().join('|'));
  }

  const UYGULAMA_ONEKI = /^(?:docx|bomx|ppx|rax|electricx|layoutx|warrantyx|documentx|softwarex|kalitex)\s*:\s*/i;
  /** Commit mesajı → ekrandaki kısa yazı. Uygulamaların kendiliğinden yazdığı "Kayıt: x.json ve 3 dosya" bilgi taşımaz: ''.
      Uygulama öneki ve makinenin seri numarası atılır (ikisi de satırda zaten yazar) */
  function mesajTemizle(mesaj, seri) {
    let s = tek(String(mesaj == null ? '' : mesaj).split('\n')[0]);
    if (!s || /^kay[ıi]t\s*:/i.test(s)) return '';
    s = s.replace(UYGULAMA_ONEKI, '');
    if (seri) s = s.replace(new RegExp(`(^|\\s)${String(seri).replace(/\D/g, '')}(?=[\\s:]|$)\\s*:?`), '$1');
    s = tek(s);
    if (s.length > 160) s = `${s.slice(0, 157).trimEnd()}…`;
    return s ? s[0].toLocaleUpperCase('tr-TR') + s.slice(1) : '';
  }

  /** Belgenin son değişikliği. depoda: { zaman, mesaj } (son commit) ya da null.
      Bu cihazda gönderilmemiş değişiklik varsa onun zamanı; yoksa depodaki; o da bilinmiyorsa bu cihazdaki kopyanın zamanı */
  function sonDegisim(b, depoda) {
    if ((b.bekliyor || b.klasorde === 'yeni') && b.zaman) return { zaman: b.zaman, mesaj: '' };
    if (depoda && depoda.zaman) return { zaman: depoda.zaman, mesaj: depoda.mesaj || '' };
    return { zaman: b.zaman || 0, mesaj: '' };
  }

  /* ─── Tarih yazımı ─────────────────────────────────────── */

  const AYLAR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const iki = (n) => String(n).padStart(2, '0');
  /** 'bugün 14:43' · 'dün 09:10' · '17 Ara' · '17 Ara 2025' (başka yıl) */
  function tarihKisa(ms, simdi) {
    if (!ms) return '';
    const d = new Date(ms);
    const s = new Date(simdi === undefined ? Date.now() : simdi);
    const gun = (x) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / GUN;
    const fark = gun(s) - gun(d);
    if (fark === 0) return `bugün ${iki(d.getHours())}:${iki(d.getMinutes())}`;
    if (fark === 1) return `dün ${iki(d.getHours())}:${iki(d.getMinutes())}`;
    const yazi = `${d.getDate()} ${AYLAR[d.getMonth()]}`;
    return d.getFullYear() === s.getFullYear() ? yazi : `${yazi} ${d.getFullYear()}`;
  }

  /* ─── Tablo ────────────────────────────────────────────── */

  const AGIRLIK = { gonderilmedi: 5, degisti: 4, onaysiz: 3, var: 2, belirsiz: 1, onayli: 0 };
  const DURUM_ADI = {
    gonderilmedi: 'gönderilmedi (değişiklik yalnız bu bilgisayarda)',
    degisti: 'onaydan sonra değişti',
    onaysiz: 'onaylanmadı',
    var: 'var',
    belirsiz: 'onaylı (kaynağı şu an okunamıyor)',
    onayli: 'onaylı'
  };

  /** onay: belgenin onay durumu { durum: 'yok' | 'onayli' | 'degisti' | 'bilinmiyor' } ya da null (onay kayıtları okunmadı) */
  function belgeDurumu(b, onay) {
    if (b.bekliyor || b.klasorde === 'yeni') return 'gonderilmedi';
    const t = C.TUR.get(b.tur);
    if (!t || !t.pdf || !onay) return 'var';
    return { degisti: 'degisti', onayli: 'onayli', bilinmiyor: 'belirsiz' }[onay.durum] || 'onaysiz';
  }

  /** Makinede kalan işler, önemli olan önce: [{ tur, n, metin, ipucu }]; hepsi bittiyse tek öğe 'tamam'.
      say: durum → belge sayısı · denetim: { celiski } ya da null (denetlenmedi) · siparis: doğrulanmayı bekleyen sipariş */
  function isler(say, denetim, siparis) {
    const out = [];
    const ekle = (tur, n, metin, ipucu) => { if (n) out.push({ tur, n, metin, ipucu }); };
    ekle('siparis', siparis ? 1 : 0, 'sipariş doğrulanacak', 'Sipariş sayfasından açıldı: makine sayfasında Doğrula ile teslim tarihini onaylayın');
    ekle('gonderilmedi', say.gonderilmedi, `${say.gonderilmedi} gönderilmedi`, 'Değişiklik yalnız bu bilgisayarda: uygulaması açıkken kendiliğinden gönderilir (kılavuz docx-veri klasöründen git ile)');
    ekle('degisti', say.degisti, `${say.degisti} değişti`, 'Belge onaydan sonra değişti: Drive\'daki PDF eski');
    const celiski = denetim ? denetim.celiski || 0 : 0;
    ekle('celiski', celiski, `${celiski} çelişki`, 'Belgeler birbiriyle uyuşmuyor (makine sayfası > Denetim)');
    const onayGoren = say.onayli + say.belirsiz + say.degisti;
    ekle('onaysiz', say.onaysiz, onayGoren ? `${say.onaysiz} onaysız` : 'onay yok', onayGoren ? 'PDF\'i hiç onaylanmamış belgeler' : 'Bu makinenin hiçbir belgesi onaylanıp Drive\'a gönderilmedi');
    if (!out.length && onayGoren && denetim) out.push({ tur: 'tamam', n: 0, metin: 'tamam', ipucu: 'Bütün belgeler onaylı, çelişki yok' });
    return out;
  }

  const BELGESIZ = { tur: 'belgesiz', n: 0, metin: 'belge yok', ipucu: 'Makinenin kaydı açıldı, henüz belgesi yok: makine sayfasından başlatın' };

  const bosSay = () => ({ gonderilmedi: 0, degisti: 0, onaysiz: 0, var: 0, belirsiz: 0, onayli: 0 });

  /**
   * Makinenin satırı (düz veri: JSON olarak saklanabilir).
   * bilgi: { onay(b) → { durum } | null, denetim(m) → { celiski } | null, son(b) → { zaman, mesaj } }
   * @returns { seri, model, firma, son: { zaman, tur, mesaj }, say, celiski, isler, hucreler: [{ tur, durum, n, b }] }
   *   hucreler yalnız belgesi olan türler; b: belgeyi açmaya yeten bilgi (aynı türden birden çok belge varsa null)
   *   say: durum → belge sayısı · celiski: son denetimin çelişki sayısı (denetlenmediyse null)
   */
  function satir(m, bilgi) {
    const say = bosSay();
    const hucreler = new Map();
    let son = { zaman: 0, tur: '', mesaj: '' };
    for (const b of m.belgeler) {
      const durum = belgeDurumu(b, bilgi.onay(b));
      say[durum] += 1;
      const h = hucreler.get(b.tur);
      if (!h) hucreler.set(b.tur, { tur: b.tur, durum, n: 1, b: { id: b.id, uygulama: b.uygulama, tur: b.tur, ad: b.ad, ac: b.ac } });
      else {
        h.n += 1;
        h.b = null;
        if (AGIRLIK[durum] > AGIRLIK[h.durum]) h.durum = durum;
      }
      const d = bilgi.son(b);
      if (d.zaman > son.zaman) son = { zaman: d.zaman, tur: b.tur, mesaj: mesajTemizle(d.mesaj, m.seri) };
    }
    // Yeni açılmış makine: yalnız kaydı var (kabuk/kayit.js)
    const belgesiz = !m.belgeler.length;
    if (belgesiz) son = { zaman: C.kayitZamani(m.kayit), tur: C.KAYIT.id, mesaj: '' };
    const denetim = bilgi.denetim(m);
    const siparis = !!m.kayit && m.kayit.siparis === 'bekliyor';
    return Object.assign(siparis ? { siparis } : {}, {
      seri: m.seri,
      model: m.model || '',
      firma: m.firma || '',
      son,
      say,
      celiski: denetim ? denetim.celiski || 0 : null,
      isler: belgesiz ? [...isler(say, null, siparis), BELGESIZ] : isler(say, denetim, siparis),
      hucreler: C.TURLER.filter((t) => hucreler.has(t.id)).map((t) => hucreler.get(t.id))
    });
  }

  const sonOnce = (a, b) => b.son.zaman - a.son.zaman || b.seri.localeCompare(a.seri);
  const ACIL = ['siparis', 'gonderilmedi', 'degisti']; // bu işi olan makine, eskiyse de tabloda kalır

  /**
   * Ana ekranın tablosu: son değişen `en` makine ve yarım kalmış işi olanlar. @returns { toplam, satirlar }
   * secenek: { en, onceki: önceki tablo, eksik: okunamayan uygulamalar } — okunamayan uygulamanın (internet yok, depo
   * hatası) belgeleri yok sayılmaz, önceki tablodaki durumlarıyla kalır.
   */
  function masa(makineler, bilgi, secenek) {
    const s = secenek || {};
    const satirlar = makineler.map((m) => satir(m, bilgi));
    let toplam = satirlar.length;
    if (s.onceki && s.eksik && s.eksik.length) {
      eksikleriTamamla(satirlar, s.onceki, s.eksik);
      toplam = Math.max(satirlar.length, s.onceki.toplam || 0); // önceki tabloda yalnız son makineler var, sayıları tam
    }
    satirlar.sort(sonOnce);
    return { toplam, satirlar: satirlar.filter((x, i) => i < (s.en || EN_MAKINE) || x.isler.some((y) => ACIL.includes(y.tur))) };
  }

  function eksikleriTamamla(satirlar, onceki, eksik) {
    const yeni = new Map(satirlar.map((s) => [s.seri, s]));
    for (const e of onceki.satirlar) {
      const kayip = e.hucreler.filter((h) => eksik.includes((C.TUR.get(h.tur) || {}).uygulama));
      // Yalnız kaydı olan makine, kayıtlar okunamayınca listeden düşmez
      if (!e.hucreler.length && eksik.includes(C.KAYIT.uygulama) && !yeni.has(e.seri)) satirlar.push(e);
      if (!kayip.length) continue;
      // Makinenin okunabilen belgesi kalmamış olsa da okunamayanlar durur (okunabilen uygulamadan silinen gelmez)
      const s = yeni.get(e.seri) || Object.assign({}, e, { hucreler: [], say: bosSay() });
      if (!yeni.has(e.seri)) satirlar.push(s);
      const eklenen = kayip.filter((h) => !s.hucreler.some((x) => x.tur === h.tur));
      if (!eklenen.length) continue;
      const hepsi = [...s.hucreler, ...eklenen];
      s.hucreler = C.TURLER.map((t) => hepsi.find((h) => h.tur === t.id)).filter(Boolean);
      for (const h of eklenen) s.say[h.durum] += h.n;
      if (s.celiski === null) s.celiski = e.celiski;
      s.isler = isler(s.say, s.celiski === null ? null : { celiski: s.celiski }, s.siparis);
      if (e.son.zaman > s.son.zaman && eklenen.some((h) => h.tur === e.son.tur)) s.son = e.son;
    }
  }

  /* ─── Makine listesinin süzgeçleri (kabuk/makine.js) ────── */

  const SUZGECLER = [
    { id: '', ad: 'Hepsi' },
    { id: 'siparis', ad: 'Sipariş doğrulanacak' },
    { id: 'gonderilmedi', ad: 'Gönderilmedi' },
    { id: 'degisti', ad: 'Onaydan sonra değişti' },
    { id: 'celiski', ad: 'Çelişki' },
    { id: 'onaysiz', ad: 'Onaysız belge' },
    { id: 'tamam', ad: 'Tamam' }
  ];
  /** Satır süzgece giriyor mu (makinede o iş var mı; '' hepsi) */
  const suz = (s, id) => !id || s.isler.some((i) => i.tur === id);
  /** Süzgeç → makine sayısı */
  function suzgecSayilari(satirlar) {
    const out = {};
    for (const x of SUZGECLER) if (x.id) out[x.id] = satirlar.filter((s) => suz(s, x.id)).length;
    return out;
  }

  /* ─── Belgenin geçmişi ─────────────────────────────────── */

  /** GitHub'ın commit listesi (/commits?path=…) → [{ zaman, mesaj, adres }]; mesaj '' : uygulamanın kendiliğinden kaydı.
      Aynı günün art arda gelen kendiliğinden kayıtları tek satıra iner (uygulama her düzenlemede kaydeder) */
  function gecmis(liste, seri) {
    const out = [];
    for (const x of Array.isArray(liste) ? liste : []) {
      const c = x && x.commit;
      const zaman = c ? Date.parse((c.author || c.committer || {}).date) || 0 : 0;
      if (!zaman) continue;
      const mesaj = mesajTemizle(c.message, seri);
      const onceki = out[out.length - 1];
      if (!mesaj && onceki && !onceki.mesaj && new Date(onceki.zaman).toDateString() === new Date(zaman).toDateString()) continue;
      out.push({ zaman, mesaj, adres: /^https:\/\/github\.com\//.test(x.html_url || '') ? x.html_url : '' });
    }
    return out;
  }

  /* ─── Görev metni: makinede kalan işler, Claude'a verilecek yazı ── */

  const EN_BULGU = 40;
  /**
   * Düz yazı: makine, çelişkiler (belge › yer: değer, dosya), onay ve gönderme durumu, olmayan belgeler. Yalnız ekrandaki
   * bilgiler; hiçbir şey okunmaz.
   * g: { seri, model, firma, kapsam: 'hepsi' | 'denetim', belgeler: [{ ad, durum }],
   *      bulgular: [{ seviye, baslik, aciklama, kayitlar: [{ belge, yer, deger, ayrik, dosya, satir }] }] ya da null (denetlenmedi),
   *      eksikTurler: [ad], kilavuz: { doldur, farkli, belirsiz } }
   */
  function gorevMetni(g) {
    const out = [`Makine ${[g.seri, g.model, g.firma].filter(Boolean).join(' · ')}: ${g.kapsam === 'denetim' ? 'belgeler arasındaki çelişkiler' : 'kalan işler'}.`,
      'Belgeler docx-veri deposunda; kurallar docx-veri/CLAUDE.md dosyasında.'];
    const BASLIK = { celiski: 'Çelişki', fark: 'Küçük fark', eksik: 'Eksik' };
    const bulgular = (g.bulgular || []).slice(0, EN_BULGU);
    if (bulgular.length) {
      out.push('', 'Tutarlılık denetiminin bulguları:');
      bulgular.forEach((b, i) => {
        out.push(`${i + 1}. ${BASLIK[b.seviye] || b.seviye}: ${tek(b.baslik).replace(/\.$/, '')}.${b.aciklama ? ` ${tek(b.aciklama)}` : ''}`);
        for (const k of b.kayitlar) {
          const deger = tek(k.deger);
          out.push(`   - ${[k.belge, tek(k.yer)].filter(Boolean).join(' › ')}: ${deger.length > 200 ? `${deger.slice(0, 197)}…` : deger || '—'}${k.dosya ? ` [${k.dosya}${k.satir ? `:${k.satir}` : ''}]` : ''}${k.ayrik ? ' ← uyuşmayan' : ''}`);
        }
      });
      if (g.bulgular.length > bulgular.length) out.push(`   … ve ${g.bulgular.length - bulgular.length} bulgu daha.`);
    } else if (g.bulgular) out.push('', 'Tutarlılık denetimi: çelişki yok.');
    else out.push('', 'Tutarlılık denetimi henüz yapılmadı.');
    if (g.kapsam !== 'denetim') {
      const adlar = (d) => g.belgeler.filter((b) => b.durum === d).map((b) => b.ad).join(', ');
      const satir = (yazi, liste) => { if (liste) out.push(`- ${yazi}: ${liste}`); };
      out.push('', 'Belgelerin durumu:');
      satir('Depoya gönderilmedi (değişiklik yalnız bu bilgisayarda)', adlar('gonderilmedi'));
      satir('Onaydan sonra değişti (Drive\'daki PDF eski, iş bitince makine sayfasından yeniden onaylanacak)', adlar('degisti'));
      satir('Hiç onaylanmadı', adlar('onaysiz'));
      satir('Onaylı', [adlar('onayli'), adlar('belirsiz')].filter(Boolean).join(', '));
      satir('Bu makinede olmayan belge türleri', (g.eksikTurler || []).join(', '));
      const kl = g.kilavuz || {};
      const parca = [kl.doldur && `${kl.doldur} boş değer öbür belgelerden doldurulabilir`, kl.farkli && `${kl.farkli} değer belgelerle farklı`, kl.belirsiz && `${kl.belirsiz} değerde kaynaklar tutmuyor`].filter(Boolean);
      satir('Kılavuzun DATA dosyası', parca.join(', '));
    }
    out.push('', 'Çelişkide doğru değeri, değerin sahibi olan belgeden al (docx/kabuk/denetim-cekirdek.js > SAHIPLER). Belgelerde olmayan değeri uydurma, bana sor.',
      `Bitince denetimi yeniden çalıştır: node docx/araclar/denetim.mjs ${g.seri}`);
    return out.join('\n');
  }

  /** Önceki tablodaki onay durumları (onay kayıtları okunamadığında kullanılır): Map belge kimliği → { durum } */
  function oncekiOnay(tablo) {
    const out = new Map();
    const karsilik = { onayli: 'onayli', belirsiz: 'onayli', degisti: 'degisti', onaysiz: 'yok' };
    for (const s of (tablo && tablo.satirlar) || []) {
      for (const h of s.hucreler) if (h.b && karsilik[h.durum]) out.set(h.b.id, { durum: karsilik[h.durum] });
    }
    return out;
  }

  /* ─── Son açılan belgeler ──────────────────────────────── */

  /** Açılan belge listenin başına geçer (aynı belge bir kez) */
  function sonaEkle(liste, kayit, en) {
    return [kayit, ...(Array.isArray(liste) ? liste : []).filter((x) => x && x.id && x.id !== kayit.id)].slice(0, en || EN_SON);
  }

  /* ─── Arama ────────────────────────────────────────────── */

  const HARF = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  /** Aramada karşılaştırılan yazı: küçük harf, Türkçe harfler sade, P&ID → pid, öbür işaretler boşluk */
  function sade(s) {
    return String(s == null ? '' : s).toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => HARF[c]).replace(/&/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // Belge türünün akla gelen öbür adları (ad ve kısa ad zaten aranır)
  const ES_ANLAM = {
    layout: 'yerleşim çizim', pid: 'proses akış', pnomatik: 'hava', kodlar: 'makine kodu', bom: 'ürün ağacı parça malzeme', pano: 'kutu elektrik malzeme',
    etiket: 'elektrik', sema: 'devre çizim', risk: 'ra', lvd: 'elektrik test', kilavuz: 'manual el kitabı', garanti: 'warranty', ce: 'beyan uygunluk'
  };
  const turYazisi = new Map(C.TURLER.map((t) => [t.id, ` ${sade(`${t.kisa} ${t.ad} ${ES_ANLAM[t.id] || ''}`)} `]));

  /**
   * Arama: boşlukla ayrılan her parça geçmeli. "1234567 bom" → o makinenin BOM'u; "risk" → bütün risk analizleri (son
   * değişen önce); "567" → makine ve belgeleri; "bomx" → uygulama.
   * uygulamalar: [{ id, ad, kisa, aciklama }] · sayfalar: [{ ad, aciklama, adres }] · son(b) → { zaman }
   * @returns [{ tur: 'makine' | 'belge' | 'uygulama' | 'sayfa', ... }]
   */
  function bul(makineler, metin, secenek) {
    const s = secenek || {};
    const parcalar = sade(metin).split(' ').filter(Boolean);
    if (!parcalar.length) return [];
    const zaman = (b) => (s.son ? s.son(b).zaman : b.zaman || 0) || 0;
    const out = [];
    const ekle = (puan, zamani, sira, oge) => out.push({ puan, zaman: zamani, sira, oge });

    // Uygulamalar ve sayfalar: adın başından eşleşen öne geçer, açıklamada geçen sona kalır
    for (const [tur, liste] of [['uygulama', s.uygulamalar || []], ['sayfa', s.sayfalar || []]]) {
      for (const u of liste) {
        const ad = ` ${sade(`${u.ad} ${u.kisa || ''}`)} `;
        const aciklama = ` ${sade(u.aciklama || '')} `;
        if (parcalar.every((p) => ad.includes(` ${p}`))) ekle(95, 0, 0, Object.assign({ tur }, u));
        else if (parcalar.every((p) => p.length > 2 && (ad.includes(` ${p}`) || aciklama.includes(` ${p}`)))) ekle(30, 0, 0, Object.assign({ tur }, u));
      }
    }

    const makineBul = [];
    for (const m of makineler) {
      const yazi = ` ${sade(`${m.seri} ${m.model} ${m.firma} ${m.musteri || ''}`)} `;
      // Rakam ve en az 3 harf adın içinde de aranır ("069"); kısa harf yalnız sözcük başında
      const makinede = parcalar.filter((p) => (/\d/.test(p) || p.length > 2 ? yazi.includes(p) : yazi.includes(` ${p}`)));
      const mSon = m.belgeler.reduce((n, b) => Math.max(n, zaman(b)), 0);
      const kalan = parcalar.filter((p) => !makinede.includes(p));
      if (!kalan.length) {
        const seriTam = parcalar.some((p) => p === m.seri || (/^\d{3,}$/.test(p) && m.seri.endsWith(p)));
        makineBul.push(m);
        ekle(seriTam ? 110 : 100, mSon, 0, { tur: 'makine', seri: m.seri, model: m.model || '', firma: m.firma || '', belge: m.belgeler.length });
      }
      m.belgeler.forEach((b) => {
        const tip = turYazisi.get(b.tur) || '';
        const turde = parcalar.filter((p) => tip.includes(` ${p}`));
        if (!turde.length || !parcalar.every((p) => makinede.includes(p) || turde.includes(p))) return;
        const tamAd = turde.some((p) => p === b.tur || p === sade(C.TUR.get(b.tur).kisa));
        ekle((kalan.length && makinede.length ? 105 : 80) + (tamAd ? 2 : 0), zaman(b), 0, belgeSonucu(m, b));
      });
    }
    // Arama bir-iki makineye indiyse belgeleri de listelenir (makinenin hemen altında)
    if (makineBul.length <= 2) {
      for (const m of makineBul) {
        m.belgeler.forEach((b, i) => {
          if (!out.some((x) => x.oge.tur === 'belge' && x.oge.b.id === b.id)) ekle(70, 0, i, belgeSonucu(m, b));
        });
      }
    }
    return out.sort((a, b) => b.puan - a.puan || b.zaman - a.zaman || a.sira - b.sira).slice(0, s.en || EN_SONUC).map((x) => x.oge);
  }
  const belgeSonucu = (m, b) => ({ tur: 'belge', b, seri: m.seri, model: m.model || '', firma: m.firma || '' });

  /* ─── Uyarılar: yalnız iş varken görünür ───────────────── */

  /**
   * anahtar: { var, bitis (ms ya da null) } · kaynaklar: [{ uygulama, ad, hata, klasor: 'izin' | 'var' | '' }]
   * google: 'giris' (anahtarlar Google hesabından alınabilir) | 'bekle' (hesap okunuyor) | ''
   * @returns [{ sinif: 'hata' | 'uyari' | 'bilgi', metin, dugme ('' ise yalnız yazı), eylem: 'anahtar' | 'google' | 'yenile' | 'izin', uygulama }]
   */
  function uyarilar({ anahtar, kaynaklar, simdi, google }) {
    const out = [];
    const t = simdi === undefined ? Date.now() : simdi;
    if (google === 'bekle' && (!anahtar || !anahtar.var)) {
      out.push({ sinif: 'bilgi', metin: 'Anahtarlar Google hesabınızdan alınıyor…', dugme: '', eylem: '' });
    } else if (!anahtar || !anahtar.var) {
      out.push({ sinif: 'hata', metin: 'GitHub anahtarı yok: belgeler depodan okunamıyor, değişiklikler yalnız bu tarayıcıda kalıyor.',
        dugme: google === 'giris' ? 'Google ile giriş yap' : 'Anahtarı gir', eylem: google === 'giris' ? 'google' : 'anahtar' });
    } else if (anahtar.bitis) {
      const gun = Math.ceil((anahtar.bitis - t) / GUN);
      if (gun <= 0) out.push({ sinif: 'hata', metin: 'GitHub anahtarının süresi doldu: uygulamalar depoya bağlanamıyor.', dugme: 'Yeni anahtar gir', eylem: 'anahtar' });
      else if (gun <= UYARI_GUN) out.push({ sinif: 'uyari', metin: `GitHub anahtarının süresi ${gun} gün sonra doluyor.`, dugme: 'Yeni anahtar gir', eylem: 'anahtar' });
    }
    // Aynı neden birden çok uygulamada: tek satır
    const hatalar = new Map();
    for (const k of kaynaklar || []) {
      if (!k.hata) continue;
      if (!hatalar.has(k.hata)) hatalar.set(k.hata, []);
      hatalar.get(k.hata).push(k.ad);
    }
    for (const [hata, adlar] of hatalar) {
      const anahtardan = /anahtar/i.test(hata);
      if (anahtardan && out.length) continue; // nedeni yukarıda yazıldı
      out.push({ sinif: 'uyari', metin: `Okunamadı (${adlar.join(', ')}): ${hata}. Tablo son bilinen durumu gösteriyor.`,
        dugme: anahtardan ? 'Anahtarı gir' : 'Yeniden dene', eylem: anahtardan ? 'anahtar' : 'yenile' });
    }
    for (const k of kaynaklar || []) {
      if (k.klasor !== 'izin') continue;
      out.push({ sinif: 'uyari', metin: `${k.ad} klasörü için tarayıcı izni gerekiyor: o zamana kadar kılavuzların son bilinen hâli görünür.`, dugme: 'İzin ver', eylem: 'izin', uygulama: k.uygulama });
    }
    return out;
  }

  return {
    SURUM, EN_MAKINE, EN_SON, UYARI_GUN, DURUM_ADI, kisaOzet, degisimYolu, degisimImzasi, mesajTemizle, sonDegisim, tarihKisa,
    belgeDurumu, isler, satir, masa, oncekiOnay, SUZGECLER, suz, suzgecSayilari, gecmis, gorevMetni, sonaEkle, sade, bul, uyarilar
  };
});
