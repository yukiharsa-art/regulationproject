# Dashboard Regulasi OJK & BI

1. Buat repo GitHub, unggah semua isi folder ini.
2. Settings > Pages > Deploy from branch `main` / root. Dashboard ada di `https://<user>.github.io/<repo>/`.
3. Settings > Actions > General > Workflow permissions: **Read and write**.
4. Tab Actions > "Update regulasi" > Run workflow (sekali, untuk menguji). Setelah itu jalan otomatis tiap hari.

Uji lokal: `node scripts/fetch.mjs --selftest`, lalu `node scripts/fetch.mjs`. Lihat dashboard dengan `npx serve .` (jangan buka via file://).

## Batasan (jujur)
- Script belum diuji terhadap situs OJK/BI asli. Kalau log berkata "Tidak ada tautan ditemukan" atau kolom kosong, pola `link` di `SRC` atau parser `detail()` perlu disesuaikan.
- Hanya halaman 1 tiap daftar (10 regulasi). Halaman berikutnya memakai JavaScript; riwayat menumpuk dari run harian. Untuk mengambil semuanya, cari endpoint JSON di DevTools > Network.
- Status "Diubah" hanya dari judul ("Perubahan atas ... Nomor X"). "Berlaku" = belum ada yang mengubah di data ini, bukan verifikasi. Untuk status resmi gunakan JDIH OJK/BI.
- Sektor BI diambil dari teks daftar (kemungkinan kosong). Cek robots.txt dan syarat penggunaan kedua situs; jangan menjalankan lebih sering dari harian.
