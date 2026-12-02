// GET /api/admin/viralframe/upload-studio
//   Ringkasan untuk halaman Upload Studio (2026-12-02):
//   • tujuan   — agent penampung semua unggahan = agent UTAMA di pengaturan
//                (`viralframe_akun_utama`, produksi: Monica Vera). Keputusan user:
//                semua video masuk ke sana, pembagian ke agent lain tetap manual
//                lewat "Pindahkan" di Konten Agent. Dibaca dari setelan, bukan
//                id/nama yang ditanam, supaya ikut bila agent utama diganti.
//   • ringkasan — per properti: jumlah video aktif (SEMUA agent) dan nomor angle
//                terakhir (SEMUA baris, termasuk Sampah). Angle terakhir sengaja
//                ikut menghitung Sampah: nomor yang pernah dipakai tidak boleh
//                diberikan ke video lain selama barisnya masih ada (index unik
//                0067 juga akan menolaknya).
// Daftar properti sendiri diambil dari GET /api/admin/properties yang sudah ada.
// Auth: _middleware.js

import { jsonOk, jsonError, handleOptions } from '../../../_shared/response.js';
import { getModeAkun } from '../../../../_lib/agentAccounts.js';

export async function onRequestGet(context) {
  const { env } = context;
  try {
    const { utama } = await getModeAkun(env);
    const [agent, ringkasan] = await Promise.all([
      utama
        ? env.DB.prepare('SELECT id, nama FROM viralframe_characters WHERE id = ?').bind(utama).first()
        : Promise.resolve(null),
      env.DB.prepare(
        `SELECT property_id,
                SUM(CASE WHEN trashed_at IS NULL THEN 1 ELSE 0 END) AS jumlah_video,
                MAX(angle_no) AS angle_terakhir
           FROM viralframe_agent_videos
          GROUP BY property_id`
      ).all(),
    ]);
    return jsonOk({
      tujuan: agent ? { id: agent.id, nama: agent.nama } : null,
      ringkasan: (ringkasan.results ?? []).map(r => ({
        property_id: r.property_id,
        jumlah_video: r.jumlah_video ?? 0,
        angle_terakhir: r.angle_terakhir ?? 0,
      })),
    });
  } catch (err) {
    console.error('[upload-studio] ringkasan', err.message);
    return jsonError('Gagal memuat ringkasan Upload Studio', 500);
  }
}

export async function onRequestOptions() { return handleOptions(); }
