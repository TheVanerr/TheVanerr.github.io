/*
 * Yeni proje iskeleti olusturur (saniyeler icinde).
 * Kullanim:
 *   node scripts/new-project.js "1730000-XYZ-KNV 40" knv tr,en,de [--projects <veri klasörü>/projects]
 *
 * Seçilen model sablonunun (projects/<model>/) bölüm klasörleri, assets ve DATA dosyası
 * yeni proje klasörüne kopyalanır; STEP, layout PDF'i gibi kaynak dosyalar kopyalanmaz.
 */
const path = require('path');
const { createProject } = require(path.join(__dirname, 'project-core'));

// --projects: kılavuzlar ayrı veri klasöründeyse (docx-veri/documentx/projects); yoksa program klasörü
const argv = process.argv.slice(2);
const at = argv.indexOf('--projects');
const projects = at >= 0 ? path.resolve(argv.splice(at, 2)[1]) : null;
const [adRaw, modelRaw, dillerRaw] = argv;
if (!adRaw || !modelRaw) {
  console.error('Kullanim: node scripts/new-project.js "<proje adi>" <model> [diller]');
  console.error('Orn:     node scripts/new-project.js "1730000-XYZ-KNV 40" knv tr,en');
  process.exit(1);
}

const r = createProject(projects ? path.dirname(projects) : path.resolve(__dirname, '..'), adRaw, modelRaw, dillerRaw);
if (!r.ok) {
  console.error('HATA:', r.error);
  process.exit(1);
}

console.log('Olusturuldu ->', 'projects/' + r.slug + '/project.yaml');
console.log(`Model: ${r.model} | Diller: ${r.diller.join(', ')}`);
console.log(`Kopyalanan makineye ozel dosya: ${r.files.length}`);
r.files.forEach(f => console.log('  + ' + f));
