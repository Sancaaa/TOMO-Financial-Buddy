# TOMO — DESIGN.md

> Sumber kebenaran visual dan UX untuk TOMO. Baca file ini SEBELUM mengubah UI apa pun.
> Kalau ada konflik antara file ini dan kebiasaan/default-mu, file ini yang menang.

## 0. Cara memakai file ini (untuk Claude Code)

1. Ekstrak warna persis dari logo (`/public/brand/logo-tomo.svg`, juga ada `.png`) lalu bandingkan dengan token di bagian 6. Kalau berbeda jelas, pakai hasil ekstraksi dan update token. (Sudah dikerjakan pada Tahap 1; lihat D-41.)
2. Jangan menggambar ulang maskot. Pakai file logo yang disediakan. Variasi ekspresi hanya dipakai kalau file-nya ada di `/public/brand/`.
3. Semua warna, radius, shadow, spacing, dan font WAJIB lewat token (CSS variables). Dilarang hard-code nilai di komponen.
4. Kerjakan berurutan: token → app shell (nav + container) → Beranda desktop → Beranda mobile → halaman lain. Jangan menyentuh halaman lain sebelum Beranda disetujui.
5. Setiap selesai satu tahap: screenshot dengan Playwright di lebar 390, 768, 1280, 1536. Kritik hasilmu terhadap file ini, perbaiki, ulangi maksimal 3 putaran.

## 1. Produk

**TOMO** adalah "teman catat keuangan" untuk pemakaian pribadi (bisa multi-user lewat admin). Fungsinya dua:

- **Tracker:** mencatat pemasukan dan pengeluaran secepat mungkin (ketik cepat, form, struk, transfer, Telegram), melihat riwayat dan analitik.
- **Planner:** budget bulanan, siklus budget (gajian), transaksi berulang, target nabung, "sisa aman per hari".

Tersedia di **web** (desktop/tablet) dan **mobile** (browser/PWA). Mobile adalah tempat paling sering mencatat. Web adalah tempat melihat gambaran besar dan merencanakan.

## 2. Prinsip desain

1. **Hangat.** Krem, cokelat tua, tomat. Terasa seperti buku catatan yang ramah, bukan dashboard bank.
2. **Ringkas tapi lega.** Kepadatan datang dari tata letak (kolom, baris pas, modul bermanfaat), bukan dari mengecilkan teks. Ruang kosong dipakai dengan sengaja, bukan sisa.
3. **Catat dalam kurang dari 5 detik.** Aksi utama selalu terlihat dan terjangkau di setiap layar.
4. **Tidak menghakimi.** Uang minus, budget lewat, dan data kosong dibahasakan dengan lembut. Merah itu langka.
5. **Cute secukupnya.** Satu momen manis per layar. Maskot muncul di momen penting, bukan di setiap kartu.

Satu elemen yang harus paling diingat: **kolom Catat Cepat + maskot tomat**. Elemen lain tenang dan disiplin.

## 3. Referensi: apa yang diambil dan apa yang tidak

**Dashboard web (ungu, 3 zona)**
- Ambil: struktur tiga zona (sidebar kiri, konten tengah, panel kanan berisi riwayat). Kartu kecil bergrid yang padat tapi punya jarak napas. Panel kanan dengan warna latar sedikit berbeda untuk memisahkan zona.
- Jangan: palet ungu/biru, kartu kredit dekoratif, foto profil, bar chart ganda yang ramai.

**App mobile (gelap-hijau)**
- Ambil: strip ringkasan di atas (saldo | pengeluaran + progress bar + satu kalimat status), nav bawah berbentuk pill melayang dengan tombol aktif yang menonjol, grid kategori berupa ubin besar yang gampang di-tap, baris riwayat bersih (ikon, judul, tanggal, nominal).
- Jangan: mode gelap hijau, biru terang. Versi TOMO tetap terang dan hangat.

## 4. Arsitektur navigasi dan pembagian (split)

**Satu design system, dua shell layout.** Komponen sama (kartu, baris transaksi, progress, chip). Yang berganti hanya shell navigasinya.

### Pemisahan tracker vs planner

Halaman **Kelola** yang sekarang mencampur dua hal berbeda. Pecah menjadi:

| Menu | Isi | Jenis |
|---|---|---|
| Beranda | Ringkasan bulan ini + Catat Cepat + cuplikan planner | Tracker + planner |
| Riwayat | Daftar semua transaksi, filter, export CSV | Tracker |
| Catat | Cepat, Form, Struk, Transfer | Tracker |
| **Akun** | Total saldo dan daftar akun (kartu akun pindah dari Pengaturan) | Tracker |
| **Rencana** | Budget bulanan, siklus budget, transaksi berulang, target nabung | Planner |
| Analitik | Per kategori, tren, kalender pengeluaran | Tracker |
| Pengaturan | Kategori, tautan Telegram, Kelola User (admin) | Pengaturan |

### Navigasi per platform

- **Mobile (<768px):** nav pill melayang di bawah dengan 5 posisi: Beranda, Riwayat, **Catat (tengah, menonjol)**, Akun, Insight (Analitik versi ringan). Rencana dan Pengaturan ada di top bar sebagai ikon. Tidak ada sidebar.
- **Tablet (768–1279px):** sidebar ringkas 72px (ikon saja) dengan enam item: Beranda, Riwayat, Catat, Akun, Rencana, Analitik. Panel kanan turun ke bawah konten utama menjadi dua kolom (Terbaru, Mendatang).
- **Desktop (≥1280px):** sidebar 220px (ikon + label, saldo total di bawah logo), konten, panel kanan 320px. Pengaturan dan Keluar di bagian bawah sidebar.
- **Periode bersama:** satu periode (`?periode=2026-11`) dipakai Beranda, Riwayat, Akun, Rencana, dan Analitik, dan ikut terbawa saat pindah halaman. Kontrolnya satu: ‹ nama periode › di judul halaman (komponen PeriodNav, bagian 8). Tidak ada input bulan di halaman lain.

## 5. Layout

### Desktop ≥1280px

```
┌─────────┬────────────────────────────────────┬──────────────┐
│ TOMO    │ ‹ Nov 2026 ›                       │ Terbaru      │
│ Saldo   │ ┌ Catat cepat ─────────── [Catat] ┐│  Hari ini    │
│ Rp1,9jt │ │ chip hasil tebakan: Rp15.000 …  ││   baris      │
│         │ └─────────────────────────────────┘│   baris      │
│ Beranda │ ┌ Saldo ──────┐ ┌ Budget ────────┐ │   baris      │
│ Riwayat │ │ label       │ │ label          │ │              │
│ Catat   │ │ besar       │ │ besar /hari    │ │ Mendatang    │
│ Akun    │ └─────────────┘ └────────────────┘ │  (berulang,  │
│ Rencana │ ┌ Per kategori ┐ ┌ Target nabung ┐ │   target)    │
│ Analitik│ │ donut + nama │ │ progress      │ │              │
│         │ │ dan nominal  │ │               │ │              │
│ ─────── │ └──────────────┘ └───────────────┘ │              │
│ Pengatur│                                    │              │
│ Keluar  │                                    │              │
└─────────┴────────────────────────────────────┴──────────────┘
  220px, di tepi    fluid, konten max 880px     320px, latar sedikit beda
  kiri jendela
```

- Sidebar menempel di tepi kiri jendela, setinggi layar. Tidak ada kotak 1440px di tengah; `--container-max` dihapus.
- SEMUA halaman punya tepi kiri konten yang sama. Yang berbeda hanya tepi kanan, menurut jenis halaman:
  - **Ringkas** (Beranda, Catat, Akun, Pengaturan, Kelola user): konten sampai 880px dengan panel, sampai 1200px tanpa panel.
  - **Kerja** (Riwayat, Rencana, Analitik): konten memakai seluruh lebar di kanan sidebar, sampai `--kerja-max` (1440px).
- Panel kanan permanen hanya ada di Beranda (Terbaru, Mendatang). Riwayat membuka kartu detail kontekstual di sebelah kanan tabel hanya saat baris dipilih (D-54). Rencana dan Analitik tidak punya panel karena butuh lebarnya.
- Strip konteks (`ContextStrip`) sudah tidak dipakai lagi di semua halaman (dihapus bertahap di Catat, Akun D-53, Riwayat D-54, Rencana D-55, dan Analitik D-56) karena setiap halaman kerja sudah memiliki strip KPI spesifiknya sendiri.

### Mobile <768px (Beranda)

```
┌────────────────────────┐
│ TOMO                 ⚙ │
│ Saldo        Pengeluaran│
│ Rp1.250.000   Rp89.000  │
│ [████░░░░░░░ 30% budget]│
│ Masih aman, santai saja │
│ ┌ Catat cepat … [Catat]┐│
│ Kategori  (chip scroll) │
│ Terbaru                 │
│  baris / baris / baris  │
│                         │
│  ╭──── nav pill ─────╮  │
│  │ ⌂  ≡  (＋)  ◔  ▦ │  │
│  ╰───────────────────╯  │
└────────────────────────┘
```

### Aturan "ringkas tapi lega"

- Grid 8px. Jarak antar kartu 16 (mobile 12). Padding kartu 20 (mobile 16). Jarak antar grup section 32.
- Tinggi baris transaksi: 56 desktop, 60 mobile (target sentuh).
- Isi ruang kosong dengan modul yang berguna (panel kanan, widget planner), JANGAN dengan padding besar atau kartu yang di-stretch.
- Jangan mengecilkan font untuk memadatkan. Padatkan lewat kolom dan baris.
- Mobile: satu sumbu scroll, tidak ada scroll horizontal selain chip kategori.

## 6. Design tokens

Nilai warna logo diambil dari SVG logo (`--tomato-500`, `--leaf-500`, `--blush-400`).
Kontras sudah dihitung (WCAG, target ≥4,5:1 untuk teks) pada 2026-11-29 dan empat nilai
asli dikoreksi karena gagal (D-41): `--tomato-700` baru, `--text-3`, `--leaf-700`, dan
teks item sidebar aktif. Yang tertulis di bawah adalah nilai yang berlaku; file kode
yang memegangnya adalah `web/src/tokens.css`.

```css
:root {
  /* Aksen interaktif: kakao gelap hangat untuk tombol utama & nav aktif */
  --accent-500: #7A523C;
  --accent-600: #5C3A28;   /* tombol utama & nav aktif, teks putih 10,1:1 */
  --accent-700: #462B1D;
  --accent-100: #E6D2BA;   /* highlight nav aktif, hover kartu tambah akun, tile Lainnya */

  /* Brand & semantik merah (maskot, danger/delete, over-budget, saldo minus) */
  --tomato-500: #DF4E42;
  --tomato-600: #C93F35;   /* badge/heat terisi + teks putih (4,95:1) */
  --tomato-700: #B2352B;   /* TEKS tomat di atas krem (5,23:1) dan di atas --tomato-100 (4,75:1) */
  --tomato-100: #FBDCD6;
  --blush-400:  #F36B57;   /* pipi maskot, highlight lembut */
  --on-card-muted: rgba(255, 255, 255, 0.88);
  --on-card-badge: rgba(255, 255, 255, 0.22);
  --on-card-hover: rgba(255, 255, 255, 0.22);
  --leaf-500:   #43B074;
  --leaf-700:   #27704A;   /* teks pemasukan di atas krem (5,13:1), di atas surface 5,67:1 */
  --leaf-100:   #DDF0E0;
  --honey-500:  #F2B544;
  --honey-700:  #7A5200;
  --honey-100:  #FCEBC8;

  /* Netral hangat */
  --bg:             #F6ECDD;
  --bg-glow:        #FBE6E0;   /* satu glow tipis di pojok kanan atas, boleh */
  --surface:        #FDF8EF;
  --surface-sunken: #F1E5D2;   /* panel kanan, input tidak aktif */
  --border:         #E6D6BF;
  --border-strong:  #D6C2A5;
  --text:           #2B1A12;
  --text-2:         #6A5143;
  --text-3:         #72594A;   /* teks sekunder terkecil, jangan lebih terang (5,54:1 di --bg, 5,20:1 di --surface-sunken) */
  --on-brand:       #FFFFFF;

  /* Semantik */
  --income:  var(--leaf-700);
  --expense: var(--text);      /* pengeluaran TIDAK merah. Netral. */
  --danger:  var(--tomato-700); /* dipakai sebagai teks (error) dan border, jadi langkah 700 */
  --warn:    var(--honey-700);
  --ok:      var(--leaf-700);

  /* Grafik: pengeluaran netral (atau tomat pada bar arus kas per akun), pemasukan hijau */
  --series-expense: var(--text-2);
  --series-income: var(--leaf-500);
  /* Palet "Soft Studio" untuk grafik & header kartu Akun (D-53): 8 hue hangat-muted, >= 4,5:1 teks putih */
  --chart-1: #CC493D; --chart-2: #277270; --chart-3: #BD5E26; --chart-4: #445A82;
  --chart-5: #367349; --chart-6: #9E445E; --chart-7: #996B1F; --chart-8: #7A5A44;
  --chart-other: var(--accent-600); /* cokelat kakao navbar/Catat untuk irisan "Lainnya" */
  --heat-0: var(--surface-sunken); --heat-1: var(--honey-100); --heat-2: var(--honey-500);
  --heat-3: var(--blush-400);      --heat-4: var(--tomato-600);

  /* Radius, bertingkat sesuai hierarki */
  --r-sm: 10px;    /* input, chip, tombol kecil */
  --r-md: 16px;    /* kartu */
  --r-lg: 24px;    /* Catat Cepat, bottom sheet */
  --r-pill: 999px; /* nav pill, tombol utama */

  /* Shadow berwarna cokelat, bukan abu/hitam */
  --shadow-1: 0 1px 2px rgba(110,60,30,.06), 0 4px 12px rgba(110,60,30,.06);
  --shadow-2: 0 8px 24px rgba(110,60,30,.10);
  --shadow-float: 0 10px 30px rgba(110,60,30,.16);

  /* Spacing (skala 4) */
  --s-1: 4px;  --s-2: 8px;  --s-3: 12px; --s-4: 16px;
  --s-5: 20px; --s-6: 24px; --s-8: 32px; --s-10: 40px; --s-12: 48px;

  /* Motion */
  --ease: cubic-bezier(.2,.8,.2,1);
  --dur-fast: 150ms; --dur: 220ms;

  /* Layout (bagian 4 dan 5) */
  --kerja-max: 1440px; --content-max: 880px;
  --sidebar-w: 220px; --rail-w: 72px; --panel-w: 320px;
  --nav-pill-h: 64px; --nav-pill-gap: 12px;

  /* Fonts dan scrim */
  --ff-display: "Fraunces", Georgia, serif;
  --ff-sans: "DM Sans", system-ui, sans-serif;
  --scrim: rgba(43, 26, 18, .45);   /* latar gelap di belakang sheet, cokelat bukan hitam */
}
```

### Palet kategori

Setiap kategori = ubin lembut + ikon lebih gelap. Kategori baru buatan user mengambil pasangan berikutnya dari daftar ini secara berputar.

Catatan kontras: ikon kategori hanya dekorasi (selalu ada label teks), jadi pasangan ikon/latar
di bawah tidak perlu 4,5:1; yang dihitung adalah teks.

| Kategori | Latar | Ikon |
|---|---|---|
| Makan | `#FBD9D3` | `#C93F35` |
| Transport | `#EBD9C6` | `#8A5A33` |
| Jajan | `#FCE5C4` | `#C07A12` |
| Hiburan | `#F1DCE8` | `#A64B7B` |
| Kesehatan | `#FBDCDD` | `#D2495A` |
| Kos | `#E8DFD4` | `#7A6350` |
| Kuliah | `#DDEBD6` | `#4B7F3A` |
| Kuota/Pulsa | `#D9EDE6` | `#2F8A6F` |
| Biru | `#DCE6F5` | `#36578C` |
| Ungu | `#E6DFF5` | `#66499C` |
| Lainnya | `#E6D2BA` (`--accent-100`) | `#5C3A28` (`--accent-600`) |
| Pemasukan (semua) | `#DDF0E0` | `#2E7D4F` |

## 7. Tipografi

- **Display:** Fraunces (varian soft, `SOFT 100`). Dipakai untuk judul halaman (`H1`) dan wordmark.
- **UI & semua angka uang/saldo (D-53):** DM Sans (`font-weight: 700` untuk saldo/angka hero dan kartu, `600` untuk baris). Semua angka saldo konsisten memakai DM Sans agar seragam di kartu akun, header detail, sidebar, dan grafik.
- **Angka uang:** SELALU `font-variant-numeric: lining-nums tabular-nums;`. Tidak boleh ada angka old-style (masalah "Rpo" untuk Rp0).

| Peran | Ukuran / line-height | Berat |
|---|---|---|
| Saldo hero (DM Sans) | 38/44 (mobile 32/38) | 700 |
| H1 judul halaman | 28/34 | 600 |
| H2 judul kartu | 18/24 | 600 |
| Body | 15/22 | 400 |
| Body kecil | 13/18 | 400 |
| Caption (batas minimum) | 12/16 | 500 |

- Teks tidak boleh lebih kecil dari 12px. Teks yang dibaca user rutin minimal 13px.
- Judul kartu ditulis sentence case biasa. Dilarang eyebrow ALL-CAPS ber-letterspacing di atas setiap judul.
- Format uang: `Rp15.000`, ringkas `Rp15 rb` / `Rp1,2 jt`. Negatif: `−Rp89.000` (pakai tanda minus asli).

## 8. Komponen

**Catat Cepat (komponen bintang)**
- Input 52px tinggi, radius `--r-lg`, placeholder contoh ("makan 15k"). Tombol Catat: solid `--tomato-600`, teks putih, tanpa gradasi salmon.
- Saat mengetik, tampilkan hasil tebakan sebagai chip yang bisa diedit di bawah input: nominal, kategori, tanggal. Enter = kirim. Setelah kirim, input kosong dan fokus kembali.
- Tidak miring, tidak dirotasi.

**Strip ringkasan (mobile) / Kartu Saldo (desktop)**
- Saldo dan pengeluaran bulan ini berdampingan, progress budget di bawahnya, satu kalimat status ramah.

**Baris transaksi**
- `[ubin ikon 40px] [judul 15/500 di atas, kategori 13 --text-3 di bawah] ........ [nominal rata kanan, tabular]`.
- Judul dan kategori DITUMPUK, tidak inline. Transaksi dikelompokkan dengan header tanggal ("Hari ini", "Kemarin", "27 Nov"), jadi tanggal tidak diulang di tiap baris.
- Pengeluaran berwarna `--text`, pemasukan `--income` dengan tanda `+`.

**Ubin kategori**
- Mobile/form: grid 4 kolom, ubin 64px dengan label 12px di bawahnya. Yang terpilih diberi cincin `--tomato-500` 2px.

**Progress budget**
- Track `--surface-sunken`, isi mengikuti status: aman (<70%) `--leaf-500`, hati-hati (70–100%) `--honey-500`, lewat (>100%) `--tomato-500`. Selalu ada label teks, jangan hanya warna.

**Nav pill (mobile)**
- Tinggi 64px, `--r-pill`, `--surface`, `--shadow-float`, melayang 12px dari tepi bawah (hormati safe-area). Item aktif: lingkaran `--tomato-600` dengan ikon putih. Tombol Catat di tengah lebih besar (56px), terangkat.

**Sidebar (desktop)**
- Item 44px, radius `--r-sm`. Aktif: latar `--tomato-100`, teks dan ikon `--tomato-700` (bukan `--tomato-600`: 3,84:1, gagal kontras).

**Tombol**
- Primary (solid tomato), Secondary (outline `--border-strong`), Ghost, Destructive (outline merah, konfirmasi dulu). Minimal tinggi 44px.

**Input**
- Tinggi 48px, radius `--r-sm`, border `--border`, fokus: ring 2px `--tomato-500` + offset 2px.

**Ikon**
- Satu set saja, 20px, stroke 1.75, ujung membulat (Lucide, atau yang sudah dipakai). Ikon kategori selalu di dalam ubin lembut.

**Toast**
- Muncul 5 detik, berisi pesan + tombol **Urungkan**.

**Empty state**
- Maskot (96–120px) + satu kalimat + satu tombol aksi. Lihat bagian 9.

**PeriodNav (periode bersama)**
- Nama periode dengan tombol ‹ › di kiri dan kanan, di judul halaman. Di semua halaman berperiode (Beranda, Riwayat, Rencana, Analitik) ia sejajar di kanan bersama bel notifikasi; di Beranda mobile ia ada di bagian atas strip ringkasan.
- Mengetuk nama membuka pemilih bulan bawaan browser. › mati di periode siklus yang memuat hari ini (tidak ada periode setelahnya). Periode yang sama dengan hari ini tidak ditulis di URL.
- Teks nama dan tanggalnya datang dari server (siklus budget); web tidak menghitung tanggal.

**Strip konteks (ContextStrip)**
- Sudah dihentikan di seluruh halaman (dihapus dari Catat, Akun D-53, Riwayat D-54, Rencana D-55, dan Analitik D-56) agar tidak terjadi double KPI.

**Teks angka (`.stat`)**
- Setiap blok angka: label (13px, `--text-3`) di atas, nilai, lalu paling banyak SATU caption (13px, `--text-2`) hanya kalau menambah sesuatu. Angka tidak pernah tampil tanpa label.
- Tiga ukuran nilai: `.stat-value.hero` (Fraunces, satu per area halaman, 32/38 mobile dan sampai 40/44 desktop), `.mid` (22/28; bukan `.card`, itu kelas kotak), `.row` (18/24). Satuan seperti "/hari" memakai `.stat-unit` di dalam nilai.
- Tidak ada teks kecil yang menggantung. Contoh: "Perkiraan total akhir periode" (label), `Rp1.020.000` (hero), "Dari rata-rata Rp34.000 per hari." (caption).

**Grid kartu**
- 12 kolom; kartu **S** (3 kolom), **M** (6), **L** (12). Kartu dalam satu baris SATU tinggi (baris grid, bukan `align-items: start`). Padding, gaya judul, dan bentuk empty state sama di semua kartu.
- Isi yang tidak muat dipotong menjadi ringkasan dengan tautan "Lihat semua" di dasar kartu, kartu tidak dibiarkan tumbuh. Di bawah 768px semua satu kolom. Dipakai di Beranda desktop dan Akun.

**Low-data (`LowData`)**
- Blok yang butuh lebih banyak periode daripada yang ada menampilkan bayangan bentuk aslinya (abu muda, dekoratif), satu kalimat ("Muncul setelah 2 periode data, kamu baru punya 1."), dan satu aksi kalau ada. Tidak pernah grafik kosong atau deretan nol. Lihat bagian 11.

**Tabel data, filter, pilih banyak, detail transaksi (Riwayat, diperbarui D-54)**
- Strip hasil (`.rstrip`): "Pemasukan", "Pengeluaran", "Selisih" (ukuran `mid` 22px, dipisah garis tipis) dan "Transaksi" (subordinat) — murni angka ringkasan dari server untuk seluruh filter aktif.
- Kartu Ledger terpadu (`.histcard`): toolbar filter menempel di bagian atas kartu (`HistoryFilters`: saklar segmen *Semua · Keluar · Masuk · Transfer*, kotak cari dengan shortcut `/`, dan 4 menu dropdown *Kategori* terkelompok, *Akun* aktif + arsip bertitik Soft Studio, *Tanggal*, *Nominal*; tanpa *Sumber*). Di HP/tablet tersedia pemilih *Urutkan* di sebelah saklar tipe, dan filter lainnya di sheet "Filter". Filter aktif tampil sebagai chip yang bisa dihapus.
- Tabel data 5 kolom (`.dtable.hist-table`, mengikuti scroll halaman normal tanpa nested scroll): Tanggal · Judul (ikon kecil catatan/struk tanpa titik tengah) · Kategori (ikon bertinta + label) · Akun (titik warna Soft Studio) · Nominal (Rp, Transfer bertanda `⇄` dan warna sekunder). Pagination bernomor 25 baris/halaman (`Menampilkan 1–25 dari N transaksi` + `‹ 1 2 … ›`). Di bawah 1280px tampil sebagai daftar per hari (`TxList`) dengan badge akun per baris.
- Pilih banyak (`BulkBar`): kolom centang, bar aksi inline *"N dipilih"* dengan *Ubah kategori* (terkelompok sesuai tipe, tanpa "Tanpa kategori", nonaktif jika ada transfer), *Ubah akun*, *Hapus* (konfirmasi + toast Urungkan), dan *Batal*; `Esc` mengosongkan pilihan.
- Kartu detail kontekstual (`.hist-detail`, dari 1280px): muncul sticky di samping kanan tabel hanya saat baris dipilih (tutup dengan `×` atau `Esc`), memakai `.form-compact` + chip kategori compact + `Catatan`/`Riwayat ubah` terlipat + tombol `Simpan` & `Hapus` satu baris agar muat utuh dalam 1 layar desktop. Mendukung edit `Dari akun` & `Ke akun` untuk Transfer, toast `"Perubahan tersimpan"`, dan foto struk. Di HP isi yang sama tampil di sheet edit.

**Grafik halaman Akun (M17, `components/AccountCharts.tsx`)**
- Semua digambar tangan (SVG/CSS), tanpa library. Warna hanya lewat token `--chart-1…8` dan `--chart-other`; satu akun = satu warna tetap menurut urutan id (bukan urutan pengeluaran, yang berubah tiap periode), dan nama akun selalu tertulis di samping tanda warnanya. Pengeluaran tanpa akun = `--chart-other`.
- Batang porsi (`ShareBars`): nama, jumlah, persen dari server; panjang batang dibanding baris terbesar. Batang bertumpuk (`StackedBars`): satu batang per periode, satu segmen per akun; tidak ada total di atas batang (itu penjumlahan di browser), tooltip tiap segmen berisi akun, periode, jumlah. Garis saldo (`LineChart`) dan sparkline: titik per hari, garis nol putus-putus bila saldo melewati 0. Batang pola (`ValueBars`): satu seri netral `--series-expense`, bukan merah.
- Geometri (skala terhadap nilai terbesar) ada di `lib/chartGeom.ts` dan diuji; tidak ada angka hasil hitungan yang ditampilkan.

**Tab, ruang kerja Budget, Tagihan & Target (Rencana, diperbarui D-55)**
- Tab (`.tabs`): 3 tab bersih di bawah judul halaman desktop (`Budget · Tagihan · Target`); `Tutup buku` dibuka lewat tombol di toolbar Budget sebagai sheet, dan `Perkiraan` dihentikan dari UI (D-56; `/rencana/perkiraan` dialihkan ke `/analitik/arus-kas`). Di bawah 1280px tampil `Rencana ringan` murni baca (read-only: progress budget, tagihan 14 hari, progress target terurut prioritas).
- Budget: KPI 4 blok (`.rstrip.plan-kpi`: *Pemasukan rencana* yang langsung diambil dari tabel Pemasukan tanpa tombol `Ubah` terpisah, *Rencana keluar*, *Belum dialokasikan*, *Terpakai*; tanpa *Sisa aman per hari*) di atas satu kartu workspace terpadu berisi toolbar berlabel jelas (`Susun: Periode ini / Berikutnya`, `Simpan: Tiap bulan / Bulan ini saja`, `Isi rata-rata`, `Salin lalu`, `Tutup buku`), dua tabel 6 kolom sejajar dengan lebar kolom identik (`.plan-table` `table-layout: fixed`) — **Pemasukan** dulu (*Kategori*, *Rencana*, *Masuk*, —, *Status*, —) lalu **Pengeluaran** (*Kategori* + subteks rata-rata, *Rencana* editable cell, *Terpakai*, *Sisa*, *Status*, *Rollover* switch) — dan kontrol siklus budget sebaris di dasar kartu.
- Tagihan: split 2 kolom desktop (kiri tabel berulang & cicilan mendukung jadwal `Mingguan / Bulanan / Tahunan / Tiap N hari` dengan kebab `⋯` via portal; kanan kartu sticky *30 hari ke depan*).
- Target: grid kartu terurut prioritas (`Tinggi` → `Sedang` → `Rendah`), ikon garis (tanpa emoji), ring progress, kotak statistik 2 kolom *Sisa / Target–Estimasi*, satu tombol utama `Tambah tabungan`, dan kebab `⋯` via portal (*Riwayat setoran / Tarik / Ubah / Hapus*).

**Analitik & Insight (diperbarui D-56)**
- Desktop/tablet (`>= 768px`): 3 tab bersih (`Ringkasan · Kategori · Arus kas & Tahunan`) tanpa `ContextStrip`, tanpa dropdown `Bandingkan`, dan tanpa baris toolbar tambahan di `Ringkasan` / `Kategori` — filter `Akun` sejajar di header bersama `PeriodNav` dan bel (hanya `Arus kas & Tahunan` yang menampilkan saklar ringkas `Bulanan | Tahunan` + pemilih tahun). Teks dijaga seminimal mungkin: delta singkat (`+12%`, detail di tooltip), tanpa caption pengisi atau instruksi klik. Semua grafik dibatasi proporsional (`wide` viewBox + `max-height: 230–240px`) dalam grid 2 kolom berhierarki.
- `Ringkasan`: KPI 4 blok → Hero 2 kolom (`Masuk & keluar` default `Minggu` + `Sorotan`) → Detail 2 kolom sejajar sama tinggi (`Kalender pengeluaran` dengan legenda ringkas `Sedikit ■■■■■ Banyak` + `Pengeluaran per kategori` Donut) → `Merchant teratas` & `Transaksi tidak biasa` kondisional.
- `Kategori`: 2 Donut sejajar sama tinggi (`Sebaran kategori` di kiri, `Tetap vs fleksibel` di kanan) → `Matriks` (muncul saat ≥ 2 periode) → `Tren kategori` (`ValueBars wide` selalu tampil termasuk chart kosong saat kategori belum punya transaksi).
- `Arus kas & Tahunan`: `Bulanan` menampilkan `Arus kas` (`Bars full`) + tabel `Ringkasan per periode` (tanpa `Perkiraan 90 hari` & `Daya tahan saldo`); `Tahunan` menampilkan KPI 4 blok → Hero 2 kolom (`12 periode` + `Per kategori` Donut seperti di `/akun`).
- Mobile (`< 768px`, `Insight`): satu halaman baca ringan tanpa `ContextStrip` — KPI 4 sel → `Sorotan` (hanya bila ada) → `Per kategori` donut → `Kalender pengeluaran`.

## 9. Maskot dan cuteness

- Aset: `/public/brand/logo-tomo.png`. Jangan digambar ulang atau diedit.
- Boleh muncul: logo di sidebar/header (32px), empty state, loading, momen sukses (catat berhasil, target tercapai), halaman error.
- Batas: maksimal **satu maskot besar per layar**. Tidak ada maskot di kartu data biasa.
- Kalau tidak ada variasi ekspresi, buat "ekspresi" lewat konteks: goyang kecil saat sukses, miring pelan saat loading, ditemani teks. Variasi file ekspresi (senang, mengantuk, semangat) ditambahkan user nanti.
- Sentuhan cute lain yang boleh: sudut membulat, label ramah, emoji kecil secukupnya di copy (maks 1 per layar), stiker/aksen daun hijau tipis.

## 10. Motion

- Motion yang menjawab aksi user dipakai: baris baru masuk ke daftar (220ms), progress terisi, toast naik, tombol Catat sedikit membal (scale 1 → 1.04 → 1).
- Tidak ada animasi masuk berurutan di setiap section, tidak ada hover transition di setiap kartu.
- Hormati `prefers-reduced-motion`: matikan membal dan geser, sisakan fade singkat.

## 11. Aturan UX

**Tracker**
- Catat dalam ≤5 detik dari membuka app. Catat Cepat ada di Beranda desktop dan bisa dijangkau dari nav mobile.
- Semua aksi merusak (hapus, putuskan tautan) butuh konfirmasi, dan hapus transaksi bisa di-undo.
- Loading: skeleton dengan bentuk baris asli, bukan spinner kosong.

**Planner**
- Angka utama planner adalah **sisa aman per hari**. Tampilkan besar di kartu Budget.
- "Mendatang" menampilkan transaksi berulang dan target terdekat. Muncul di panel kanan (desktop) dan di bawah Beranda (mobile).
- Siklus budget (mulai tanggal gajian) dijelaskan inline dengan kalimat singkat, bukan di halaman terpisah.
- Target nabung: progress + sisa nominal + perkiraan tercapai kapan.

**Saldo minus / data kosong**
- Saldo negatif tampil netral dengan kalimat penjelas ("Saldo di bawah nol. Sudah catat pemasukan bulan ini?" + tombol Catat pemasukan). Bukan angka merah besar.
- Proyeksi tanpa budget: tampilkan ajakan "Atur budget" di kartu, jangan teks kecil.

**Grafik**
- Palet: 8 hue kategori (`--chart-1` sampai `--chart-8`) yang jelas berbeda, terpisah dari pasangan ubin lembut (ubin tetap untuk ubin). Hue dipakai berurutan, tidak diputar. Sudah divalidasi untuk buta warna dengan validator dataviz (pasangan bersebelahan, mode terang).
- Donut: lima kategori teratas memakai lima hue pertama, sisanya digabung jadi SATU irisan abu "Lainnya" (`--chart-other`). Nama dan nominal tiap irisan ditulis di sebelah donut (swatch, nama, nominal), bukan hanya legend; baris abu "Lainnya" menulis "N kategori lain" tanpa rupiah (menjumlah nominal adalah hitungan uang, tugas server). Total di tengah. Baris "Lainnya" membuka Riwayat atau Analitik, bukan satu kategori.
- Pengeluaran tidak pernah merah di grafik; merah/tomat hanya untuk status nyata (budget lewat, saldo di bawah nol).
- Selisih (naik atau turun dibanding periode lalu) ditulis dengan tanda dan kata ("+12%", "Naik dari periode lalu"), TANPA warna.
- Tren: periode tanpa data tampil sebagai batang hantu tipis, ada label sumbu. Kalau belum ada 2 periode berisi data, seluruh grafik diganti state low-data (bayangan batang + "Muncul setelah 2 periode data, kamu baru punya 1."). Perbandingan dengan periode lalu memakai pola yang sama kalau periode lalu belum punya pengeluaran.
- Kalender pengeluaran: skala 5 tingkat dari krem → honey → tomat, hari ini diberi cincin, ada legend.

**Aksesibilitas**
- Kontras teks ≥4.5:1, target sentuh ≥44px, fokus keyboard selalu terlihat, jangan mengandalkan warna saja.

## 12. Copywriting

- Bahasa Indonesia santai, pakai "kamu". Sentence case. Kata kerja aktif ("Catat", "Simpan budget", "Urungkan").
- Satu aksi = satu nama di seluruh alur (tombol "Catat" menghasilkan toast "Tercatat").
- Error: jelaskan apa yang terjadi dan cara memperbaikinya. Tidak minta maaf berlebihan.
- Empty state adalah ajakan bertindak: "Belum ada catatan bulan ini. Yuk catat yang pertama."
- Jangan menggabung meta dengan titik tengah ("A · B · C"). Pisahkan secara visual (tumpuk, atau beri jarak).

## 13. Dilarang

- Kartu utama yang miring/berotasi.
- Judul dan kategori transaksi inline tanpa pemisah.
- Teks putih kecil di atas gradasi salmon. Satu-satunya gradasi yang boleh: glow latar yang sangat tipis.
- Eyebrow ALL-CAPS ber-letterspacing di atas tiap judul, atau ikon "→" di setiap tombol.
- Warna, radius, shadow, atau ukuran font hard-coded di luar token.
- Shadow abu/hitam murni.
- Lebar container atau offset kiri berbeda antar halaman.
- Maskot di setiap kartu, atau lebih dari satu maskot besar per layar.
- Memakai palet ungu/biru dan hijau-gelap dari referensi.
- Menggambar ulang maskot.
- Pengeluaran berwarna merah di seluruh daftar (merah hanya untuk peringatan nyata).

## 14. Dark mode (nanti, bukan prioritas)

Token sudah semantik, jadi dark mode cukup mengganti nilai di `:root[data-theme="dark"]`. Arahnya **cokelat gelap hangat** (misalnya latar `#1E1512`, surface `#2A1E19`), bukan hitam netral atau hijau gelap. Maskot tetap sama.

## 15. Checklist penerimaan (sebelum bilang "selesai")

- [ ] Tidak ada nilai hard-coded di komponen (cek dengan grep warna hex di luar file token).
- [ ] Semua halaman memakai shell yang sama; tepi kiri konten sama di halaman ringkas dan kerja (hanya tepi kanan yang beda), dan sidebar menempel di tepi kiri jendela.
- [ ] Setiap angka punya label, dan tiap blok angka paling banyak satu caption.
- [ ] Kartu dalam satu baris sama tinggi; isi yang tidak muat dipotong dengan "Lihat semua".
- [ ] Donut: lima hue + satu irisan abu "Lainnya", nama dan nominal di sebelahnya.
- [ ] Blok yang butuh lebih banyak periode memakai state low-data, bukan grafik kosong.
- [ ] Mengganti periode di satu halaman terbawa ke halaman lain (`?periode=`).
- [ ] Angka uang memakai `lining-nums tabular-nums`, `Rp0` tampil jelas sebagai nol.
- [ ] Teks terkecil ≥12px, teks utama ≥13px, kontras ≥4.5:1.
- [ ] Mobile 390px: tidak ada scroll horizontal, nav pill tidak menutupi konten terakhir, target sentuh ≥44px.
- [ ] Catat Cepat berfungsi dengan keyboard (Enter), fokus kembali ke input, ada undo.
- [ ] Beranda desktop 1280 dan 1536 terasa penuh tapi lega (tidak ada area kosong besar tanpa fungsi).
- [ ] Hanya satu maskot besar per layar.
- [ ] `prefers-reduced-motion` dihormati.
