// Aturan caption Upload Studio — SATU SUMBER KEBENARAN (2026-12-02).
// Diimpor frontend lewat Vite (kartu, tabel massal, pratinjau) DAN backend
// secara natif (validasi agent-videos POST, endpoint caption AI, judul YouTube),
// pola yang sama dengan hargaTampil.js / portfolio.js. Murni: tanpa DOM,
// tanpa jaringan, tanpa env.
//
// BENTUK CAPTION YANG DISIMPAN (disepakati user 2026-12-02):
//
//   AGL-021
//   Lokasi : 📍Depok, Sleman, DI Yogyakarta
//   WhatsApp : 0813-9127-8889
//
//   🏘️ Caption…
//   #tag1 #tag2 #tag3 #tag4 #tag5
//
// Semuanya masuk kolom `caption`; kolom `hashtags` dibiarkan NULL. Itu SENGAJA
// sama dengan 1.024 video yang sudah ada (diukur 2026-12-02: kolom `hashtags`
// kosong di semuanya, hashtag diketik di dalam caption), jadi tampilan & edit di
// Konten Agent tidak berubah. `gabungCaptionHashtag()` di jadwalOtomatis.js
// tetap benar: hashtags kosong → caption dikirim apa adanya.
//
// BATAS 500 KARAKTER = Threads. Diukur 2026-12-02: 50 post Threads gagal
// "Threads posts cannot exceed 500 characters" — caption hasil AI eksternal
// sampai 628 karakter. Dihitung dengan `.length` (UTF-16): emoji terhitung 2,
// jadi kita lebih ketat daripada platform, tidak pernah lebih longgar.

export const WA_TAMPIL = '0813-9127-8889';
export const PREFIKS_ANGLE = 'AGL';
export const HASHTAG_WAJIB = 5;
export const BATAS_THREADS = 500;
export const ANGLE_MAKS = 9999;

const POLA_HASHTAG = /#[\p{L}\p{N}_]+/gu;

/** 21 → "AGL-021". Minimal 3 digit; 1000+ tetap utuh ("AGL-1000"). */
export function kodeAngle(no) {
  return `${PREFIKS_ANGLE}-${String(no).padStart(3, '0')}`;
}

export function angleSah(no) {
  return Number.isInteger(no) && no >= 1 && no <= ANGLE_MAKS;
}

/**
 * "📍Depok, Sleman, DI Yogyakarta" tanpa label "Kecamatan/Kabupaten/Provinsi"
 * (permintaan user: ringkas). Data D1 menulis "Kabupaten Sleman" dan
 * "Daerah Istimewa Yogyakarta"; awalan "Kota" SENGAJA dipertahankan supaya
 * Kota Yogyakarta tidak terbaca sama dengan provinsinya.
 */
export function lokasiRingkas(p) {
  const kec = String(p?.kecamatan ?? '').trim().replace(/^(kecamatan|kec\.?)\s+/i, '');
  const kab = String(p?.kabupaten ?? '').trim().replace(/^(kabupaten|kab\.?)\s+/i, '');
  let prov = String(p?.provinsi ?? '').trim();
  if (/^(daerah\s+istimewa|d\.?\s*i\.?)\s*yogyakarta$/i.test(prov) || /^diy$/i.test(prov)) prov = 'DI Yogyakarta';
  return [kec, kab, prov].filter(Boolean).join(', ');
}

/** Dua baris tetap di bawah kode angle. Baris Lokasi dilewati bila lokasi kosong sama sekali. */
export function headerCaption(p) {
  const lok = lokasiRingkas(p);
  return [lok ? `Lokasi : 📍${lok}` : null, `WhatsApp : ${WA_TAMPIL}`].filter(Boolean).join('\n');
}

// Baris yang dipasang SISTEM. Kalau teks tempelan (Qwen, Excel, AI lain) sudah
// memuatnya, dibuang lalu dipasang ulang versi yang benar — tidak pernah dobel.
const BARIS_KODE = /^\s*AGL[-\s]?\d{1,4}\s*[.:|\-–—]?\s*$/i;
const AWALAN_KODE = /^\s*AGL[-\s]?\d{1,4}\s*[.:|\-–—]?\s*/i;
const BARIS_LOKASI = /^\s*(📍\s*)?lokasi\s*:/i;
const BARIS_WA = /^\s*(📞|📱|☎️?)?\s*(whats\s*app|wa)\s*:/i;
const BARIS_PAGAR_KODE = /^\s*```/;

/**
 * Buang kode angle + baris Lokasi/WhatsApp dari BLOK PALING ATAS teks tempelan,
 * dan pagar ``` di mana pun.
 *
 * Hanya blok atas, sengaja: header selalu di atas, sedangkan baris "Lokasi: dekat
 * UPN, Amikom" di TENGAH caption adalah isi yang berharga. Membuangnya di mana
 * pun akan menghapus info landmark tanpa jejak. Duplikat di bagian bawah (jarang)
 * tetap terlihat di pratinjau dan bisa diedit admin.
 */
export function bersihkanTempelan(teks) {
  const baris = String(teks ?? '').replace(/\r\n?/g, '\n').split('\n');
  const keluar = [];
  let sudahIsi = false;
  for (const b of baris) {
    if (BARIS_PAGAR_KODE.test(b)) continue;
    if (!sudahIsi) {
      if (!b.trim() || BARIS_KODE.test(b) || BARIS_LOKASI.test(b) || BARIS_WA.test(b)) continue;
      const tanpaKode = b.replace(AWALAN_KODE, '');
      if (!tanpaKode.trim()) continue;
      keluar.push(tanpaKode);
      sudahIsi = true;
      continue;
    }
    keluar.push(b);
  }
  return keluar.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Pisahkan caption dari hashtag. Hashtag boleh di mana saja dalam teks; diangkat
 * keluar dan dideduplikasi tanpa membedakan huruf besar. Baris baru pilihan
 * penulis dipertahankan.
 */
export function pisahCaptionHashtag(teks) {
  const s = String(teks ?? '');
  const lihat = new Set();
  const hashtags = [];
  for (const m of s.matchAll(POLA_HASHTAG)) {
    const tag = m[0].slice(1);
    const kunci = tag.toLowerCase();
    if (lihat.has(kunci)) continue;
    lihat.add(kunci);
    hashtags.push(tag);
  }
  const caption = s
    .replace(POLA_HASHTAG, '')
    .split('\n')
    .map(b => b.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { caption, hashtags };
}

/** Kebalikan pisahCaptionHashtag: caption, baris kosong, lalu hashtag satu baris. */
export function gabungIsi(caption, hashtags) {
  const tags = (hashtags ?? []).map(h => String(h).replace(/^#+/, '').trim()).filter(Boolean).map(h => `#${h}`).join(' ');
  return [String(caption ?? '').trim(), tags].filter(Boolean).join('\n\n');
}

/** Teks bebas (ketikan/tempelan/AI) → isi rapi: tanpa baris sistem, hashtag di baris terakhir. */
export function rapikanIsi(teks) {
  const { caption, hashtags } = pisahCaptionHashtag(bersihkanTempelan(teks));
  return gabungIsi(caption, hashtags);
}

/** Caption FINAL yang disimpan & diposting. `isi` boleh mentah; dirapikan di sini. */
export function susunCaption({ angleNo, properti, isi }) {
  return `${kodeAngle(angleNo)}\n${headerCaption(properti)}\n\n${rapikanIsi(isi)}`;
}

/** Sisa karakter untuk caption + hashtag setelah kode & header — dipakai prompt AI. */
export function anggaranIsi({ angleNo, properti }) {
  return BATAS_THREADS - `${kodeAngle(angleNo)}\n${headerCaption(properti)}\n\n`.length;
}

/**
 * Pemeriksaan satu isi caption sebelum dikirim. `masalah` kosong = boleh kirim.
 * Aturan yang sama dipakai kartu, tabel massal, dan (lewat periksaCaptionAkhir)
 * server — jadi browser tidak pernah meloloskan yang akan ditolak server.
 */
export function periksaIsi({ angleNo, properti, isi }) {
  const { caption, hashtags } = pisahCaptionHashtag(bersihkanTempelan(isi));
  const teks = susunCaption({ angleNo, properti, isi });
  const masalah = [];
  if (!caption) masalah.push('Caption kosong');
  if (hashtags.length !== HASHTAG_WAJIB) masalah.push(`Hashtag ${hashtags.length}/${HASHTAG_WAJIB}`);
  if (teks.length > BATAS_THREADS) masalah.push(`Terlalu panjang ${teks.length}/${BATAS_THREADS} (Threads menolak)`);
  return { teks, panjang: teks.length, jumlahHashtag: hashtags.length, masalah };
}

/** Validasi sisi server untuk baris ber-angle: caption final yang sudah tersusun. */
export function periksaCaptionAkhir(caption, angleNo) {
  const s = String(caption ?? '');
  const masalah = [];
  if (!s.startsWith(`${kodeAngle(angleNo)}\n`)) masalah.push(`caption wajib diawali ${kodeAngle(angleNo)}`);
  const { caption: inti, hashtags } = pisahCaptionHashtag(bersihkanTempelan(s));
  if (!inti) masalah.push('caption kosong');
  if (hashtags.length !== HASHTAG_WAJIB) masalah.push(`hashtag harus ${HASHTAG_WAJIB} (ada ${hashtags.length})`);
  if (s.length > BATAS_THREADS) masalah.push(`terlalu panjang ${s.length}/${BATAS_THREADS}`);
  return masalah;
}

// ─── Judul YouTube ──────────────────────────────────────────────────────────
// Dulu `caption.slice(0, 95)` mentah (schedulerProviders.js). Begitu caption
// diawali header, SEMUA judul jadi "Lokasi : 📍DI. Yogyakarta Whatsapp : 0813…"
// — sudah terjadi pada 81 video sebelum Upload Studio ada (diukur 2026-12-02),
// dan kode AGL di depan akan memperburuknya. Baris sistem dibuang; sisanya
// dirapatkan jadi satu baris. Hashtag TIDAK dibuang (perilaku lama).
export function judulYoutube(caption, cadangan = 'Video Properti') {
  const inti = bersihkanTempelan(caption).replace(/\s+/g, ' ').trim();
  if (!inti) return cadangan;
  // Array.from: memotong per code point, bukan per unit UTF-16 — emoji di
  // posisi ke-95 tidak terbelah jadi karakter rusak.
  return Array.from(inti).slice(0, 95).join('').trim() || cadangan;
}

// ─── Rotasi: "berbeda nyata", bukan "beda satu kata" ─────────────────────────
// Dibawa dari web Daftar Product (lib/content-generator/captionRegen.ts) yang
// sudah terbukti di produksi. Instruksi "jangan mengulang" di prompt hanya
// PERMINTAAN — model bisa dan memang mengembalikan salinan hampir sama. Fungsi
// inilah yang menegakkan aturannya.
//
// Kode angle & baris Lokasi/WhatsApp WAJIB dibuang sebelum dibandingkan: semua
// caption satu properti memakai header yang sama persis, dan tanpa itu setiap
// caption tampak "mirip" satu sama lain.
const BATAS_KATA_SAMA = 0.7;   // Jaccard kata > 0,7 = disusun ulang, bukan baru
const BATAS_HASHTAG_SAMA = 4;  // 4 dari 5 hashtag sama = kombinasinya tidak dibangun ulang

function normalisasiKata(teks) {
  return String(teks ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function himpunanKata(teks) {
  return new Set(normalisasiKata(teks).split(' ').filter(Boolean));
}

function jaccard(a, b) {
  const A = himpunanKata(a);
  const B = himpunanKata(b);
  if (A.size === 0 || B.size === 0) return 0;
  let sama = 0;
  for (const k of A) if (B.has(k)) sama++;
  return sama / (A.size + B.size - sama);
}

/** Teks caption apa pun (tersimpan / tempelan / AI) → {caption, hashtags} tanpa baris sistem. */
export function intiCaption(teks, hashtagsKolom) {
  const { caption, hashtags } = pisahCaptionHashtag(bersihkanTempelan(teks));
  const tambahan = hashtagsKolom ? pisahCaptionHashtag(String(hashtagsKolom)).hashtags : [];
  return { caption, hashtags: [...hashtags, ...tambahan] };
}

/**
 * @param {{caption: string, hashtags: string[]}} kandidat
 * @param {{caption: string, hashtags: string[]}[]} sebelumnya
 * @returns {{mirip: boolean, alasan: string|null, indeks: number}}
 */
export function terlaluMirip(kandidat, sebelumnya) {
  const tagKandidat = (kandidat.hashtags ?? []).map(h => String(h).replace(/^#+/, '').toLowerCase());
  for (let i = 0; i < sebelumnya.length; i++) {
    const lama = sebelumnya[i];
    if (normalisasiKata(kandidat.caption) && normalisasiKata(kandidat.caption) === normalisasiKata(lama.caption)) {
      return { mirip: true, alasan: 'Caption sama persis dengan yang sudah ada.', indeks: i };
    }
    const skor = jaccard(kandidat.caption, lama.caption);
    if (skor > BATAS_KATA_SAMA) {
      return { mirip: true, alasan: `Caption terlalu mirip yang sudah ada (${Math.round(skor * 100)}% kata sama).`, indeks: i };
    }
    const tagLama = new Set((lama.hashtags ?? []).map(h => String(h).replace(/^#+/, '').toLowerCase()));
    const tagSama = tagKandidat.filter(t => tagLama.has(t)).length;
    if (tagSama >= BATAS_HASHTAG_SAMA) {
      return { mirip: true, alasan: `Kombinasi hashtag hampir sama (${tagSama} dari ${tagKandidat.length} berulang).`, indeks: i };
    }
  }
  return { mirip: false, alasan: null, indeks: -1 };
}
