-- 0067 — Nomor & kode angle video agent untuk Upload Studio (2026-12-02).
--
-- Alur user: storyboard + caption dibuat di Qwen per angle, dirender di Google
-- Flow, file dinamai 1.mp4 … N.mp4 = angle ke-N. Upload Studio menyimpan nomor
-- angle-nya supaya (a) caption bisa diawali AGL-021, (b) unggahan berikutnya
-- untuk properti yang sama MELANJUTKAN nomor (keputusan user: "pilihan A"), dan
-- (c) nanti performa bisa dibandingkan per angle.
--
-- Hanya ADD COLUMN + index — tidak membangun ulang tabel (pola 0022 yang nyaris
-- menghapus data). Kolom NULL untuk 1.024 video lama: mereka tidak punya angle.
--
-- UNIQUE parsial (property_id, angle_no): satu angle hanya boleh ada sekali per
-- properti, lintas SEMUA agent — video bisa dipindah antar agent, nomornya tetap
-- milik properti. Ini yang menolak unggahan dobel (dua tab, atau kirim ulang
-- setelah respons hilang) di tingkat database, bukan sekadar di browser.

ALTER TABLE viralframe_agent_videos ADD COLUMN angle_no INTEGER;
ALTER TABLE viralframe_agent_videos ADD COLUMN angle_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_vav_property_angle
  ON viralframe_agent_videos (property_id, angle_no)
  WHERE angle_no IS NOT NULL;
