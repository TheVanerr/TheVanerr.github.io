/* Testlerin küçük sahte sayfası: kabuğun pencereleri (dialog) tarayıcısız çalışır. Yalnız pencerelerin kullandığı kadarı.
   Kullanan: araclar/kayit-test.js, araclar/paket-test.js */
'use strict';

function sahteSayfa() {
  class Oge {
    constructor(tag) {
      Object.assign(this, { tagName: tag.toUpperCase(), cocuklar: [], ata: null, dinleyici: {}, ozellik: {}, dataset: {}, value: '', yazi: '', className: '', hidden: false, disabled: false, readOnly: false, type: '', id: '', open: false });
      const siniflar = () => new Set(this.className.split(/\s+/).filter(Boolean));
      const koy = (s, ekle) => { const l = siniflar(); if (ekle) l.add(s); else l.delete(s); this.className = [...l].join(' '); };
      this.classList = { add: (s) => koy(s, true), remove: (s) => koy(s, false), contains: (s) => siniflar().has(s), toggle: (s, evet = !siniflar().has(s)) => koy(s, evet) };
    }
    get selectionEnd() { return this.value.length; }
    get textContent() { return this.yazi + this.cocuklar.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
    set textContent(v) { this.yazi = String(v); this.cocuklar = []; }
    get ownerDocument() { return belge; }
    get isConnected() { let e = this; while (e.ata) e = e.ata; return e === belge.body; }
    append(...x) { for (const c of x) { if (typeof c !== 'string') c.ata = this; this.cocuklar.push(c); } }
    prepend(...x) { for (const c of x) c.ata = this; this.cocuklar.unshift(...x); }
    appendChild(c) { this.append(c); return c; }
    remove() { if (this.ata) this.ata.cocuklar = this.ata.cocuklar.filter((c) => c !== this); this.ata = null; }
    setAttribute(k, v) { this.ozellik[k] = v; }
    removeAttribute(k) { delete this.ozellik[k]; }
    addEventListener(t, f) { (this.dinleyici[t] = this.dinleyici[t] || []).push(f); }
    dispatchEvent(e) { if (!e.target) e.target = this; for (let n = this; n; n = e.bubbles ? n.ata : null) for (const f of n.dinleyici[e.type] || []) f(e); }
    click() { if (!this.disabled) this.dispatchEvent({ type: 'click', bubbles: true }); }
    hepsi() { return this.cocuklar.filter((c) => typeof c !== 'string').flatMap((c) => [c, ...c.hepsi()]); }
    querySelector(s) { return this.hepsi().find((e) => `#${e.id}` === s) || null; }
    closest() { return null; }
    focus() { /* odak denenmez */ }
    showModal() { this.open = true; }
    close() { if (this.open) { this.open = false; this.dispatchEvent({ type: 'close' }); } }
  }
  const belge = { createElement: (t) => new Oge(t), body: null, defaultView: null };
  belge.body = new Oge('body');
  return belge;
}

module.exports = { sahteSayfa };
