// Ambil daftar regulasi terbaru OJK & BI -> data/data.json (digabung dengan data lama).
// Jalankan: node scripts/fetch.mjs        Uji logika: node scripts/fetch.mjs --selftest
// Node 20+, tanpa dependensi. Hanya halaman 1 tiap daftar; riwayat menumpuk dari run ke run.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'data.json');
const SRC = [
  { s: 'OJK', list: 'https://ojk.go.id/id/regulasi/default.aspx', link: /\/id\/regulasi\/Pages\/[^"'#?]+\.aspx/i },
  { s: 'BI', list: 'https://www.bi.go.id/id/publikasi/peraturan/Default.aspx', link: /\/id\/publikasi\/peraturan\/Pages\/[^"'#?]+\.aspx/i },
];
const TYPES = {
  'peraturan anggota dewan gubernur': 'PADG', 'peraturan anggota dewan komisioner': 'PADK', 'peraturan bank indonesia': 'PBI',
  'peraturan otoritas jasa keuangan': 'POJK', 'surat edaran otoritas jasa keuangan': 'SEOJK',
  'peraturan ojk': 'POJK', 'peraturan adk': 'PADK', 'surat edaran ojk': 'SEOJK',
};
const typeOf = s => { s = s.trim(); return TYPES[s.toLowerCase()] || s.toUpperCase(); };
// Kunci unik: jenis + semua angka pada nomor, mis. "PADG 24/8/2022"
const idOf = (type, num) => `${type} ${(num.match(/\d+/g) || []).join('/')}`;

const AMEND = /(?:perubahan[\w\s]*?\satas|mengubah)\s+(Peraturan Anggota Dewan Gubernur|Peraturan Anggota Dewan Komisioner|Peraturan Bank Indonesia|Peraturan Otoritas Jasa Keuangan|Surat Edaran Otoritas Jasa Keuangan|PADG|PADK|PBI|POJK|SEOJK)\s+(?:Nomor\s+)?(\d[\w./]*(?:\s+Tahun\s+\d{4})?)/i;
export const amendTarget = title => { const m = title.match(AMEND); return m ? idOf(typeOf(m[1]), m[2]) : null; };

const txt = h => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/[\u200b\u00a0]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim();
const field = (t, label) => (t.match(new RegExp(label + '\\s*:\\s*([^\\n]+)', 'i')) || [])[1]?.trim();
const get = async u => {
  const r = await fetch(u, { headers: { 'user-agent': 'regulasi-dashboard/1.0 (riset internal)' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${u} -> ${r.status}`);
  return r.text();
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function listLinks(html, re, base) {
  const out = new Map();
  for (const m of html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (!re.test(m[1])) continue;
    const title = txt(m[2]).replace(/\n/g, ' ').trim();
    if (!title) continue; // tautan gambar
    const u = new URL(m[1], base).href;
    const tail = txt(html.slice(m.index + m[0].length, m.index + m[0].length + 600));
    const ctx = tail.match(/((?:Peraturan|Surat Edaran)[^\n•]*)•\s*([^\n]+)/); // "Jenis • Sektor" (BI)
    if (!out.has(u) || title.length > out.get(u).title.length) out.set(u, { title, jenis: ctx?.[1], sektor: ctx?.[2] });
  }
  return out;
}
const pdfs = (html, base) => [...new Set([...html.matchAll(/href="([^"]+\.pdf)"/gi)].map(m => new URL(m[1], base).href))].slice(0, 6)
  .map(u => [decodeURIComponent(u.split('/').pop().replace(/\.pdf$/i, '')).replace(/[_-]+/g, ' '), u]);

async function detail(s, u, meta) {
  const html = await get(u), t = txt(html);
  if (s === 'OJK') {
    const jenis = typeOf(field(t, 'Jenis Regulasi') || meta.jenis || '');
    let n = (field(t, 'Nomor Regulasi') || '').replace(/\s+Tahun\s+/i, '/');
    if (n && !/[A-Za-z]/.test(n)) n = `${jenis} ${n}`;
    const tgl = field(t, 'Tanggal Berlaku');
    const d = tgl?.match(/^(\d+)\/(\d+)\/(\d{4})$/); // M/D/Y
    const bulan = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
    return { n, j: jenis, k: field(t, 'Sektor') || '', d: d ? `Berlaku ${+d[2]} ${bulan[d[1] - 1]} ${d[3]}` : undefined, a: pdfs(html, u) };
  }
  const slug = u.match(/Pages\/([A-Za-z]+)[-_ ]?(\d+?)(\d{4})\.aspx/i); // PADG_382026 -> PADG 38/2026
  const type = slug ? typeOf(slug[1]) : typeOf(meta.jenis || '');
  const berlaku = field(t, 'Berlaku');
  return { n: slug ? `${type} ${slug[2]}/${slug[3]}` : meta.title.slice(0, 40), j: type, k: meta.sektor || '', d: berlaku && `Berlaku ${berlaku}`, a: pdfs(html, u) };
}

async function main() {
  let db = { items: [] };
  try { db = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
  const items = db.items, known = new Set(items.map(i => i.u).filter(Boolean));
  let seen = 0;
  for (const src of SRC) {
    try {
      const links = listLinks(await get(src.list), src.link, src.list);
      seen += links.size;
      console.log(`${src.s}: ${links.size} tautan ditemukan`);
      for (const [u, meta] of [...links].slice(0, 30)) {
        if (known.has(u)) continue;
        await sleep(1000); // sopan ke server
        try {
          const x = await detail(src.s, u, meta);
          items.unshift({ s: src.s, n: x.n, t: meta.title, j: x.j, k: x.k, ...(x.d && { d: x.d }), u, ...(x.a.length && { a: x.a }), st: 'Berlaku' });
          console.log('  + ', x.n);
        } catch (e) { console.warn('  gagal detail', u, e.message); }
      }
    } catch (e) { console.warn(`${src.s}: gagal`, e.message); }
  }
  // Status: regulasi yang disebut "diubah" oleh judul regulasi lain. Tidak pernah menurunkan status.
  const byKey = new Map(items.filter(i => i.j).map(i => [idOf(i.j, i.n), i]));
  for (const i of [...items]) {
    const t = amendTarget(i.t);
    if (!t) continue;
    let b = byKey.get(t);
    if (!b) { b = { s: i.s, n: t, t: '(regulasi dasar)', j: t.split(' ')[0], k: i.k || '', st: 'Diubah', ref: 1 }; items.push(b); byKey.set(t, b); }
    if (b.st === 'Berlaku') b.st = 'Diubah';
    if (!b.note) b.note = `Diubah oleh ${i.n}`;
  }
  if (!seen) { console.error('Tidak ada tautan ditemukan di kedua situs: struktur halaman mungkin berubah.'); process.exitCode = 1; return; }
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), items }, null, 1));
  console.log('Tersimpan:', items.length, 'item');
}

if (process.argv.includes('--selftest')) {
  assert.equal(amendTarget('Perubahan Kelima atas Peraturan Anggota Dewan Gubernur Nomor 24/8/PADG/2022 tentang GWM'), 'PADG 24/8/2022');
  assert.equal(amendTarget('Perubahan Atas Surat Edaran Otoritas Jasa Keuangan Nomor 25/SEOJK.05/2019 tentang Laporan'), 'SEOJK 25/05/2019');
  assert.equal(amendTarget('Perubahan atas Peraturan Anggota Dewan Gubernur Nomor 20 Tahun 2026 tentang Transaksi'), 'PADG 20/2026');
  assert.equal(amendTarget('Pengaturan Data Sistem Pembayaran'), null);
  assert.equal(idOf('PADK', '45/PADK.06/2025'), 'PADK 45/06/2025');
  console.log('selftest OK');
} else await main();
