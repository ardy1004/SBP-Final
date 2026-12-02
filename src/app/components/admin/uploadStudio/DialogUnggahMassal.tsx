// Upload Studio — Unggah Massal untuk SATU properti (2026-12-02).
//
// Alur user: Qwen membuat storyboard + caption per angle, video dirender di
// Google Flow dan dinamai 1.mp4 … N.mp4, caption dikumpulkan di Excel/CSV
// bernomor. Di sini: taruh semua video + file caption → dicocokkan menurut nomor
// → tabel pemeriksaan → kirim ke antrean agent utama.
//
// NOMOR ANGLE MELANJUTKAN (keputusan user "pilihan A"): file 1.mp4 pada properti
// yang angle terakhirnya AGL-020 menjadi AGL-021. Basisnya DIBEKUKAN pada
// "Kirim" pertama, supaya baris yang diulang setelah gagal tetap mendapat nomor
// yang sama (tidak bergeser karena baris lain sudah tersimpan).
//
// URUTAN ANTREAN = URUTAN ANGLE. File diunggah 3 sekaligus dan bisa selesai acak,
// tapi PENCATATAN ke D1 berjalan berurutan menurut nomor (setiap baris menunggu
// baris sebelumnya selesai/gagal). agent-videos POST menaruh tiap video di akhir
// antrean, jadi urutan catat = urutan tayang. Pelajaran yang sama dari web Daftar
// Product: tanpa ini 5 video pertama terbukti keluar 5,2,4,1,3.
// Konsekuensi yang disengaja: baris yang DIULANG belakangan masuk di akhir antrean.

import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Upload, FileSpreadsheet, Sparkles, Loader2, Send, RotateCcw, CheckCircle2, TriangleAlert, Film } from 'lucide-react';
import type { PropertiStudio } from '../../../../lib/api';
import { generateCaptionStudio } from '../../../../lib/api';
import {
  BATAS_THREADS, HASHTAG_WAJIB, bersihkanTempelan, intiCaption, kodeAngle, periksaIsi, susunCaption, terlaluMirip,
} from '../../../../../functions/_lib/captionStudio.js';
import {
  ambilEntri, bacaFileLembar, cocokkan, deteksiTata, fileLembar, fileVideo,
  type PetaKolom, type TataLembar,
} from './lembarCaption';
import { UNGGAH_SEKALIGUS, catatVideo, jalankanBertahap, pesanGalat, unggahKeR2, type HasilUnggah } from './unggah';

type StatusBaris = { status: 'unggah' | 'tunggu' | 'catat' | 'tersimpan' | 'galat'; progres: number; galat: string | null };

interface Tunda<T> { promise: Promise<T>; selesai: (v: T) => void }
function tunda<T>(): Tunda<T> {
  let selesai!: (v: T) => void;
  const promise = new Promise<T>(r => { selesai = r; });
  return { promise, selesai };
}

export default function DialogUnggahMassal({ properti: p, angleTerakhir, tujuan, fileAwal, onTerkirim, onTutup }: {
  properti: PropertiStudio;
  angleTerakhir: number;
  tujuan: { id: number; nama: string };
  fileAwal: File[];
  /** Dipanggil tiap satu video tersimpan — halaman memperbarui jumlah video & angle terakhir. */
  onTerkirim: (angleNo: number) => void;
  onTutup: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [video, setVideo] = useState<File[]>([]);
  const [lembar, setLembar] = useState<{ nama: string; tata: TataLembar } | null>(null);
  const [peta, setPeta] = useState<PetaKolom>({ no: null, caption: null, hashtag: null });
  const [edit, setEdit] = useState<Record<number, string>>({});
  const [statusBaris, setStatusBaris] = useState<Record<number, StatusBaris>>({});
  const [peringatanAi, setPeringatanAi] = useState<Record<number, string[]>>({});
  const [membuat, setMembuat] = useState<Record<number, boolean>>({});
  const [membuatSemua, setMembuatSemua] = useState(false);
  const [dasar, setDasar] = useState<number | null>(null);
  const [mengirim, setMengirim] = useState(false);
  const [seret, setSeret] = useState(false);
  const [info, setInfo] = useState('');

  const editRef = useRef(edit);
  editRef.current = edit;

  const basis = dasar ?? angleTerakhir;

  const tambahFile = async (list: FileList | File[]) => {
    const files = Array.from(list);
    const vids = files.filter(fileVideo);
    const sheets = files.filter(fileLembar);
    const dilewati = files.length - vids.length - sheets.length;
    if (vids.length > 0) {
      // Nama sama ditaruh lagi = mengganti, bukan menggandakan.
      setVideo(prev => [...prev.filter(v => !vids.some(n => n.name === v.name)), ...vids]);
    }
    if (sheets.length > 0) {
      const f = sheets[sheets.length - 1];
      try {
        const tata = deteksiTata(await bacaFileLembar(f));
        // Isian yang sudah diedit/di-generate per baris TIDAK dihapus saat file
        // caption diganti — editan manusia/AI selalu menang atas isi file.
        setLembar({ nama: f.name, tata });
        setPeta(tata.peta);
      } catch (err) {
        setInfo(`File caption tidak terbaca: ${pesanGalat(err)}`);
        return;
      }
    }
    setInfo(dilewati > 0 ? `${dilewati} file dilewati — hanya video, .csv, dan .xlsx yang dipakai.` : '');
  };

  // File yang diseret ke kartu langsung ikut dibaca sekali saat dialog dibuka.
  useEffect(() => {
    if (fileAwal.length > 0) void tambahFile(fileAwal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Menutup tab di tengah pengiriman meninggalkan file tanpa catatan.
  useEffect(() => {
    if (!mengirim) return;
    const jaga = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', jaga);
    return () => window.removeEventListener('beforeunload', jaga);
  }, [mengirim]);

  const entri = useMemo(() => (lembar ? ambilEntri({ ...lembar.tata, peta }) : []), [lembar, peta]);
  const cocok = useMemo(() => cocokkan(video, entri), [video, entri]);

  const baris = useMemo(() => {
    const sudah: { no: number; caption: string; hashtags: string[] }[] = [];
    return cocok.baris.map(b => {
      // Teks dari file dibersihkan SEJAK DITAMPILKAN: "AGL-001" / "Lokasi :"
      // bawaan Qwen di sel akan dibuang saat disusun, jadi memperlihatkannya di
      // kotak hanya membingungkan (mis. baris berkode AGL-021 tapi teksnya AGL-001).
      const teks = edit[b.no] ?? (b.teks ? bersihkanTempelan(b.teks) : '');
      const angleNo = basis + b.no;
      const cek = periksaIsi({ angleNo, properti: p, isi: teks });
      const masalah = [...b.masalah, ...(teks.trim() ? cek.masalah : ['Caption belum ada'])];
      // Mirip antar-angle hanya PERINGATAN: angle satu properti wajar berbagi kosakata.
      const inti = intiCaption(teks);
      const kembar = teks.trim() ? sudah.find(s => terlaluMirip(inti, [s]).mirip) : undefined;
      if (teks.trim()) sudah.push({ no: b.no, ...inti });
      return { ...b, teks, angleNo, cek, masalah, mirip: kembar ? `Mirip caption No ${kembar.no}` : null };
    });
  }, [cocok, edit, basis, p]);

  const st = (no: number) => statusBaris[no];
  const bisaKirim = baris.filter(b => b.masalah.length === 0 && b.file && st(b.no)?.status !== 'tersimpan');
  const gagal = baris.filter(b => st(b.no)?.status === 'galat');
  const tersimpan = baris.filter(b => st(b.no)?.status === 'tersimpan').length;
  const kosong = baris.filter(b => b.file && !b.teks.trim() && st(b.no)?.status !== 'tersimpan');

  const setBaris = (no: number, ubah: Partial<StatusBaris>) =>
    setStatusBaris(prev => ({ ...prev, [no]: { ...(prev[no] ?? { status: 'unggah', progres: 0, galat: null }), ...ubah } }));

  const generate = async (no: number) => {
    setMembuat(prev => ({ ...prev, [no]: true }));
    // Semua caption lain di tabel ikut dihindari — termasuk hasil generate
    // sebelumnya di putaran "Generate untuk yang kosong" (dibaca lewat ref).
    const hindari = cocok.baris
      .filter(b => b.no !== no)
      .map(b => editRef.current[b.no] ?? b.teks ?? '')
      .filter(t => t.trim());
    const r = await generateCaptionStudio({ property_id: p.id, angle_no: basis + no, hindari });
    if (r.success && r.data && typeof r.data.isi === 'string') {
      const isi = r.data.isi;
      setEdit(prev => ({ ...prev, [no]: isi }));
      editRef.current = { ...editRef.current, [no]: isi };
      setPeringatanAi(prev => ({ ...prev, [no]: Array.isArray(r.data!.peringatan) ? r.data!.peringatan : [] }));
    } else {
      setPeringatanAi(prev => ({ ...prev, [no]: [r.error ?? 'Gagal generate caption.'] }));
    }
    setMembuat(prev => ({ ...prev, [no]: false }));
  };

  // Satu per satu, bukan paralel: tiap caption baru harus melihat caption yang
  // barusan dibuat supaya rotasinya berlaku di dalam batch juga.
  const generateKosong = async () => {
    setMembuatSemua(true);
    for (const b of kosong) await generate(b.no);
    setMembuatSemua(false);
  };

  const kirim = async (target: typeof baris) => {
    if (target.length === 0) return;
    const base = dasar ?? angleTerakhir;
    if (dasar === null) setDasar(base);
    setMengirim(true);

    const urut = [...target].sort((a, b) => a.no - b.no);
    const hasil = new Map(urut.map(b => [b.no, tunda<HasilUnggah | null>()]));
    for (const b of urut) setBaris(b.no, { status: 'unggah', progres: 0, galat: null });

    const unggahSemua = jalankanBertahap(urut, UNGGAH_SEKALIGUS, async b => {
      try {
        const h = await unggahKeR2(b.file!, p.id, persen => setBaris(b.no, { progres: persen }));
        setBaris(b.no, { status: 'tunggu', progres: 100 });
        hasil.get(b.no)!.selesai(h);
      } catch (err) {
        setBaris(b.no, { status: 'galat', galat: pesanGalat(err) });
        hasil.get(b.no)!.selesai(null);
      }
    });

    const catatBerurutan = (async () => {
      for (const b of urut) {
        const h = await hasil.get(b.no)!.promise;
        if (!h) continue;
        setBaris(b.no, { status: 'catat' });
        const angleNo = base + b.no;
        try {
          await catatVideo({
            characterId: tujuan.id, propertyId: p.id, angleNo,
            caption: susunCaption({ angleNo, properti: p, isi: b.teks }), hasil: h,
          });
          setBaris(b.no, { status: 'tersimpan' });
          onTerkirim(angleNo);
        } catch (err) {
          setBaris(b.no, { status: 'galat', galat: pesanGalat(err) });
        }
      }
    })();

    await Promise.all([unggahSemua, catatBerurutan]);
    setMengirim(false);
  };

  const sibukBaris = (no: number) => ['unggah', 'tunggu', 'catat'].includes(st(no)?.status ?? '');
  const selesaiSemua = baris.length > 0 && tersimpan === baris.filter(b => b.file).length;
  const labelKolom = lembar?.tata.kolom ?? [];

  return (
    <div className="fixed inset-0 z-[9998] bg-black/40 flex items-center justify-center p-2 sm:p-4" onClick={mengirim ? undefined : onTutup}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        {/* Kepala */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
              <Film size={15} className="text-[#1565C0]" /> Unggah Massal
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5 truncate">
              <span className="font-mono">{p.kode_listing}</span> · {p.title}
            </p>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              Masuk antrean <strong className="text-[#0F172A]">{tujuan.nama}</strong> · 1.mp4 → <span className="font-mono font-bold text-violet-700">{kodeAngle(basis + 1)}</span>
              {angleTerakhir > 0 && <> (melanjutkan {kodeAngle(angleTerakhir)})</>}
            </p>
          </div>
          {!mengirim && (
            <button onClick={onTutup} className="p-1 rounded-lg hover:bg-gray-100 flex-shrink-0" title="Tutup"><X size={16} /></button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3.5">
          {/* Kotak taruh */}
          <input ref={inputRef} type="file" multiple accept="video/*,.csv,.xlsx" className="hidden"
            onChange={e => { if (e.target.files) void tambahFile(e.target.files); e.target.value = ''; }} />
          <div role="button" tabIndex={0}
            onClick={() => !mengirim && inputRef.current?.click()}
            onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !mengirim) inputRef.current?.click(); }}
            onDragOver={e => { e.preventDefault(); if (!mengirim) setSeret(true); }}
            onDragLeave={() => setSeret(false)}
            onDrop={e => { e.preventDefault(); setSeret(false); if (!mengirim) void tambahFile(e.dataTransfer.files); }}
            className={`rounded-xl border-2 border-dashed p-4 text-center text-xs transition-colors ${
              seret ? 'border-[#1565C0] bg-[#F0F7FF]' : 'border-gray-200'
            } ${mengirim ? 'opacity-60 pointer-events-none' : 'cursor-pointer hover:border-[#1565C0]/60'}`}>
            <Upload size={18} className="mx-auto mb-1.5 text-[#94A3B8]" />
            <p className="text-[#0F172A] font-medium">Seret video bernomor (1.mp4, 2.mp4, …) dan file caption .xlsx / .csv ke sini</p>
            <p className="text-[#94A3B8] mt-0.5">atau klik untuk memilih — boleh sekaligus, boleh bertahap</p>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#64748B]">
            <span className="flex items-center gap-1"><Film size={12} /> {video.length} video</span>
            <span className="flex items-center gap-1">
              <FileSpreadsheet size={12} />
              {lembar ? <>{lembar.nama} · {entri.length} caption terbaca{lembar.tata.menyamping ? ' (tata letak menyamping)' : ''}</> : 'Belum ada file caption (boleh — caption bisa diketik atau di-generate per baris)'}
            </span>
          </div>

          {/* Pemetaan kolom — hanya bila ada lembar. Deteksi otomatis bisa salah tebak pada tabel tanpa header. */}
          {lembar && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
              {([['no', 'Kolom nomor'], ['caption', 'Kolom caption'], ['hashtag', 'Kolom hashtag (opsional)']] as const).map(([k, label]) => (
                <label key={k} className="flex flex-col gap-1">
                  <span className="text-[11px] text-[#64748B] font-semibold">{label}</span>
                  <select value={peta[k] ?? ''} disabled={mengirim}
                    onChange={e => setPeta(prev => ({ ...prev, [k]: e.target.value === '' ? null : Number(e.target.value) }))}
                    className="px-2 py-1.5 border border-gray-200 rounded-lg bg-white text-xs">
                    <option value="">{k === 'hashtag' ? '— dalam sel caption —' : '— pilih —'}</option>
                    {labelKolom.map((l, i) => <option key={i} value={i}>{l}</option>)}
                  </select>
                </label>
              ))}
            </div>
          )}

          {info && <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">{info}</div>}
          {cocok.fileTakDikenal.length > 0 && (
            <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
              <TriangleAlert size={12} className="inline mr-1" />
              Nama file harus berupa nomor (mis. 1.mp4) — dilewati: {cocok.fileTakDikenal.map(f => f.name).join(', ')}
            </div>
          )}
          {cocok.entriTanpaNomor.length > 0 && (
            <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
              {cocok.entriTanpaNomor.length} baris di file caption tidak punya nomor yang terbaca (mis. "{cocok.entriTanpaNomor[0].nomorMentah || 'kosong'}") — dilewati.
            </div>
          )}

          {/* Tabel pemeriksaan */}
          {baris.length > 0 && (
            <div className="space-y-2">
              {baris.map(b => {
                const s = st(b.no);
                const sibuk = sibukBaris(b.no);
                const terkunci = sibuk || s?.status === 'tersimpan';
                return (
                  <div key={b.no} className={`rounded-xl border p-2.5 ${
                    s?.status === 'tersimpan' ? 'border-emerald-200 bg-emerald-50/40'
                      : s?.status === 'galat' || (b.masalah.length > 0 && b.file) ? 'border-red-100' : 'border-gray-100'
                  }`}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1.5 text-[11px]">
                      <span className="font-bold text-[#0F172A]">No {b.no}</span>
                      <span className="font-mono font-bold text-violet-700">{kodeAngle(b.angleNo)}</span>
                      <span className={b.file ? 'text-[#475569]' : 'text-red-600'}>
                        {b.file ? `${b.file.name} · ${(b.file.size / 1024 / 1024).toFixed(1)} MB` : 'video tidak ada'}
                      </span>
                      <span className={`ml-auto ${b.cek.jumlahHashtag === HASHTAG_WAJIB ? 'text-[#94A3B8]' : 'text-red-600 font-semibold'}`}>
                        Hashtag {b.cek.jumlahHashtag}/{HASHTAG_WAJIB}
                      </span>
                      <span className={b.cek.panjang > BATAS_THREADS ? 'text-red-600 font-semibold' : 'text-[#94A3B8]'}>
                        {b.cek.panjang}/{BATAS_THREADS}
                      </span>
                    </div>
                    <div className="flex gap-2 items-start">
                      <textarea value={b.teks} disabled={terkunci || membuat[b.no]} rows={3}
                        onChange={e => { const v = e.target.value; setEdit(prev => ({ ...prev, [b.no]: v })); }}
                        placeholder={`Caption + ${HASHTAG_WAJIB} hashtag untuk video ini`}
                        className="flex-1 min-w-0 px-2 py-1.5 border border-gray-200 rounded-lg text-xs leading-relaxed outline-none focus:border-[#1565C0] resize-y disabled:bg-gray-50" />
                      <button type="button" onClick={() => void generate(b.no)} disabled={terkunci || membuat[b.no] || membuatSemua}
                        title="Generate caption AI untuk baris ini"
                        className="p-2 rounded-lg border border-violet-200 text-violet-700 hover:bg-violet-50 disabled:opacity-50 flex-shrink-0">
                        {membuat[b.no] ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                      </button>
                    </div>
                    {(b.masalah.length > 0 || b.mirip || (peringatanAi[b.no]?.length ?? 0) > 0 || s) && (
                      <div className="mt-1.5 space-y-0.5 text-[11px]">
                        {s?.status !== 'tersimpan' && b.masalah.map((m, i) => <div key={i} className="text-red-600">• {m}</div>)}
                        {b.mirip && <div className="text-amber-700">• {b.mirip} (boleh dikirim)</div>}
                        {peringatanAi[b.no]?.map((w, i) => <div key={`w${i}`} className="text-amber-700">• {w}</div>)}
                        {s?.status === 'unggah' && <div className="text-[#1565C0]">Mengunggah {s.progres}%…</div>}
                        {s?.status === 'tunggu' && <div className="text-[#64748B]">Terunggah — menunggu giliran dicatat (urutan angle)…</div>}
                        {s?.status === 'catat' && <div className="text-[#1565C0]">Mencatat ke antrean {tujuan.nama}…</div>}
                        {s?.status === 'tersimpan' && <div className="text-emerald-700 flex items-center gap-1"><CheckCircle2 size={12} /> Tersimpan di antrean {tujuan.nama}</div>}
                        {s?.status === 'galat' && <div className="text-red-600">Gagal: {s.galat}</div>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {baris.length === 0 && (
            <div className="text-xs text-[#64748B] bg-[#F8FAFC] rounded-xl p-3 leading-relaxed">
              <strong className="text-[#0F172A]">Format file caption</strong> — satu baris per video:
              <div className="font-mono text-[11px] mt-1.5 bg-white border border-gray-100 rounded-lg p-2">
                No | Caption<br />1 &nbsp;| 🏡 Caption angle 1… #tag1 #tag2 #tag3 #tag4 #tag5<br />2 &nbsp;| ✨ Caption angle 2… #tag1 #tag2 #tag3 #tag4 #tag5
              </div>
              <p className="mt-1.5">Hashtag boleh di kolom sendiri. Format menyamping (nomor di baris pertama, caption di bawahnya) juga terbaca.
                Kode AGL dan baris Lokasi/WhatsApp ditambahkan otomatis — kalau sudah ada di file, tidak akan dobel.</p>
            </div>
          )}
        </div>

        {/* Kaki */}
        <div className="flex flex-wrap items-center gap-2 px-4 sm:px-5 py-3 border-t border-gray-100">
          <span className="text-[11px] text-[#64748B] mr-auto">
            {tersimpan > 0 && <span className="text-emerald-700 font-semibold">{tersimpan} tersimpan · </span>}
            {bisaKirim.length} siap dikirim
            {gagal.length > 0 && <span className="text-red-600"> · {gagal.length} gagal</span>}
          </span>
          {kosong.length > 0 && (
            <button type="button" onClick={() => void generateKosong()} disabled={mengirim || membuatSemua}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-violet-200 text-violet-700 hover:bg-violet-50 disabled:opacity-50">
              {membuatSemua ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              Generate {kosong.length} yang kosong
            </button>
          )}
          {gagal.length > 0 && !mengirim && (
            <button type="button" onClick={() => void kirim(gagal.filter(b => b.masalah.length === 0 && b.file))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-gray-200 text-[#475569] hover:bg-gray-50">
              <RotateCcw size={14} /> Ulangi yang gagal
            </button>
          )}
          {selesaiSemua ? (
            <button type="button" onClick={onTutup}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700">
              <CheckCircle2 size={14} /> Selesai
            </button>
          ) : (
            <button type="button" onClick={() => void kirim(bisaKirim.filter(b => st(b.no)?.status !== 'galat'))}
              disabled={mengirim || membuatSemua || bisaKirim.filter(b => st(b.no)?.status !== 'galat').length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg, #1565C0 0%, #29B6F6 100%)' }}>
              {mengirim ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {mengirim ? 'Mengirim…' : `Kirim ${bisaKirim.filter(b => st(b.no)?.status !== 'galat').length} video`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
