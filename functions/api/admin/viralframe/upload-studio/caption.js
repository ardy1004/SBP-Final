// POST /api/admin/viralframe/upload-studio/caption
//   Body: { property_id, angle_no?, hindari?: string[] }
//   → { isi, peringatan: string[], masih_mirip: boolean, provider }
//
// Generate SATU caption + TEPAT 5 hashtag untuk video properti (Upload Studio,
// 2026-12-02). Tidak menyimpan apa pun — caption baru masuk DB saat admin
// mengirim videonya.
//
// ROTASI DITEGAKKAN DI SINI, BUKAN DI PROMPT. Pola dari web Daftar Product
// (app/api/content-generator/caption/route.ts) yang sudah terbukti: prompt
// memang meminta variasi dan memuat daftar yang harus dihindari, tapi model bisa
// dan memang mengembalikan salinan hampir sama. terlaluMirip() (captionStudio.js)
// yang memutuskan; maksimal 3 percobaan, dan percobaan yang ditolak ditaruh di
// depan daftar hindari supaya percobaan berikutnya tahu apa yang barusan gagal.
//
// Pembanding = caption SEMUA video properti ini di SEMUA agent (termasuk Sampah)
// + `hindari` dari browser (caption di kartu/batch yang belum terkirim). Lintas
// agent itu wajib: properti yang sama memang disebar ke banyak agent.
//
// FAKTA HANYA DARI D1. Halusinasi "dekat UGM" / "fully furnished" di masa lalu
// berakar pada kode yang membuang data yang ADA (memori project_viralframe_akurasi_fakta),
// jadi deskripsi dikirim cukup panjang, dan angka di caption yang tidak ada di data
// dilaporkan sebagai peringatan (bukan diblokir — "2,65M" vs "2.650.000.000"
// kadang ditulis berbeda).
//
// Anggaran waktu: Worker dibunuh di 30 detik wall-clock. Total ≤ 25 detik,
// tiap panggilan dibatasi sisa anggaran, dan panggilan baru tidak dimulai bila
// sisanya < 4 detik.
// Auth: _middleware.js

import { jsonOk, jsonError, handleOptions } from '../../../_shared/response.js';
import { getProviderKey, callChatCompletion, PROVIDERS } from '../../../../_lib/aiProviders.js';
import { hargaTampil } from '../../../../_lib/hargaTampil.js';
import {
  HASHTAG_WAJIB, angleSah, anggaranIsi, bersihkanTempelan, gabungIsi,
  intiCaption, periksaIsi, pisahCaptionHashtag, terlaluMirip,
} from '../../../../_lib/captionStudio.js';

// DeepSeek dulu, sama dengan generate-description.js: berbayar murah & stabil.
// Gemini free tier dijatah PER MODEL dan kecil (memori Gemini quota) — cocok
// sebagai cadangan, tidak sebagai jalur utama untuk 20 caption sekaligus.
const URUTAN_PROVIDER = ['deepseek', 'gemini', 'mistral', 'groq'];
const MAKS_PERCOBAAN = 3;
const ANGGARAN_MS = 25_000;
const SISA_MINIMAL_MS = 4_000;
const BATAS_PANGGILAN_MS = 14_000;
const RIWAYAT_MAKS = 60;      // caption lama yang dibandingkan (semua dicek)
const HINDARI_DI_PROMPT = 10; // yang ditulis ke prompt — cukup untuk menunjukkan "sudah dipakai"
const HINDARI_KLIEN_MAKS = 60;

function rupiah(n) {
  if (!n || n <= 0) return null;
  if (n >= 1_000_000_000) return `Rp ${(n / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')} Miliar`;
  if (n >= 1_000_000) return `Rp ${(n / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')} Juta`;
  return `Rp ${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function potongKata(s, maks) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= maks) return t;
  const cut = t.lastIndexOf(' ', maks);
  return t.slice(0, cut > 0 ? cut : maks);
}

/** Baris-baris FAKTA untuk prompt. Field kosong dilewati, bukan ditulis "tidak ada". */
function susunFakta(p) {
  const h = hargaTampil(p);
  const baris = [
    ['Judul listing', p.title],
    ['Jenis', p.jenis_properti],
    ['Tujuan', p.tujuan === 'disewa' ? 'disewakan' : p.tujuan === 'dijual_disewa' ? 'dijual atau disewakan' : 'dijual'],
    ['Harga', h.utama ? `${rupiah(h.utama)}${h.satuan}${p.nego ? ' (bisa nego)' : ''}` : null],
    ['Harga sewa', h.sewa && h.jual ? `${rupiah(h.sewa)}/tahun` : null],
    ['Lokasi', [p.kelurahan, p.kecamatan, p.kabupaten].filter(Boolean).join(', ')],
    ['Luas tanah', p.luas_tanah ? `${p.luas_tanah} m²` : null],
    ['Luas bangunan', p.luas_bangunan ? `${p.luas_bangunan} m²` : null],
    ['Kamar tidur', p.jumlah_kamar_tidur || null],
    ['Kamar mandi', p.jumlah_kamar_mandi || null],
    ['Lantai', p.lantai || null],
    ['Lebar jalan', p.lebar_jalan_m ? `${p.lebar_jalan_m} m` : null],
    ['Legalitas', p.legalitas],
    ['Perabot', p.furnished],
    ['Deskripsi', potongKata(p.deskripsi, 1500)],
    ['Info tambahan', potongKata(p.info_tambahan, 400)],
  ];
  return baris.filter(([, v]) => v != null && String(v).trim() !== '').map(([k, v]) => `- ${k}: ${v}`).join('\n');
}

function susunPrompt({ fakta, hindari, anggaran, jenis }) {
  const daftar = hindari.slice(0, HINDARI_DI_PROMPT)
    .map((c, i) => `${i + 1}. "${c.caption.replace(/\s+/g, ' ')}" | ${c.hashtags.map(t => `#${t}`).join(' ')}`)
    .join('\n');
  const blokHindari = daftar
    ? `\nCAPTION YANG SUDAH DIPAKAI UNTUK PROPERTI INI — DILARANG MENGULANG. Caption baru WAJIB berbeda nyata (sudut pandang, kalimat pembuka, dan alur yang lain — bukan sekadar tukar satu kata). Kombinasi hashtag WAJIB berbeda: boleh sama maksimal 2 hashtag paling relevan, sisanya baru.\n${daftar}\n`
    : '';
  const system = 'Kamu copywriter media sosial properti Indonesia. Kamu menulis caption video pendek (TikTok, Instagram Reels, YouTube Shorts, Threads, Facebook) yang membuat calon pembeli tertarik lalu menghubungi lewat WhatsApp. Kamu HANYA memakai fakta dari DATA yang diberikan.';
  const user = `Tulis SATU caption baru dan TEPAT ${HASHTAG_WAJIB} hashtag untuk video ${jenis || 'properti'} berikut.

DATA PROPERTI (satu-satunya sumber fakta):
${fakta}
${blokHindari}
ATURAN WAJIB:
- Bahasa Indonesia, informatif dan menarik, kalimat pembuka yang kuat.
- Sertakan 2-4 emoji yang relevan, menyatu dengan kalimat.
- Akhiri dengan ajakan menghubungi lewat WhatsApp, TANPA menulis nomornya.
- JANGAN menulis baris "Lokasi :", nomor WhatsApp, atau kode angle (AGL-…) — sistem menambahkannya otomatis.
- DILARANG mengarang: kampus, landmark, fasilitas, promo, diskon, "gratis notaris/pajak", ROI, atau angka apa pun yang TIDAK ada di DATA.
- Field "caption" TANPA hashtag. Field "hashtags" berisi TEPAT ${HASHTAG_WAJIB} hashtag unik yang relevan, tanpa spasi, tanpa tanda #, gaya CamelCase (contoh: KostJogja).
- Caption + ${HASHTAG_WAJIB} hashtag totalnya MAKSIMAL ${anggaran} karakter (termasuk emoji dan spasi). Lebih pendek lebih baik.

Balas HANYA JSON valid tanpa penjelasan apa pun:
{"caption": "…", "hashtags": ["…", "…", "…", "…", "…"]}`;
  return { system, user };
}

function bacaJsonModel(raw) {
  let t = String(raw ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (!t.startsWith('{')) {
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a >= 0 && b > a) t = t.slice(a, b + 1);
  }
  try {
    const o = JSON.parse(t);
    const caption = typeof o?.caption === 'string' ? o.caption : '';
    const hashtags = Array.isArray(o?.hashtags) ? o.hashtags.filter(h => typeof h === 'string') : [];
    return caption.trim() ? { caption, hashtags } : null;
  } catch {
    return null;
  }
}

/** Rapikan hasil model ke bentuk kontrak, atau jelaskan kenapa tidak bisa. */
function tegakkanKontrak(hasil) {
  // Hashtag yang terselip di teks caption ikut dihitung, lalu dideduplikasi.
  const dariCaption = pisahCaptionHashtag(bersihkanTempelan(hasil.caption));
  const lihat = new Set();
  const tags = [];
  for (const raw of [...hasil.hashtags, ...dariCaption.hashtags]) {
    const tag = String(raw).replace(/^#+/, '').replace(/\s+/g, '').replace(/[^\p{L}\p{N}_]/gu, '');
    if (!tag || lihat.has(tag.toLowerCase())) continue;
    lihat.add(tag.toLowerCase());
    tags.push(tag);
  }
  if (tags.length < HASHTAG_WAJIB) return { nilai: null, alasan: `AI memberi ${tags.length} hashtag, seharusnya ${HASHTAG_WAJIB}.` };
  if (!dariCaption.caption) return { nilai: null, alasan: 'Caption kosong.' };
  // Lebih dari 5: ambil 5 pertama (urutan model = urutan relevansi). Memperbaiki
  // lebih murah daripada membakar satu panggilan lagi.
  return { nilai: { caption: dariCaption.caption, hashtags: tags.slice(0, HASHTAG_WAJIB) }, alasan: null };
}

/** Angka di caption yang tidak muncul di data — peringatan anti-halusinasi. */
function angkaAsing(caption, fakta) {
  const dikenal = new Set(fakta.match(/\d+/g) ?? []);
  return [...new Set(caption.match(/\d+/g) ?? [])].filter(n => !dikenal.has(n));
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const mulai = Date.now();
  const sisa = () => ANGGARAN_MS - (Date.now() - mulai);

  let body;
  try { body = await request.json(); } catch { return jsonError('Body JSON tidak valid', 400); }
  const propertyId = parseInt(body?.property_id, 10);
  if (!Number.isInteger(propertyId) || propertyId <= 0) return jsonError('property_id wajib', 422);
  const angleNo = angleSah(Number(body?.angle_no)) ? Number(body.angle_no) : 999;

  const p = await env.DB.prepare(
    `SELECT id, title, jenis_properti, tujuan, harga, harga_sewa_tahun, nego,
            jumlah_kamar_tidur, jumlah_kamar_mandi, luas_tanah, luas_bangunan, lantai,
            lebar_jalan_m, legalitas, furnished, kelurahan, kecamatan, kabupaten, provinsi,
            deskripsi, info_tambahan
       FROM properties WHERE id = ?`
  ).bind(propertyId).first().catch(() => null);
  if (!p) return jsonError('Properti tidak ditemukan', 404);

  const riwayat = await env.DB.prepare(
    `SELECT caption, hashtags FROM viralframe_agent_videos
      WHERE property_id = ? AND caption IS NOT NULL
      ORDER BY id DESC LIMIT ?`
  ).bind(propertyId, RIWAYAT_MAKS).all().catch(() => ({ results: [] }));

  const dariKlien = (Array.isArray(body?.hindari) ? body.hindari : [])
    .filter(s => typeof s === 'string' && s.trim())
    .slice(0, HINDARI_KLIEN_MAKS)
    .map(s => intiCaption(s.slice(0, 1500)));
  const dariDb = (riwayat.results ?? []).map(r => intiCaption(r.caption, r.hashtags)).filter(c => c.caption);
  // Yang di layar (belum terkirim) dulu: itulah yang paling mungkin bertetangga
  // di antrean, jadi paling penting untuk dihindari di prompt.
  const hindari = [...dariKlien, ...dariDb];

  const fakta = susunFakta(p);
  // Sisakan 30 karakter: model sering salah hitung, dan emoji terhitung 2.
  const anggaran = Math.max(120, anggaranIsi({ angleNo, properti: p }) - 30);

  const ditolak = [];
  let diterima = null;
  let terakhir = null;
  let alasanTerakhir = null;
  let providerDipakai = null;
  const gagalProvider = [];

  for (let percobaan = 0; percobaan < MAKS_PERCOBAAN && !diterima; percobaan++) {
    if (sisa() < SISA_MINIMAL_MS) break;
    const { system, user } = susunPrompt({ fakta, hindari: [...ditolak, ...hindari], anggaran, jenis: p.jenis_properti });

    let mentah = null;
    for (const provider of URUTAN_PROVIDER) {
      if (sisa() < SISA_MINIMAL_MS) break;
      const apiKey = await getProviderKey(env, provider);
      if (!apiKey) continue;
      const r = await callChatCompletion({
        provider, apiKey, model: PROVIDERS[provider].defaultModel,
        systemPrompt: system, userPrompt: user,
        // 0,9: keragaman kata adalah tujuan utamanya di sini.
        // maxTokens 1500, BUKAN ±700 yang cukup untuk caption: Groq kini memakai
        // gpt-oss-120b (model reasoning) yang menghabiskan token untuk berpikir
        // dulu — dengan 700 ia membalas content KOSONG (terukur 2/2, 2026-12-02).
        maxTokens: 1500, temperature: 0.9,
        timeoutMs: Math.min(BATAS_PANGGILAN_MS, sisa() - 1_000),
        reasoningEffort: provider === 'gemini' ? 'none' : provider === 'groq' ? 'low' : undefined,
      });
      if (!r.ok) { gagalProvider.push(`${provider}: ${String(r.error ?? '').slice(0, 100)}`); continue; }
      mentah = r.content;
      providerDipakai = provider;
      break;
    }
    if (mentah == null) break;

    const hasil = bacaJsonModel(mentah);
    if (!hasil) { alasanTerakhir = 'AI tidak membalas JSON yang bisa dibaca.'; continue; }
    const kontrak = tegakkanKontrak(hasil);
    if (!kontrak.nilai) { alasanTerakhir = kontrak.alasan; continue; }

    const isi = gabungIsi(kontrak.nilai.caption, kontrak.nilai.hashtags);
    const cek = periksaIsi({ angleNo, properti: p, isi });
    if (cek.masalah.length > 0) { alasanTerakhir = cek.masalah.join('; '); continue; }

    terakhir = kontrak.nilai;
    const vonis = terlaluMirip(kontrak.nilai, hindari);
    if (vonis.mirip) {
      alasanTerakhir = vonis.alasan;
      ditolak.unshift(kontrak.nilai);
    } else {
      diterima = kontrak.nilai;
    }
  }

  if (!diterima && !terakhir) {
    // Tanpa satu pun API key = salah konfigurasi (422), bukan layanan AI gagal (502).
    if (gagalProvider.length === 0 && providerDipakai == null && alasanTerakhir == null) {
      return jsonError('Belum ada API key AI. Isi di Pengaturan → AI Providers.', 422);
    }
    return jsonError(
      `AI belum memberi caption yang bisa dipakai${alasanTerakhir ? ` (${alasanTerakhir})` : ''}.${gagalProvider.length ? ` ${gagalProvider.join(' | ')}` : ''} Coba lagi.`.slice(0, 480),
      502,
    );
  }

  // Percobaan habis tapi ada kandidat yang sah selain kemiripannya: serahkan
  // dengan tanda, jangan buang panggilan yang sudah dibayar. Admin memutuskan.
  const hasilAkhir = diterima ?? terakhir;
  const masihMirip = !diterima;
  const peringatan = [];
  if (masihMirip && alasanTerakhir) peringatan.push(`${alasanTerakhir} Klik Generate lagi untuk versi yang lebih berbeda.`);
  const asing = angkaAsing(hasilAkhir.caption, fakta);
  if (asing.length > 0) peringatan.push(`Cek angka yang tidak ada di data properti: ${asing.join(', ')}.`);

  return jsonOk({
    isi: gabungIsi(hasilAkhir.caption, hasilAkhir.hashtags),
    peringatan,
    masih_mirip: masihMirip,
    provider: providerDipakai,
  });
}

export async function onRequestOptions() { return handleOptions(); }
