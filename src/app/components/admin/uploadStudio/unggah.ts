// Upload Studio — jalur unggah satu video: poster di browser → presign R2 →
// PUT langsung ke R2 (dengan progres) → catat ke D1.
//
// Memakai endpoint yang SAMA dengan panel "Upload video manual" di Konten Agent
// (r2-sign.js + agent-videos POST), jadi tidak ada jalur penyimpanan kedua yang
// harus dijaga sinkron. Bedanya hanya dua hal: progres per file (XHR, karena
// fetch tidak bisa melaporkan progres unggah) dan nomor angle.
//
// Unggah dan catat SENGAJA dua langkah terpisah: tabel massal mengunggah 3 file
// sekaligus tapi mencatat BERURUTAN menurut nomor angle, supaya urutan antrean di
// Konten Agent = urutan angle walau file selesai acak (lihat DialogUnggahMassal).

import { bacaJson } from '../../../../lib/api';
import { buatPosterDariVideo } from '../../../lib/posterVideo';

export const UNGGAH_SEKALIGUS = 3;

export interface HasilUnggah {
  key: string;
  publicUrl: string;
  posterUrl: string | null;
  durationSec: number;
  width: number;
  height: number;
  bytes: number;
  format: string;
}

interface Presign {
  key: string; posterKey: string;
  uploadUrl: string; posterUploadUrl: string;
  publicUrl: string; posterPublicUrl: string;
}

function putDenganProgres(url: string, isi: Blob, tipe: string, onProgres: (persen: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', tipe);
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgres(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
      ? resolve()
      : reject(new Error(`Unggah video gagal (HTTP ${xhr.status}).`)));
    xhr.onerror = () => reject(new Error('Unggah video gagal — koneksi terputus.'));
    xhr.ontimeout = () => reject(new Error('Unggah video gagal — waktu habis.'));
    xhr.send(isi);
  });
}

/** Unggah file ke R2 bucket sbp-video. Belum mencatat apa pun ke D1. */
export async function unggahKeR2(file: File, propertyId: number, onProgres: (persen: number) => void): Promise<HasilUnggah> {
  const poster = await buatPosterDariVideo(file);

  const pres = await fetch('/api/admin/viralframe/r2-sign', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ property_id: propertyId }),
  });
  const presJson = await bacaJson<Presign>(pres);
  if (!presJson.success || !presJson.data) throw new Error(presJson.error ?? 'Gagal menyiapkan unggahan.');
  const p = presJson.data;

  await putDenganProgres(p.uploadUrl, file, file.type || 'video/mp4', onProgres);

  // Sampul gagal TIDAK membatalkan videonya — sama dengan PanelUnggahAgent.
  let posterUrl: string | null = null;
  try {
    const putPoster = await fetch(p.posterUploadUrl, { method: 'PUT', body: poster.posterBlob, headers: { 'Content-Type': 'image/jpeg' } });
    if (putPoster.ok) posterUrl = p.posterPublicUrl;
  } catch { /* video tetap tercatat tanpa sampul */ }

  return {
    key: p.key,
    publicUrl: p.publicUrl,
    posterUrl,
    durationSec: poster.durationSec,
    width: poster.width,
    height: poster.height,
    bytes: file.size,
    format: (file.name.split('.').pop() ?? 'mp4').toLowerCase(),
  };
}

/** Catat video yang sudah ada di R2 ke antrean agent. `caption` = caption final (captionStudio.susunCaption). */
export async function catatVideo(args: {
  characterId: number;
  propertyId: number;
  angleNo: number;
  caption: string;
  hasil: HasilUnggah;
}): Promise<{ id: number; angle_code: string }> {
  const { hasil } = args;
  const res = await fetch('/api/admin/viralframe/agent-videos', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      character_id: args.characterId,
      property_id: args.propertyId,
      storage: 'r2',
      r2_key: hasil.key,
      cloudinary_url: hasil.publicUrl,
      poster_url: hasil.posterUrl,
      caption: args.caption,
      hashtags: null,
      duration_sec: hasil.durationSec,
      width: hasil.width,
      height: hasil.height,
      bytes: hasil.bytes,
      format: hasil.format,
      angle_no: args.angleNo,
    }),
  });
  const json = await bacaJson<{ id: number; angle_code: string }>(res);
  if (!json.success || !json.data || typeof json.data.id !== 'number') {
    throw new Error(json.error ?? `Gagal mencatat video (HTTP ${res.status}).`);
  }
  return json.data;
}

/** Jalankan `kerja` untuk tiap item, paling banyak `batas` sekaligus, berurutan menurut indeks. */
export async function jalankanBertahap<T>(items: T[], batas: number, kerja: (item: T) => Promise<void>): Promise<void> {
  let berikut = 0;
  const jalur = Array.from({ length: Math.min(batas, items.length) }, async () => {
    while (berikut < items.length) {
      const item = items[berikut++];
      await kerja(item);
    }
  });
  await Promise.all(jalur);
}

export function pesanGalat(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
