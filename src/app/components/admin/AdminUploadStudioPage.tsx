// Admin → Upload Studio (2026-12-02).
//
// Meja kerja untuk memasukkan video jadi (render Google Flow) ke antrean Konten
// Agent: pilih properti dari kartu yang berjajar sesuai filter, taruh video, isi
// caption + 5 hashtag (manual / Excel-CSV / Generate AI berotasi), kirim.
// Konsepnya diadaptasi dari "Upload Studio" web Daftar Product (user, 2026-12-02).
//
// Keputusan user yang membentuk halaman ini:
//   • SEMUA video masuk ke antrean agent utama (Monica Vera). "Sesuai kategori"
//     hanya berlaku di web Daftar Product; di SBP pembagian ke agent lain tetap
//     manual lewat "Pindahkan" di Konten Agent.
//   • Caption diawali kode angle (AGL-021) lalu Lokasi + WhatsApp — aturannya di
//     functions/_lib/captionStudio.js.
//   • Nomor angle MELANJUTKAN per properti ("pilihan A").
//
// Isian tiap kartu disimpan di sini per id properti, jadi kartu yang tersaring
// keluar tetap memegang video & caption-nya dan tetap ikut "Kirim Semua".

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UploadCloud, Search, Loader2, Send, RefreshCw } from 'lucide-react';
import {
  getPropertiStudio, getRingkasanStudio,
  type PropertiStudio, type RingkasanStudio,
} from '../../../lib/api';
import { susunCaption } from '../../../../functions/_lib/captionStudio.js';
import KartuUnggah, { drafKosong, gabungDraf, periksaKartu, sedangSibuk, type DrafKartu } from './uploadStudio/KartuUnggah';
import DialogUnggahMassal from './uploadStudio/DialogUnggahMassal';
import { UNGGAH_SEKALIGUS, catatVideo, jalankanBertahap, pesanGalat, unggahKeR2 } from './uploadStudio/unggah';

const PER_HALAMAN = 24;

type Badge = 'semua' | 'premium' | 'featured' | 'hot' | 'pilihan';

function terjual(p: PropertiStudio): boolean {
  return p.status_sold === 1 || p.status_publish === 'sold' || p.status_publish === 'archived';
}

export default function AdminUploadStudioPage() {
  const [properti, setProperti] = useState<PropertiStudio[]>([]);
  const [ringkasan, setRingkasan] = useState<Record<number, RingkasanStudio>>({});
  const [tujuan, setTujuan] = useState<{ id: number; nama: string } | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galatMuat, setGalatMuat] = useState('');

  const [cari, setCari] = useState('');
  const [jenis, setJenis] = useState('');
  const [kecamatan, setKecamatan] = useState('');
  const [badge, setBadge] = useState<Badge>('semua');
  const [hargaMin, setHargaMin] = useState('');
  const [hargaMax, setHargaMax] = useState('');
  const [tampilSold, setTampilSold] = useState(false);
  const [belumAdaVideo, setBelumAdaVideo] = useState(false);
  const [urutan, setUrutan] = useState<'terbaru' | 'video_sedikit'>('terbaru');
  const [jumlahTampil, setJumlahTampil] = useState(PER_HALAMAN);

  const [draf, setDraf] = useState<Record<number, DrafKartu>>({});
  const [massal, setMassal] = useState<{ properti: PropertiStudio; file: File[] } | null>(null);
  const [kirimSemuaJalan, setKirimSemuaJalan] = useState(false);
  const [pesan, setPesan] = useState<{ jenis: 'ok' | 'galat'; teks: string } | null>(null);

  // Pengiriman membaca keadaan SAAT ITU, bukan saat callback dibuat — unggahan
  // bisa berjalan puluhan detik sementara admin terus mengisi kartu lain.
  const drafRef = useRef(draf);
  drafRef.current = draf;
  const ringkasanRef = useRef(ringkasan);
  ringkasanRef.current = ringkasan;

  const muatRingkasan = useCallback(async () => {
    const r = await getRingkasanStudio();
    if (r.success && r.data) {
      setTujuan(r.data.tujuan);
      setRingkasan(Object.fromEntries((r.data.ringkasan ?? []).map(x => [x.property_id, x])));
    }
    return r;
  }, []);

  useEffect(() => {
    let batal = false;
    (async () => {
      setMemuat(true);
      const [p, r] = await Promise.all([getPropertiStudio(), muatRingkasan()]);
      if (batal) return;
      if (!p.success || !Array.isArray(p.data?.properties)) setGalatMuat(p.error ?? 'Gagal memuat daftar properti.');
      else setProperti(p.data.properties);
      if (!r.success) setGalatMuat(prev => prev || (r.error ?? 'Gagal memuat ringkasan video.'));
      setMemuat(false);
    })();
    return () => { batal = true; };
  }, [muatRingkasan]);

  const perId = useMemo(() => new Map(properti.map(p => [p.id, p])), [properti]);
  const daftarJenis = useMemo(() => [...new Set(properti.map(p => p.jenis_properti).filter(Boolean))].sort(), [properti]);
  const daftarKecamatan = useMemo(
    () => [...new Set(properti.filter(p => !jenis || p.jenis_properti === jenis).map(p => p.kecamatan ?? '').filter(Boolean))].sort(),
    [properti, jenis],
  );

  const tersaring = useMemo(() => {
    const q = cari.trim().toLowerCase();
    const min = Number(hargaMin) * 1_000_000;
    const max = Number(hargaMax) * 1_000_000;
    let hasil = properti.filter(p => {
      if (!tampilSold && terjual(p)) return false;
      if (q && !p.title.toLowerCase().includes(q) && !p.kode_listing.toLowerCase().includes(q)) return false;
      if (jenis && p.jenis_properti !== jenis) return false;
      if (kecamatan && p.kecamatan !== kecamatan) return false;
      if (badge === 'premium' && p.badge_premium !== 1) return false;
      if (badge === 'featured' && p.badge_featured !== 1) return false;
      if (badge === 'hot' && p.badge_hot !== 1) return false;
      if (badge === 'pilihan' && p.properti_pilihan !== 1) return false;
      const harga = p.harga && p.harga > 0 ? p.harga : (p.harga_sewa_tahun ?? 0);
      if (hargaMin && harga < min) return false;
      if (hargaMax && harga > max) return false;
      if (belumAdaVideo && (ringkasan[p.id]?.jumlah_video ?? 0) > 0) return false;
      return true;
    });
    if (urutan === 'video_sedikit') {
      hasil = [...hasil].sort((a, b) => (ringkasan[a.id]?.jumlah_video ?? 0) - (ringkasan[b.id]?.jumlah_video ?? 0));
    }
    return hasil;
  }, [properti, ringkasan, cari, jenis, kecamatan, badge, hargaMin, hargaMax, tampilSold, belumAdaVideo, urutan]);

  const kunciFilter = [cari, jenis, kecamatan, badge, hargaMin, hargaMax, tampilSold, belumAdaVideo, urutan].join('|');
  useEffect(() => setJumlahTampil(PER_HALAMAN), [kunciFilter]);

  const ubahDraf = (id: number, ubah: Partial<DrafKartu>) =>
    setDraf(prev => ({ ...prev, [id]: gabungDraf(prev[id] ?? drafKosong(), ubah) }));

  // Kartu SIAP di SEMUA properti, bukan hanya yang sedang tampil.
  const siapIds = Object.entries(draf)
    .filter(([id, d]) => {
      const p = perId.get(Number(id));
      return p && !sedangSibuk(d) && !d.membuat && periksaKartu(p, ringkasan[p.id], d).masalah.length === 0;
    })
    .map(([id]) => Number(id));
  const jumlahSibuk = Object.values(draf).filter(sedangSibuk).length;
  const adaBelumTerkirim = Object.values(draf).some(d => sedangSibuk(d) || (d.file && d.status !== 'terkirim'));

  // Video yang sudah ditaruh hanya hidup di memori tab ini.
  useEffect(() => {
    if (!adaBelumTerkirim) return;
    const jaga = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', jaga);
    return () => window.removeEventListener('beforeunload', jaga);
  }, [adaBelumTerkirim]);

  const tambahRingkasan = (id: number, angleNo: number) =>
    setRingkasan(prev => {
      const lama = prev[id] ?? { property_id: id, jumlah_video: 0, angle_terakhir: 0 };
      return { ...prev, [id]: { ...lama, jumlah_video: lama.jumlah_video + 1, angle_terakhir: Math.max(lama.angle_terakhir, angleNo) } };
    });

  const kirimSatu = async (id: number): Promise<boolean> => {
    const p = perId.get(id);
    const d = drafRef.current[id];
    if (!p || !d || !d.file || sedangSibuk(d) || !tujuan) return false;
    if (periksaKartu(p, ringkasanRef.current[id], d).masalah.length > 0) return false;

    const { file, isi } = d;
    ubahDraf(id, { status: 'unggah', progres: 0 });
    try {
      const hasil = await unggahKeR2(file, id, persen => ubahDraf(id, { status: 'unggah', progres: persen }));
      ubahDraf(id, { status: 'catat' });
      // Nomor dihitung SAAT MENCATAT, bukan saat tombol ditekan: tabel massal
      // properti yang sama bisa saja sudah menambah angle selama file ini naik.
      const angleNo = (ringkasanRef.current[id]?.angle_terakhir ?? 0) + 1;
      const r = await catatVideo({ characterId: tujuan.id, propertyId: id, angleNo, caption: susunCaption({ angleNo, properti: p, isi }), hasil });
      tambahRingkasan(id, angleNo);
      setDraf(prev => ({ ...prev, [id]: { ...drafKosong(), status: 'terkirim', terkirimKode: r.angle_code } }));
      return true;
    } catch (err) {
      ubahDraf(id, { status: 'galat', galat: pesanGalat(err) });
      // Angle bentrok (409) berarti ringkasan di layar basi — segarkan.
      void muatRingkasan();
      return false;
    }
  };

  const kirimSemua = async () => {
    const ids = [...siapIds];
    setKirimSemuaJalan(true);
    setPesan(null);
    let berhasil = 0;
    await jalankanBertahap(ids, UNGGAH_SEKALIGUS, async id => { if (await kirimSatu(id)) berhasil++; });
    setKirimSemuaJalan(false);
    const gagal = ids.length - berhasil;
    setPesan(gagal > 0
      ? { jenis: 'galat', teks: `${berhasil} dari ${ids.length} video terkirim. ${gagal} gagal — lihat pesan di kartunya.` }
      : { jenis: 'ok', teks: `${berhasil} video masuk antrean ${tujuan?.nama ?? 'agent utama'}.` });
  };

  const tampil = tersaring.slice(0, jumlahTampil);

  return (
    <div className="space-y-4 pb-4">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="font-display text-xl font-bold text-[#0F172A] flex items-center gap-2">
              <UploadCloud size={22} className="text-[#1565C0]" /> Upload Studio
            </h1>
            <p className="text-sm text-[#64748B] mt-0.5">
              Pilih properti, taruh video, isi caption + 5 hashtag (tempel, Excel/CSV, atau Generate AI), lalu kirim.
              Kode angle, Lokasi, dan WhatsApp ditambahkan otomatis.
            </p>
          </div>
          <div className={`text-xs px-3 py-1.5 rounded-xl border ${tujuan ? 'bg-[#F0F7FF] border-[#1565C0]/20 text-[#0F172A]' : 'bg-red-50 border-red-100 text-red-700'}`}>
            {tujuan ? <>Semua video masuk antrean <strong>{tujuan.nama}</strong></> : 'Agent utama belum diatur (Konten Agent → Akun Agent)'}
          </div>
        </div>

        {/* Filter */}
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2">
          <div className="relative col-span-2">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
            <input value={cari} onChange={e => setCari(e.target.value)} placeholder="Cari judul atau kode listing…"
              className="w-full pl-8 pr-3 py-2 border border-gray-200 rounded-xl text-sm outline-none focus:border-[#1565C0]" />
          </div>
          <select value={jenis} onChange={e => { setJenis(e.target.value); setKecamatan(''); }}
            className="px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white capitalize">
            <option value="">Semua jenis</option>
            {daftarJenis.map(j => <option key={j} value={j}>{j}</option>)}
          </select>
          <select value={kecamatan} onChange={e => setKecamatan(e.target.value)}
            className="px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white">
            <option value="">Semua kecamatan</option>
            {daftarKecamatan.map(k => <option key={k} value={k}>{k}</option>)}
          </select>
          <select value={badge} onChange={e => setBadge(e.target.value as Badge)}
            className="px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white">
            <option value="semua">Semua badge</option>
            <option value="premium">Premium</option>
            <option value="featured">Featured</option>
            <option value="hot">Hot</option>
            <option value="pilihan">Pilihan</option>
          </select>
          <select value={urutan} onChange={e => setUrutan(e.target.value as typeof urutan)}
            className="px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white">
            <option value="terbaru">Listing terbaru</option>
            <option value="video_sedikit">Video paling sedikit</option>
          </select>
          <input type="number" min={0} value={hargaMin} onChange={e => setHargaMin(e.target.value)} placeholder="Harga min (juta)"
            className="px-3 py-2 border border-gray-200 rounded-xl text-sm outline-none focus:border-[#1565C0]" />
          <input type="number" min={0} value={hargaMax} onChange={e => setHargaMax(e.target.value)} placeholder="Harga maks (juta)"
            className="px-3 py-2 border border-gray-200 rounded-xl text-sm outline-none focus:border-[#1565C0]" />
          <label className="flex items-center gap-2 text-xs text-[#475569] px-1">
            <input type="checkbox" checked={belumAdaVideo} onChange={e => setBelumAdaVideo(e.target.checked)} className="accent-[#1565C0]" />
            Belum punya video
          </label>
          <label className="flex items-center gap-2 text-xs text-[#475569] px-1">
            <input type="checkbox" checked={tampilSold} onChange={e => setTampilSold(e.target.checked)} className="accent-[#1565C0]" />
            Tampilkan SOLD/arsip
          </label>
        </div>
      </div>

      {pesan && (
        <div className={`rounded-xl px-4 py-2.5 text-sm border ${pesan.jenis === 'ok' ? 'bg-emerald-50 border-emerald-100 text-emerald-800' : 'bg-red-50 border-red-100 text-red-700'}`}>
          {pesan.teks}
        </div>
      )}

      {memuat ? (
        <div className="py-16 text-center text-sm text-[#64748B]"><Loader2 size={20} className="animate-spin mx-auto mb-2" /> Memuat properti…</div>
      ) : galatMuat ? (
        <div className="bg-red-50 border border-red-100 text-red-700 rounded-xl p-4 text-sm flex items-center justify-between gap-3">
          {galatMuat}
          <button type="button" onClick={() => window.location.reload()} className="inline-flex items-center gap-1 text-xs font-semibold"><RefreshCw size={13} /> Muat ulang</button>
        </div>
      ) : tersaring.length === 0 ? (
        <div className="py-16 text-center text-sm text-[#64748B]">Tidak ada properti yang cocok dengan filter.</div>
      ) : (
        <>
          <p className="text-xs text-[#64748B]">Menampilkan {tampil.length} dari {tersaring.length} properti</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
            {tampil.map(p => (
              <KartuUnggah key={p.id} properti={p} ringkasan={ringkasan[p.id]} draf={draf[p.id]}
                tujuanNama={tujuan?.nama ?? 'agent utama'}
                // Saat "Kirim Semua" berjalan, tabel massal tidak boleh dibuka:
                // keduanya bisa memberi nomor angle yang sama ke satu properti.
                nonaktif={!tujuan || massal !== null || kirimSemuaJalan}
                onUbah={u => ubahDraf(p.id, u)}
                onKirim={() => {
                  void kirimSatu(p.id).then(ok => {
                    if (ok) setPesan({ jenis: 'ok', teks: `Video ${p.kode_listing} masuk antrean ${tujuan?.nama ?? 'agent utama'}.` });
                  });
                }}
                onMassal={file => setMassal({ properti: p, file })} />
            ))}
          </div>
          {tampil.length < tersaring.length && (
            <div className="flex justify-center">
              <button type="button" onClick={() => setJumlahTampil(n => n + PER_HALAMAN)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-sm font-semibold text-[#475569] hover:bg-gray-50">
                Muat lagi
              </button>
            </div>
          )}
        </>
      )}

      {/* sticky, bukan fixed: ikut alur konten halaman admin, tidak menimpa apa pun */}
      {(siapIds.length > 0 || jumlahSibuk > 0) && (
        <div className="sticky bottom-0 z-10 bg-white/95 backdrop-blur border border-gray-100 shadow-lg rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3">
          <p className="text-sm">
            <span className="font-semibold text-[#0F172A]">{siapIds.length} siap dikirim</span>
            {jumlahSibuk > 0 && <span className="text-[#64748B]"> · {jumlahSibuk} sedang diunggah</span>}
          </p>
          <button type="button" onClick={() => void kirimSemua()} disabled={kirimSemuaJalan || siapIds.length === 0 || !tujuan}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #1565C0 0%, #29B6F6 100%)' }}>
            {kirimSemuaJalan ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Kirim Semua
          </button>
        </div>
      )}

      {massal && tujuan && (
        <DialogUnggahMassal
          properti={massal.properti}
          angleTerakhir={ringkasan[massal.properti.id]?.angle_terakhir ?? 0}
          tujuan={tujuan}
          fileAwal={massal.file}
          onTerkirim={angleNo => tambahRingkasan(massal.properti.id, angleNo)}
          onTutup={() => { setMassal(null); void muatRingkasan(); }}
        />
      )}
    </div>
  );
}
