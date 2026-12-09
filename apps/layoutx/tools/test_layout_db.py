# -*- coding: utf-8 -*-
"""Veritabanı eşitleme testi: sahte GitHub sunucusu + iki "bilgisayar" (iki ayrı klasör).
Kullanım: python tools/test_layout_db.py   (gerçek depoya ve internete dokunmaz)"""
import os, sys, json, time, base64, hashlib, tempfile, threading, shutil, datetime, urllib.parse
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

PORT = 8799
os.environ["LAYOUTX_GITHUB_API"] = f"http://127.0.0.1:{PORT}"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import layout_db  # noqa: E402


class Fake:
    """Yalnız eşitlemenin kullandığı GitHub uç noktaları."""
    def __init__(self):
        self.blobs, self.trees, self.commits, self.head, self.n = {}, {}, {}, None, 0
        self.private = True
        self.branch = "main"                     # varsayılan dal
        self.blob_gets = self.tree_reads = 0
        self.gets = []                           # GET istekleri (yol, durum): istek sayısı denetimi
        self.fail = set()                        # bu blob kimlikleri 502 döner

    def oid(self, kind, payload):
        self.n += 1
        return hashlib.sha1(f"{kind}{self.n}{payload}".encode()).hexdigest()


F = Fake()


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def cors(self):
        """Tarayıcıdaki web kipi de bu sahte sunucuyla test edilebilsin (GitHub API de CORS'a izin verir)."""
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, X-GitHub-Api-Version")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, OPTIONS")

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def raw_reply(self, code, obj=None):
        b = json.dumps(obj).encode() if obj is not None else b""
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n).decode()) if n else {}

    def route(self):
        """/repos/<sahip>/<depo>/... -> /... (her depo adı aynı sahte depoya gider)"""
        parts = self.path.split("?")[0].split("/repos/", 1)[1].split("/")
        self.full = "/".join(parts[:2])
        return "/" + "/".join(parts[2:]) if len(parts) > 2 else ""

    def reply(self, code, obj=None):
        if self.command == "GET":
            F.gets.append((self.route(), code))
        return self.raw_reply(code, obj)

    @staticmethod
    def subtree(t):
        """Klasör ağacı (kimlik içerikten: klasör değişmezse aynı kalır)"""
        sid = hashlib.sha1(("t" + json.dumps(t, sort_keys=True)).encode()).hexdigest()
        F.trees[sid] = t
        return sid

    def do_GET(self):
        p = self.route()
        if self.headers.get("Authorization") != "Bearer TOKEN":
            return self.reply(401, {"message": "Bad credentials"})
        if p == "":
            return self.reply(200, {"private": F.private, "default_branch": F.branch, "full_name": self.full, "permissions": {"push": True}})
        if p == "/git/ref/heads/" + F.branch:      # eski uç nokta (artık kullanılmıyor)
            return self.reply(409, {"message": "Git Repository is empty."}) if F.head is None else self.reply(200, {"object": {"sha": F.head}})
        if p.startswith("/branches/"):              # dal + son commit (ağaç, tarih) tek yanıtta
            if p != "/branches/" + F.branch or F.head is None:
                return self.reply(404, {"message": "Branch not found"})
            c = F.commits[F.head]
            return self.reply(200, {"name": F.branch, "commit": {"sha": F.head, "commit": {
                "tree": {"sha": c["tree"]}, "committer": {"date": c["date"]}}}})
        if p.startswith("/git/commits/"):
            c = F.commits[p.rsplit("/", 1)[1]]
            return self.reply(200, {"tree": {"sha": c["tree"]}, "committer": {"date": c["date"]}})
        if p.startswith("/git/trees/"):
            sha, _, path = p[len("/git/trees/"):].partition(":")   # <ağaç>:<klasör> da olur (GitHub gibi)
            t = F.trees[sha]
            if path:
                path = urllib.parse.unquote(path)
                if path in t:
                    return self.reply(422, {"message": "Invalid object requested. SHA must identify a commit or a tree."})
                t = {k[len(path) + 1:]: v for k, v in t.items() if k.startswith(path + "/")}
                if not t:
                    return self.reply(404, {"message": "Not Found"})
                sha = self.subtree(t)
            if "recursive=1" not in self.path:
                # Tek düzey: dosyalar blob, klasörler kendi ağacı
                items, dirs = [], {}
                for k, v in t.items():
                    if "/" in k:
                        d, rest = k.split("/", 1)
                        dirs.setdefault(d, {})[rest] = v
                    else:
                        items.append({"path": k, "type": "blob", "sha": v})
                for d, sub in dirs.items():
                    items.append({"path": d, "type": "tree", "sha": self.subtree(sub)})
                return self.reply(200, {"sha": sha, "tree": items, "truncated": False})
            F.tree_reads += 1
            return self.reply(200, {"sha": sha, "tree": [{"path": k, "type": "blob", "sha": v} for k, v in t.items()], "truncated": False})
        if p.startswith("/git/blobs/"):
            F.blob_gets += 1
            sha = p.rsplit("/", 1)[1]
            if sha in F.fail:                       # bozuk bağlantı denemesi
                return self.reply(502, {"message": "Bad gateway"})
            return self.reply(200, {"content": base64.b64encode(F.blobs[sha]).decode()})
        self.reply(404, {"message": "nf"})

    def new_commit(self, tree, parent):
        sha = F.oid("c", tree)
        F.commits[sha] = {"tree": tree, "parent": parent,
                          "date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
        return sha

    def do_PUT(self):
        p = self.route()
        if p.startswith("/contents/"):              # yeni dosya (boş depoda ilk commit ya da klasöre README)
            path = urllib.parse.unquote(p[len("/contents/"):])
            data = base64.b64decode(self.body()["content"])
            sha = layout_db.git_sha(data)
            F.blobs[sha] = data
            t = dict(F.trees[F.commits[F.head]["tree"]]) if F.head else {}
            if path in t:
                return self.reply(422, {"message": "sha wasn't supplied"})
            t[path] = sha
            tid = F.oid("t", json.dumps(t, sort_keys=True))
            F.trees[tid] = t
            F.head = self.new_commit(tid, F.head)
            return self.reply(201, {"content": {"sha": sha}})
        self.reply(404, {})

    def do_POST(self):
        p, b = self.route(), self.body()
        if p == "/git/blobs":
            data = base64.b64decode(b["content"])
            sha = layout_db.git_sha(data)
            F.blobs[sha] = data
            return self.reply(201, {"sha": sha})
        if p == "/git/trees":
            t = dict(F.trees[b["base_tree"]])
            for r in b["tree"]:
                if r["sha"] is None:
                    t.pop(r["path"], None)
                else:
                    t[r["path"]] = r["sha"]
            tid = F.oid("t", json.dumps(t, sort_keys=True))
            F.trees[tid] = t
            return self.reply(201, {"sha": tid})
        if p == "/git/commits":
            return self.reply(201, {"sha": self.new_commit(b["tree"], b["parents"][0])})
        self.reply(404, {})

    def do_PATCH(self):
        b = self.body()
        if F.commits[b["sha"]]["parent"] != F.head:      # yalnız ileri
            return self.reply(422, {"message": "Update is not a fast forward"})
        F.head = b["sha"]
        self.reply(200, {"object": {"sha": F.head}})


def write(root, rel, text):
    p = os.path.join(root, *rel.split("/"))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        f.write(text)
    return p


def read(root, rel):
    p = os.path.join(root, *rel.split("/"))
    return open(p, encoding="utf-8").read() if os.path.exists(p) else None


def firma_kodu_testi(tmp, check):
    """Yeni proje adı "<seri>-<FİRMA KODU>-<MODEL>": layout_app.firma_kodu ile web kopyası (belge/kaynak.js) aynı."""
    import subprocess
    import layout_app  # noqa: E402  (yalnız standart kütüphane; sunucu başlamaz)
    ornek = {"ORNEKFIRMA GmbH": "ORNEKF", "ORNEKF.GMBH": "ORNEKF", "Örnekçi": "ORNEKC", "çiğdem": "CIGDEM",
             "Öz Şahin": "OZSAHI", "ırmak": "IRMAK", "Âlîûs": "ALIUS", "A1 B2": "A1B2", "": ""}
    check("firma kodu: büyük harf, Türkçe harfsiz, yalnız harf-rakam, en çok 6",
          all(layout_app.firma_kodu(k) == v for k, v in ornek.items()) and layout_app.firma_kodu(None) == "")
    kaynak = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "belge", "kaynak.js")
    try:
        js = subprocess.run(["node", "-e", "const K=require(process.argv[1]);process.stdout.write(JSON.stringify(JSON.parse(process.argv[2]).map(K.firmaKodu)))",
                             kaynak, json.dumps(list(ornek))], capture_output=True, text=True, encoding="utf-8", timeout=60)
        check("firma kodu: web kopyası (belge/kaynak.js) aynı", json.loads(js.stdout) == list(ornek.values()))
    except FileNotFoundError:
        print("  (node yok: web kopyası karşılaştırılmadı)")
    eski = layout_app.PROJECTS
    layout_app.PROJECTS = os.path.join(tmp, "projeler-firma")
    os.makedirs(layout_app.PROJECTS)
    try:
        ad = layout_app.create_project({"makine": {"seri_no": "1234567", "musteri": "Örnek Firma GmbH", "model": "MAKINE 1"}})
        d = os.path.join(layout_app.PROJECTS, ad)
        veri = json.load(open(os.path.join(d, "1234567-ornekf-makine-1-layout-veri.json"), encoding="utf-8"))
        check("yeni proje: klasörde firma kodu, veri dosyası klasör adından, müşteri yazıldığı gibi",
              ad == "1234567-ORNEKF-MAKINE 1" and veri["makine"]["musteri"] == "Örnek Firma GmbH"
              and veri["makine"]["proje"] == ad and veri["makine"]["dosya_adi"] == "1234567-ORNEKF-MAKINE-1-Layout")
        try:
            layout_app.create_project({"makine": {"seri_no": "1234568", "musteri": "&&", "model": "M"}})
            check("firma kodu boşsa proje açılmaz", False)
        except ValueError:
            check("firma kodu boşsa proje açılmaz", True)
    finally:
        layout_app.PROJECTS = eski


def main():
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    tmp = tempfile.mkdtemp(prefix="layoutdb-test-")
    A, B = os.path.join(tmp, "A"), os.path.join(tmp, "B")
    os.makedirs(A)
    os.makedirs(B)
    dbA = layout_db.Database(A, os.path.join(tmp, "stA.json"), log=lambda m: None)
    dbB = layout_db.Database(B, os.path.join(tmp, "stB.json"), log=lambda m: None)
    ok = True

    def check(name, cond):
        nonlocal ok
        print(("  OK  " if cond else "  HATA") + " " + name)
        ok = ok and cond

    V = "projects/P1/p1-layout-veri.json"
    write(A, V, '{"rev": 1}')
    write(A, "projects/P1/views/view_top.png", "PNG")
    write(A, "projects/P1/model.STEP", "STEP büyük dosya")
    write(A, "projects/P1/_work/tris.npy", "ara dosya")
    write(A, "projects/P1/P1-Layout-TR.pdf", "çıktı")
    write(A, "tools/sablon-layout-veri.json", "{}")

    F.private = False
    try:
        dbA.connect("o/r", "TOKEN")
        check("herkese açık depo reddedilir", False)
    except layout_db.GitHubError:
        check("herkese açık depo reddedilir", True)
    F.private = True
    try:
        layout_db.Remote("o/r", "YANLIS").info()
        check("geçersiz anahtar", False)
    except layout_db.GitHubError as e:
        check("geçersiz anahtar anlaşılır hata verir", e.auth)

    dbA.state.update({"repo": "o/r", "token": "TOKEN"})
    dbB.state.update({"repo": "o/r", "token": "TOKEN"})
    print("1. ilk aktarma (boş depo)")
    dbA.sync()
    tree = F.trees[F.commits[F.head]["tree"]]
    check("veri + görünüm + şablon depoda", {V, "projects/P1/views/view_top.png", "tools/sablon-layout-veri.json"} <= set(tree))
    check("STEP, _work ve çıktı depoya girmez", not any(k.endswith((".STEP", ".npy", ".pdf")) for k in tree))
    check("hata yok", not dbA.state.get("error"))
    print("2. ikinci bilgisayar alır")
    dbB.sync()
    check("B'ye veri geldi", read(B, V) == '{"rev": 1}')
    check("B'ye görünüm geldi", read(B, "projects/P1/views/view_top.png") == "PNG")
    print("3. B değiştirir, A alır")
    time.sleep(1.1)
    write(B, V, '{"rev": 2}')
    dbB.sync()
    dbA.sync()
    check("A'da B'nin değişikliği", read(A, V) == '{"rev": 2}')
    check("A'ya değişen proje bildirildi", "P1" in dbA.changed)
    print("4. iki taraf da değiştirir (yeni olan kazanır, eski kopya olarak kalır)")
    time.sleep(1.1)
    write(A, V, '{"rev": "A"}')
    dbA.sync()
    time.sleep(2.2)
    write(B, V, '{"rev": "B-yeni"}')
    dbB.sync()
    copies = [f for f in os.listdir(os.path.join(B, "projects", "P1")) if ".catisma-" in f]
    check("B'nin yeni sürümü asıl dosya", read(B, V) == '{"rev": "B-yeni"}')
    check("A'nın sürümü .catisma kopyası olarak saklandı", len(copies) == 1 and read(B, "projects/P1/" + copies[0]) == '{"rev": "A"}')
    dbA.sync()
    check("A da yeni sürümü ve kopyayı aldı", read(A, V) == '{"rev": "B-yeni"}' and
          any(".catisma-" in f for f in os.listdir(os.path.join(A, "projects", "P1"))))
    print("5. yarış: depo arada ilerlerse (yalnız ileri) yeniden birleşir")
    write(A, "projects/P1/a.json", "a")
    write(B, "projects/P1/b.json", "b")
    dbA.sync()
    dbB.sync()
    dbA.sync()
    check("iki yeni dosya da iki tarafta", read(A, "projects/P1/b.json") == "b" and read(B, "projects/P1/a.json") == "a")
    print("6. silme")
    os.remove(os.path.join(A, "projects", "P1", "a.json"))
    dbA.sync()
    dbB.sync()
    check("A'da silinen B'de de silindi", read(B, "projects/P1/a.json") is None)
    print("7. silme ile düzenleme karşılaşırsa düzenleme kalır")
    os.remove(os.path.join(A, "projects", "P1", "b.json"))
    time.sleep(1.1)
    write(B, "projects/P1/b.json", "b-düzenlendi")
    dbA.sync()
    dbB.sync()
    dbA.sync()
    check("düzenleme kaldı, A'ya geri geldi", read(A, "projects/P1/b.json") == "b-düzenlendi")
    print("8. değişiklik yokken tek istek, bekleyen 0")
    check("bekleyen yok", dbA.status()["pending"] == 0 and dbB.status()["pending"] == 0)
    del F.gets[:]
    dbA.sync()
    check("tek GET (dal)", F.gets == [("/branches/main", 200)])
    print("9. STEP ve çıktılar yerelde dokunulmadan kaldı")
    check("STEP duruyor", read(A, "projects/P1/model.STEP") is not None and read(A, "projects/P1/P1-Layout-TR.pdf") is not None)

    print("10. ortak depo (docx-veri): yalnız layoutx/ klasörü okunur ve yazılır")
    F.__init__()                                         # yeni, boş depo
    C, D, E = (os.path.join(tmp, x) for x in ("C", "D", "E"))

    def files():
        return F.trees[F.commits[F.head]["tree"]]

    def put_head(t, label):
        tid = F.oid("t", label)
        F.trees[tid] = t
        F.head = H.new_commit(None, tid, F.head)

    baska = layout_db.Database(C, os.path.join(tmp, "stC.json"), log=lambda m: None)
    baska.state.update({"repo": "o/docx-veri", "token": "TOKEN", "klasor": "documentx"})
    write(C, "projects/makine1/kilavuz.json", "kılavuz")
    baska.sync()
    # Kökte eski düzen ve adı benzeyen klasör: layoutx'e karışmamalı
    t = dict(files())
    for k, v in {"projects/eski/eski-layout-veri.json": "eski", "layoutx2/projects/X/x-layout-veri.json": "x"}.items():
        F.blobs[layout_db.git_sha(v.encode())] = v.encode()
        t[k] = layout_db.git_sha(v.encode())
    put_head(t, "elle")
    lc = layout_db.Database(D, os.path.join(tmp, "stD.json"), log=lambda m: None)
    ld = layout_db.Database(E, os.path.join(tmp, "stE.json"), log=lambda m: None)
    write(D, V, '{"rev": "ortak"}')
    write(D, "projects/P1/sil.json", "silinecek")
    write(D, "tools/sablon-layout-veri.json", "{}")
    # Eski depoya bağlı kurulum (taban dolu) ortak depoya geçer: taban sıfırlanır, hiçbir şey silinmez
    lc.state.update({"repo": "o/layoutx-veri", "token": "TOKEN", "base": {V: "eski", "projects/P1/sil.json": "eski"}})
    lc.connect("o/docx-veri", "", "layoutx")
    check("klasör değişince taban sıfırlandı", not lc.state.get("base") and lc.status()["klasor"] == "layoutx")
    lc.sync()
    keys = set(files())
    check("hata yok", not lc.state.get("error"))
    check("yazılanlar layoutx/ altında", {"layoutx/README.md", "layoutx/" + V, "layoutx/projects/P1/sil.json",
                                          "layoutx/tools/sablon-layout-veri.json"} <= keys)
    check("öbür klasörler yerinde", {"documentx/projects/makine1/kilavuz.json", "projects/eski/eski-layout-veri.json",
                                     "layoutx2/projects/X/x-layout-veri.json"} <= keys)
    check("kökte layoutx dosyası yok", not any(k.startswith(("projects/P1", "tools/")) for k in keys))
    check("yerel dosyalar duruyor", read(D, V) == '{"rev": "ortak"}' and read(D, "projects/P1/sil.json") == "silinecek")
    ld.state.update({"repo": "o/docx-veri", "token": "TOKEN", "klasor": "layoutx"})
    del F.gets[:]
    ld.sync()
    check("ikinci bilgisayar klasörsüz yollarla aldı", read(E, V) == '{"rev": "ortak"}' and read(E, "projects/P1/sil.json") == "silinecek")
    other = [g for g, _ in F.gets if not g.startswith("/git/blobs/")]
    check("ilk eşitleme: depo bilgisi istenmedi, dal + klasör ağacı (2 GET) + dosyalar",
          other == ["/branches/main", F.gets[1][0]] and F.gets[1][0].endswith(":layoutx") and len(F.gets) == 2 + 3)
    check("öbür programların ve kökün dosyaları inmedi", read(E, "projects/eski/eski-layout-veri.json") is None and
          read(E, "projects/makine1/kilavuz.json") is None and read(E, "projects/X/x-layout-veri.json") is None)
    print("11. öbür program yazınca layoutx klasörü yeniden indirilmez")
    write(C, "projects/makine1/kilavuz.json", "kılavuz 2")
    baska.sync()
    n = F.blob_gets
    del F.gets[:]
    ld.sync()
    check("hiç dosya indirilmedi, bir şey silinmedi", F.blob_gets == n and read(E, V) == '{"rev": "ortak"}' and not ld.state.get("error"))
    check("depo başı değişince tam 2 GET (dal + kök:klasör ağacı)", len(F.gets) == 2 and F.gets[0] == ("/branches/main", 200)
          and F.gets[1][0].endswith(":layoutx") and "?" not in F.gets[1][0])
    del F.gets[:]
    ld.sync()
    check("depo başı değişmeyince tek GET", F.gets == [("/branches/main", 200)])
    print("11b. çok dosya paralel indirilir, hepsi doğru gelir")
    many = {f"projects/P2/views/v{i:02d}.json": f"görünüm {i}" for i in range(15)}
    for k, v in many.items():
        write(D, k, v)
    write(D, "projects/P2/p2-layout-veri.json", "{}")
    lc.sync()
    del F.gets[:]
    ld.sync()
    check("16 dosya geldi, hata yok", all(read(E, k) == v for k, v in many.items()) and not ld.state.get("error"))
    check("2 GET + 16 dosya", len(F.gets) == 2 + 16 and sum(g.startswith("/git/blobs/") for g, _ in F.gets) == 16)
    print("11c. indirme yarıda bozulursa: öncekiler yazılır, sonrakiler beklemede, hiçbir şey silinmez")
    more = {f"projects/P2/views/w{i:02d}.json": f"yeni {i}" for i in range(8)}
    for k, v in more.items():
        write(D, k, v)
    lc.sync()
    F.fail = {layout_db.git_sha(more["projects/P2/views/w04.json"].encode())}
    ld.sync()
    check("hata bildirildi", bool(ld.state.get("error")))
    check("bozuktan öncekiler yazıldı, sonrakiler yazılmadı",
          all(read(E, f"projects/P2/views/w{i:02d}.json") == f"yeni {i}" for i in range(4)) and
          all(read(E, f"projects/P2/views/w{i:02d}.json") is None for i in range(4, 8)))
    check("eski dosyalar duruyor", all(read(E, k) == v for k, v in many.items()) and read(E, V) == '{"rev": "ortak"}')
    F.fail = set()
    ld.sync()
    check("sonraki eşitlemede tamamlandı", all(read(E, k) == v for k, v in more.items()) and not ld.state.get("error")
          and ld.status()["pending"] == 0)
    print("12. klasör içinde silme")
    os.remove(os.path.join(E, "projects", "P1", "sil.json"))
    ld.sync()
    lc.sync()
    keys = set(files())
    check("depoda yalnız layoutx/ içinden silindi", "layoutx/projects/P1/sil.json" not in keys and
          "documentx/projects/makine1/kilavuz.json" in keys and "layoutx/" + V in keys)
    check("öbür bilgisayarda da silindi", read(D, "projects/P1/sil.json") is None and read(D, V) == '{"rev": "ortak"}')
    print("12b. varsayılan dal main değilse depo bilgisinden bulunur")
    F.branch = "master"
    G = os.path.join(tmp, "G")
    lm = layout_db.Database(G, os.path.join(tmp, "stM.json"), log=lambda m: None)
    lm.state.update({"repo": "o/docx-veri", "token": "TOKEN", "klasor": "layoutx"})
    del F.gets[:]
    lm.sync()
    check("main 404 -> depo bilgisi -> master", [g for g in F.gets[:3]] == [("/branches/main", 404), ("", 200), ("/branches/master", 200)])
    write(G, "projects/P1/m.json", "m")
    lm.sync()
    check("master'dan alındı ve master'a gönderildi", read(G, V) == '{"rev": "ortak"}' and not lm.state.get("error")
          and "layoutx/projects/P1/m.json" in files())
    F.branch = "main"
    lc.sync()
    ld.sync()
    print("13. klasör depoda bulunamazsa yerel dosyalar silinmez")
    put_head({k: v for k, v in files().items() if not k.startswith("layoutx/")}, "klasorsuz")
    del F.gets[:]
    ld.sync()
    check("hata bildirildi", "bulunamadı" in (ld.state.get("error") or ""))
    check("yerel dosyalar ve taban duruyor", read(E, V) == '{"rev": "ortak"}' and V in ld.state.get("base", {}))
    check("klasör yokluğu tek istekte anlaşıldı (kök:klasör 404)", len(F.gets) == 2 and F.gets[1][1] == 404 and F.gets[1][0].endswith(":layoutx"))
    t = dict(files())
    t["layoutx"] = layout_db.git_sha(b"dosya")
    F.blobs[t["layoutx"]] = b"dosya"
    put_head(t, "klasor-yerine-dosya")
    del F.gets[:]
    ld.sync()
    check("klasör adında dosya varsa (422) de silinmez", F.gets[-1][1] == 422 and "bulunamadı" in (ld.state.get("error") or "")
          and read(E, V) == '{"rev": "ortak"}' and V in ld.state.get("base", {}))
    yanlis = layout_db.Database(D, os.path.join(tmp, "stG.json"), log=lambda m: None)
    yanlis.state.update(dict(lc.state, klasor="layoutX", error=""))   # yanlış yazılmış klasör adı, dolu taban
    yanlis.sync()
    check("yanlış klasör adıyla da silinmez", read(D, V) == '{"rev": "ortak"}' and "bulunamadı" in (yanlis.state.get("error") or ""))
    firma_kodu_testi(tmp, check)
    srv.shutdown()
    shutil.rmtree(tmp, ignore_errors=True)
    print("SONUÇ:", "hepsi geçti" if ok else "HATA VAR")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
