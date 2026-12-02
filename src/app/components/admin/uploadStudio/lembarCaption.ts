// Upload Studio — membaca lembar caption (CSV / Excel) dan mencocokkannya ke
// video bernomor (1.mp4 … N.mp4). Murni: tanpa DOM selain File, tanpa jaringan.
//
// Diadaptasi dari web Daftar Product (client/src/lib/bulkImport.ts) yang sudah
// dipakai di produksi untuk alur yang sama: caption dibuat AI eksternal (Qwen),
// disimpan sebagai tabel bernomor, lalu dicocokkan ke file video. Bedanya di sini:
//   • tata letak MENYAMPING juga dibaca (baris 1 = nomor, baris 2 = caption) —
//     user menyebut "horisontal" untuk formatnya (2026-12-02); dibaca otomatis,
//     tidak perlu memilih;
//   • nama file "AGL-003.mp4" juga dikenali selain "3.mp4".

import Papa from 'papaparse';

export type Sel = string | number | boolean | Date | null | undefined;
export type Lembar = Sel[][];

export function teksSel(sel: Sel): string {
  if (sel === null || sel === undefined) return '';
  if (sel instanceof Date) return sel.toISOString();
  return String(sel).trim();
}

/** CSV dari Excel versi Indonesia memakai ";" — pemisah dideteksi papaparse. BOM dibuang dulu. */
export function bacaCsv(teks: string): Lembar {
  const bersih = teks.replace(/^﻿/, '');
  return Papa.parse<string[]>(bersih, { skipEmptyLines: 'greedy' }).data;
}

export function fileLembar(file: File): boolean {
  return /\.(csv|xlsx)$/i.test(file.name);
}

export function fileVideo(file: File): boolean {
  return file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(file.name);
}

// Pembaca .xlsx dimuat HANYA saat file Excel benar-benar ditaruh — halaman lain
// (dan pengguna yang hanya memakai CSV) tidak pernah membayar ukurannya.
export async function bacaFileLembar(file: File): Promise<Lembar> {
  if (/\.csv$/i.test(file.name)) return bacaCsv(await file.text());
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    return (await readSheet(file)) as Lembar;
  }
  throw new Error('Format tidak didukung. Pakai .csv atau .xlsx (.xls lama tidak didukung — simpan ulang sebagai .xlsx).');
}

function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// "angle" SENGAJA bukan header nomor: di rekap Qwen kolom itu berisi NAMA angle
// ("Before-After"), dan membacanya sebagai nomor akan menggeser semua baris.
const HEADER_NOMOR = new Set(['no', 'nomor', 'number', 'num', 'urutan', 'novideo', 'nomorvideo', 'noangle', 'nomorangle', 'kode', 'kodeangle', 'video', 'file', 'namafile']);

function headerCaption(h: string): boolean {
  const n = normHeader(h);
  return n.includes('caption') || ['keterangan', 'deskripsi', 'description', 'teks', 'text', 'isi'].includes(n);
}

function headerHashtag(h: string): boolean {
  const n = normHeader(h);
  return !n.includes('caption') && (n.includes('hashtag') || n.includes('tagar') || n === 'tags' || n === 'tag');
}

/** Header itu label pendek (≤ 4 kata). Tanpa ini caption pertama yang kebetulan berbunyi "Caption …" dikira header. */
function miripHeader(teks: string): boolean {
  return teks.length > 0 && teks.length <= 30 && teks.split(/\s+/).length <= 4 && !teks.includes('#') && !/^\d+$/.test(teks);
}

/** Nomor dari sel: "10", "AGL-010", "Angle 10", "10.", "10.mp4" → 10. Dua deret angka ("Video 3 v2") ambigu → null. */
export function nomorDariSel(mentah: string): number | null {
  const tanpaEkstensi = mentah.replace(/\.(mp4|mov|m4v|webm)$/i, '');
  const deret = tanpaEkstensi.match(/\d+/g);
  if (!deret || deret.length !== 1) return null;
  const n = Number(deret[0]);
  return Number.isInteger(n) && n >= 1 && n <= 9999 ? n : null;
}

/** Nomor dari nama file video: "7.mp4", "007.mp4", "AGL-007.mp4" → 7. Selain itu null. */
export function nomorDariFile(nama: string): number | null {
  const dasar = nama.replace(/\.[^.]+$/, '').trim();
  const m = /^(?:agl[-_ ]?)?0*(\d{1,4})$/i.exec(dasar);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 ? n : null;
}

export interface PetaKolom {
  no: number | null;
  caption: number | null;
  hashtag: number | null;
}

export interface TataLembar {
  /** Tabel setelah (bila perlu) diputar dari menyamping ke ke-bawah. */
  baris: Lembar;
  menyamping: boolean;
  adaHeader: boolean;
  /** Label pilihan kolom: teks header atau "Kolom A". */
  kolom: string[];
  peta: PetaKolom;
}

function hurufKolom(i: number): string {
  let s = '';
  let n = i;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

function putar(lembar: Lembar): Lembar {
  const lebar = Math.max(0, ...lembar.map(r => r.length));
  return Array.from({ length: lebar }, (_, c) => lembar.map(r => r[c]));
}

function barisBerisi(lembar: Lembar): Lembar {
  return lembar.filter(r => r.some(s => teksSel(s) !== ''));
}

/** Satu deret sel (baris atau kolom) yang sebagian besar berupa nomor pendek. */
function deretNomor(nilai: string[]): boolean {
  const isi = nilai.filter(Boolean);
  if (isi.length < 2) return false;
  const angka = isi.filter(v => v.length <= 12 && nomorDariSel(v) !== null).length;
  return angka / isi.length >= 0.8;
}

function deteksiTegak(lembar: Lembar): Omit<TataLembar, 'baris' | 'menyamping'> {
  const pertama = lembar.find(r => r.some(s => teksSel(s) !== '')) ?? [];
  const lebar = Math.max(0, ...lembar.map(r => r.length));
  const header = Array.from({ length: lebar }, (_, i) => teksSel(pertama[i]));

  // Baris yang memuat nomor pendek ("1", "AGL-001") adalah DATA, bukan header —
  // sekalipun sel caption-nya kebetulan diawali kata "Caption".
  const barisData = header.some(h => h.length <= 8 && nomorDariSel(h) !== null);
  const no = barisData ? -1 : header.findIndex(h => miripHeader(h) && HEADER_NOMOR.has(normHeader(h)));
  const caption = barisData ? -1 : header.findIndex(h => miripHeader(h) && headerCaption(h));
  const hashtag = barisData ? -1 : header.findIndex(h => miripHeader(h) && headerHashtag(h));
  if (no !== -1 || caption !== -1) {
    return {
      adaHeader: true,
      kolom: header.map((h, i) => h || `Kolom ${hurufKolom(i)}`),
      peta: { no: no === -1 ? null : no, caption: caption === -1 ? null : caption, hashtag: hashtag === -1 ? null : hashtag },
    };
  }

  // Tanpa header: kolom pertama yang mayoritas angka = nomor, kolom berteks
  // terpanjang = caption.
  const data = barisBerisi(lembar);
  let tebakNo: number | null = null;
  let tebakCaption: number | null = null;
  let terpanjang = 0;
  for (let i = 0; i < lebar; i++) {
    const nilai = data.map(r => teksSel(r[i]));
    if (tebakNo === null && deretNomor(nilai)) { tebakNo = i; continue; }
    const isi = nilai.filter(Boolean);
    if (isi.length === 0) continue;
    const rata = isi.reduce((s, v) => s + v.length, 0) / isi.length;
    if (rata > terpanjang) { terpanjang = rata; tebakCaption = i; }
  }
  return {
    adaHeader: false,
    kolom: Array.from({ length: lebar }, (_, i) => `Kolom ${hurufKolom(i)}`),
    peta: { no: tebakNo, caption: tebakCaption, hashtag: null },
  };
}

/**
 * Kenali tata letak. Ke-bawah (satu baris = satu video) didahulukan; kalau tidak
 * ada kolom nomor tapi ADA baris yang isinya nomor 1, 2, 3 …, tabel diputar dulu.
 */
export function deteksiTata(lembar: Lembar): TataLembar {
  const tegak = deteksiTegak(lembar);
  if (tegak.peta.no !== null && tegak.peta.caption !== null) {
    return { baris: lembar, menyamping: false, ...tegak };
  }
  const adaBarisNomor = barisBerisi(lembar).some(r => {
    // Sel pertama boleh berupa label ("No") — abaikan saat menilai barisnya.
    const nilai = r.map(teksSel);
    return deretNomor(miripHeader(nilai[0]) ? nilai.slice(1) : nilai);
  });
  if (adaBarisNomor) {
    const diputar = putar(lembar);
    const samping = deteksiTegak(diputar);
    if (samping.peta.no !== null && samping.peta.caption !== null) {
      return { baris: diputar, menyamping: true, ...samping };
    }
  }
  return { baris: lembar, menyamping: false, ...tegak };
}

// Sel hashtag boleh "#a #b #c" atau "a, b, c" — keduanya jadi "#a #b #c".
function rapikanSelHashtag(teks: string): string {
  return teks
    .split(/[\s,;]+/)
    .map(t => t.replace(/^#+/, '').trim())
    .filter(Boolean)
    .map(t => `#${t}`)
    .join(' ');
}

export interface EntriLembar {
  /** null = sel nomornya tidak berisi angka yang bisa dipakai. */
  no: number | null;
  nomorMentah: string;
  /** Caption + hashtag sebagai satu teks yang bisa diedit. */
  teks: string;
}

export function ambilEntri(tata: TataLembar): EntriLembar[] {
  const { peta, baris } = tata;
  if (peta.no === null || peta.caption === null) return [];
  const awal = baris.findIndex(r => r.some(s => teksSel(s) !== ''));
  const isi = baris.slice(tata.adaHeader ? awal + 1 : Math.max(awal, 0));
  const keluar: EntriLembar[] = [];
  for (const r of isi) {
    const nomorMentah = teksSel(r[peta.no]);
    const caption = teksSel(r[peta.caption]);
    const tags = peta.hashtag !== null ? rapikanSelHashtag(teksSel(r[peta.hashtag])) : '';
    if (!nomorMentah && !caption && !tags) continue;
    keluar.push({ no: nomorDariSel(nomorMentah), nomorMentah, teks: [caption, tags].filter(Boolean).join('\n\n') });
  }
  return keluar;
}

export interface BarisCocok<F> {
  no: number;
  file: F | null;
  /** Teks caption dari lembar (null = tidak ada di lembar). */
  teks: string | null;
  /** Masalah struktural yang membuat baris ini tidak bisa dikirim. */
  masalah: string[];
}

export interface HasilCocok<F> {
  baris: BarisCocok<F>[];
  /** File video yang namanya bukan nomor. */
  fileTakDikenal: F[];
  /** Baris lembar yang sel nomornya tidak bisa dibaca. */
  entriTanpaNomor: EntriLembar[];
}

export function cocokkan<F extends { name: string }>(files: F[], entri: EntriLembar[]): HasilCocok<F> {
  const filePerNo = new Map<number, F[]>();
  const fileTakDikenal: F[] = [];
  for (const f of files) {
    const n = nomorDariFile(f.name);
    if (n === null) fileTakDikenal.push(f);
    else filePerNo.set(n, [...(filePerNo.get(n) ?? []), f]);
  }
  const entriPerNo = new Map<number, EntriLembar[]>();
  const entriTanpaNomor: EntriLembar[] = [];
  for (const e of entri) {
    if (e.no === null) entriTanpaNomor.push(e);
    else entriPerNo.set(e.no, [...(entriPerNo.get(e.no) ?? []), e]);
  }

  const nomor = [...new Set([...filePerNo.keys(), ...entriPerNo.keys()])].sort((a, b) => a - b);
  const baris: BarisCocok<F>[] = nomor.map(no => {
    const fs = filePerNo.get(no) ?? [];
    const es = entriPerNo.get(no) ?? [];
    const masalah: string[] = [];
    if (fs.length === 0) masalah.push('Video tidak ada');
    if (fs.length > 1) masalah.push(`Nomor video ganda (${fs.map(f => f.name).join(', ')})`);
    if (es.length > 1) masalah.push('Nomor ganda di file caption');
    return { no, file: fs[0] ?? null, teks: es[0]?.teks ?? null, masalah };
  });
  return { baris, fileTakDikenal, entriTanpaNomor };
}
