// Upload Studio — satu kartu properti (2026-12-02).
//
// Isi kartu sesuai konsep user: foto + badge, kode listing, judul (bisa disalin),
// harga, kotak video (klik / seret), kotak caption + 5 hashtag (manual / Generate
// AI berotasi). Kode angle + baris Lokasi/WhatsApp tampil terkunci di atas kotak
// caption dan ikut tersalin & tersimpan — aturannya di functions/_lib/captionStudio.js.
//
// Satu video → diisi langsung di kartu. Banyak video dan/atau file Excel/CSV →
// dioper ke DialogUnggahMassal lewat onMassal().

import { useRef, useState } from 'react';
import { Copy, Upload, X, Sparkles, Send, Layers, Lock, CheckCircle2, Loader2, ImageOff, Film } from 'lucide-react';
import type { PropertiStudio, RingkasanStudio } from '../../../../lib/api';
import { formatRupiah, generateCaptionStudio } from '../../../../lib/api';
import { fotoUkuran, pakaiCadangan } from '../../../../lib/img';
import { hargaTampil } from '../../../../../functions/_lib/hargaTampil.js';
import {
  BATAS_THREADS, HASHTAG_WAJIB, headerCaption, kodeAngle, periksaIsi,
} from '../../../../../functions/_lib/captionStudio.js';
import { fileLembar, fileVideo } from './lembarCaption';

export type StatusDraf = 'diam' | 'unggah' | 'catat' | 'terkirim' | 'galat';

/** Isian satu kartu. Disimpan di halaman (per id properti), jadi tidak hilang saat filter berganti. */
export interface DrafKartu {
  file: File | null;
  isi: string;
  status: StatusDraf;
  progres: number;
  galat: string | null;
  peringatan: string[];
  membuat: boolean;
  /** Kode angle video terakhir yang berhasil dikirim dari kartu ini. */
  terkirimKode: string | null;
}

export function drafKosong(): DrafKartu {
  return { file: null, isi: '', status: 'diam', progres: 0, galat: null, peringatan: [], membuat: false, terkirimKode: null };
}

/** Terapkan perubahan di atas draf TERBARU. Edit setelah terkirim/gagal = mulai unggahan baru. */
export function gabungDraf(dasar: DrafKartu, ubah: Partial<DrafKartu>): DrafKartu {
  const status = ubah.status ?? (dasar.status === 'terkirim' || dasar.status === 'galat' ? 'diam' : dasar.status);
  return { ...dasar, galat: null, ...ubah, status };
}

export function sedangSibuk(d: DrafKartu | undefined): boolean {
  return d?.status === 'unggah' || d?.status === 'catat';
}

/** Apa yang akan dikirim kartu ini, dan apa yang masih menghalangi. Dipakai tombol kartu & "Kirim Semua". */
export function periksaKartu(p: PropertiStudio, r: RingkasanStudio | undefined, d: DrafKartu | undefined) {
  const angleNo = (r?.angle_terakhir ?? 0) + 1;
  const cek = periksaIsi({ angleNo, properti: p, isi: d?.isi ?? '' });
  const masalah = [...(d?.file ? [] : ['Pilih video']), ...cek.masalah];
  return { angleNo, ...cek, masalah };
}

const JENIS_WARNA: Record<string, string> = {
  rumah: '#1565C0', kost: '#7C3AED', villa: '#10B981', tanah: '#F5A623', hotel: '#EF4444',
  apartment: '#0891B2', homestay: '#059669', gudang: '#78716C', komersial: '#DC2626', ruko: '#B45309',
};

function sampul(key: string | null): { src: string; cadangan: string[] } | null {
  if (!key) return null;
  if (/^https?:\/\//i.test(key)) return { src: key, cadangan: [] };
  const dasar = `/api/media?key=${encodeURIComponent(key)}`;
  // Foto properti WAJIB lewat varian R2 tetap (fotoUkuran), bukan transformasi
  // Cloudflare — kuota 5.000/bulan sudah pernah habis (CLAUDE.md). Nama yang
  // tidak cocok pola varian disajikan apa adanya, BUKAN dilempar ke cfImg.
  const src = /^\/api\/media\?key=property-photos%2F[^%?&#]+$/.test(dasar) ? fotoUkuran(dasar, 640) : dasar;
  return { src, cadangan: [dasar, `/api/admin/media?key=${encodeURIComponent(key)}`] };
}

function Lencana({ teks, warna }: { teks: string; warna: string }) {
  return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold text-white shadow-sm" style={{ background: warna }}>{teks}</span>;
}

export default function KartuUnggah({ properti: p, ringkasan, draf, tujuanNama, onUbah, onKirim, onMassal, nonaktif }: {
  properti: PropertiStudio;
  ringkasan: RingkasanStudio | undefined;
  draf: DrafKartu | undefined;
  tujuanNama: string;
  onUbah: (ubah: Partial<DrafKartu>) => void;
  onKirim: () => void;
  onMassal: (fileAwal: File[]) => void;
  /** Saat tabel massal terbuka / tujuan belum siap. */
  nonaktif: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [seret, setSeret] = useState(false);
  const [disalin, setDisalin] = useState<string | null>(null);
  const d = draf ?? drafKosong();
  const sibuk = sedangSibuk(d);
  const cek = periksaKartu(p, ringkasan, d);
  const foto = sampul(p.cover_url);
  const h = hargaTampil(p);
  const sold = p.status_sold === 1 || p.status_publish === 'sold';

  const salin = async (teks: string, label: string) => {
    try {
      await navigator.clipboard.writeText(teks);
      setDisalin(label);
      setTimeout(() => setDisalin(null), 1800);
    } catch {
      onUbah({ galat: 'Browser menolak akses clipboard.' });
    }
  };

  const terimaFile = (list: FileList | null) => {
    const files = list ? Array.from(list) : [];
    const video = files.filter(fileVideo);
    const lembar = files.filter(fileLembar);
    if (video.length === 1 && lembar.length === 0) { onUbah({ file: video[0] }); return; }
    if (video.length + lembar.length > 0) { onMassal(files); return; }
    onUbah({ galat: 'Pilih file video (mp4/mov), atau file caption .csv/.xlsx untuk unggah massal.' });
  };

  const generate = async () => {
    onUbah({ membuat: true, peringatan: [] });
    const r = await generateCaptionStudio({ property_id: p.id, angle_no: cek.angleNo, hindari: d.isi.trim() ? [d.isi] : [] });
    if (r.success && r.data && typeof r.data.isi === 'string') {
      onUbah({ membuat: false, isi: r.data.isi, peringatan: Array.isArray(r.data.peringatan) ? r.data.peringatan : [] });
    } else {
      onUbah({ membuat: false, galat: r.error ?? 'Gagal generate caption.' });
    }
  };

  return (
    <div className={`bg-white rounded-2xl border shadow-sm overflow-hidden flex flex-col ${sold ? 'border-red-100' : 'border-gray-100'}`}>
      {/* Foto + badge */}
      <div className="relative aspect-[16/10] bg-gray-100">
        {foto ? (
          <img src={foto.src} alt={p.title} loading="lazy" className="w-full h-full object-cover"
            onError={e => pakaiCadangan(e, ...foto.cadangan)} />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-gray-300"><ImageOff size={28} /></div>
        )}
        <div className="absolute top-2 left-2 flex flex-wrap gap-1">
          <Lencana teks={p.jenis_properti} warna={JENIS_WARNA[p.jenis_properti] ?? '#64748B'} />
          {sold && <Lencana teks="SOLD" warna="#DC2626" />}
          {p.badge_premium === 1 && <Lencana teks="Premium" warna="#B45309" />}
          {p.badge_featured === 1 && <Lencana teks="Featured" warna="#1565C0" />}
          {p.badge_hot === 1 && <Lencana teks="Hot" warna="#EA580C" />}
          {p.properti_pilihan === 1 && <Lencana teks="Pilihan" warna="#059669" />}
        </div>
        <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-semibold flex items-center gap-1">
          <Film size={11} /> {ringkasan?.jumlah_video ?? 0} video
          {(ringkasan?.angle_terakhir ?? 0) > 0 && <span className="opacity-80">· terakhir {kodeAngle(ringkasan!.angle_terakhir)}</span>}
        </div>
      </div>

      <div className="p-3 space-y-2.5 flex-1 flex flex-col">
        {/* Identitas properti */}
        <div className="space-y-0.5">
          <div className="text-[11px] font-mono text-[#64748B]">{p.kode_listing}</div>
          <div className="flex items-start gap-1">
            <p className="flex-1 text-sm font-semibold text-[#0F172A] leading-snug line-clamp-2" title={p.title}>{p.title}</p>
            <button type="button" onClick={() => salin(p.title, 'Judul')} title="Salin judul"
              className="p-1 rounded-lg text-[#94A3B8] hover:text-[#1565C0] hover:bg-[#F0F7FF] flex-shrink-0">
              <Copy size={14} />
            </button>
          </div>
          <div className="text-sm font-bold text-[#1565C0]">
            {h.utama != null ? `${formatRupiah(h.utama)}${h.satuan}` : 'Harga belum diisi'}
            {h.sewa != null && h.jual != null && <span className="ml-1.5 text-[11px] font-medium text-[#64748B]">· sewa {formatRupiah(h.sewa)}/tahun</span>}
          </div>
        </div>

        {/* Kotak video */}
        <input ref={inputRef} type="file" accept="video/*,.csv,.xlsx" multiple className="hidden"
          onChange={e => { terimaFile(e.target.files); e.target.value = ''; }} />
        <div role="button" tabIndex={0}
          onClick={() => !sibuk && !nonaktif && inputRef.current?.click()}
          onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !sibuk && !nonaktif) inputRef.current?.click(); }}
          onDragOver={e => { e.preventDefault(); if (!sibuk && !nonaktif) setSeret(true); }}
          onDragLeave={() => setSeret(false)}
          onDrop={e => { e.preventDefault(); setSeret(false); if (!sibuk && !nonaktif) terimaFile(e.dataTransfer.files); }}
          className={`rounded-xl border-2 border-dashed px-3 py-2.5 text-center text-xs transition-colors ${
            seret ? 'border-[#1565C0] bg-[#F0F7FF]' : 'border-gray-200'
          } ${sibuk || nonaktif ? 'opacity-60 pointer-events-none' : 'cursor-pointer hover:border-[#1565C0]/60'}`}>
          {d.file ? (
            <div className="flex items-center justify-center gap-2 text-[#0F172A]">
              <Film size={14} className="text-[#1565C0] flex-shrink-0" />
              <span className="truncate max-w-[12rem]">{d.file.name}</span>
              <span className="text-[#94A3B8] flex-shrink-0">{(d.file.size / 1024 / 1024).toFixed(1)} MB</span>
              {!sibuk && (
                <button type="button" title="Lepas video" className="text-[#94A3B8] hover:text-red-600"
                  onClick={e => { e.stopPropagation(); onUbah({ file: null }); }}>
                  <X size={13} />
                </button>
              )}
            </div>
          ) : (
            <span className="text-[#64748B] flex items-center justify-center gap-1.5">
              <Upload size={14} /> Seret video ke sini, atau klik untuk memilih
            </span>
          )}
        </div>

        {/* Kotak caption: kode + header terkunci, lalu isi yang bisa diedit */}
        <div className="rounded-xl border border-gray-200 overflow-hidden">
          <div className="bg-[#F8FAFC] border-b border-gray-100 px-2.5 py-1.5 text-[11px] leading-relaxed text-[#475569] whitespace-pre-line relative"
            title="Ditambahkan otomatis — tidak perlu diketik">
            <Lock size={11} className="absolute top-1.5 right-2 text-[#94A3B8]" />
            <span className="font-mono font-bold text-violet-700">{kodeAngle(cek.angleNo)}</span>{'\n'}{headerCaption(p)}
          </div>
          <textarea value={d.isi} disabled={sibuk || d.membuat}
            onChange={e => onUbah({ isi: e.target.value, peringatan: [] })}
            rows={5}
            placeholder={`Tempel caption + ${HASHTAG_WAJIB} hashtag (dari Qwen), ketik sendiri, atau klik Generate AI`}
            className="w-full px-2.5 py-2 text-[13px] leading-relaxed outline-none resize-y disabled:bg-gray-50" />
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-gray-100 px-2.5 py-1.5">
            <span className={`text-[11px] ${cek.jumlahHashtag === HASHTAG_WAJIB ? 'text-[#94A3B8]' : 'text-red-600 font-semibold'}`}>
              Hashtag {cek.jumlahHashtag}/{HASHTAG_WAJIB}
            </span>
            <span className={`text-[11px] ${cek.panjang > BATAS_THREADS ? 'text-red-600 font-semibold' : 'text-[#94A3B8]'}`}>
              {cek.panjang}/{BATAS_THREADS}
            </span>
            <div className="ml-auto flex gap-1">
              <button type="button" onClick={generate} disabled={sibuk || d.membuat}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border border-violet-200 text-violet-700 hover:bg-violet-50 disabled:opacity-50">
                {d.membuat ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                {d.membuat ? 'Membuat…' : 'Generate AI'}
              </button>
              <button type="button" onClick={() => salin(cek.teks, 'Caption lengkap')} disabled={!d.isi.trim()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border border-gray-200 text-[#475569] hover:bg-gray-50 disabled:opacity-50">
                <Copy size={12} /> Salin
              </button>
            </div>
          </div>
        </div>

        {d.peringatan.length > 0 && (
          <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-1.5 space-y-0.5">
            {d.peringatan.map((w, i) => <div key={i}>{w}</div>)}
          </div>
        )}
        {disalin && <div className="text-[11px] text-emerald-700">{disalin} disalin.</div>}

        {sibuk && (
          <div className="space-y-1">
            <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
              <div className="h-full bg-[#1565C0] transition-all" style={{ width: `${d.status === 'catat' ? 100 : d.progres}%` }} />
            </div>
            <p className="text-[11px] text-[#64748B]">{d.status === 'catat' ? `Mencatat ke antrean ${tujuanNama}…` : `${d.progres}% terunggah…`}</p>
          </div>
        )}
        {d.status === 'terkirim' && d.terkirimKode && (
          <p className="text-[11px] text-emerald-700 flex items-center gap-1">
            <CheckCircle2 size={13} /> {d.terkirimKode} masuk antrean {tujuanNama}. Siap untuk video berikutnya.
          </p>
        )}
        {d.galat && <p className="text-[11px] text-red-600">{d.galat}</p>}

        <div className="flex gap-2 mt-auto pt-1">
          <button type="button" onClick={() => onMassal([])} disabled={sibuk || nonaktif}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-gray-200 text-[#475569] hover:bg-gray-50 disabled:opacity-50">
            <Layers size={14} /> Unggah Massal
          </button>
          <button type="button" onClick={onKirim}
            disabled={sibuk || nonaktif || d.membuat || cek.masalah.length > 0}
            title={cek.masalah.join(' · ') || undefined}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-white disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #1565C0 0%, #29B6F6 100%)' }}>
            <Send size={14} /> Kirim
          </button>
        </div>
      </div>
    </div>
  );
}
