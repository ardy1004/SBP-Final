/**
 * SBP API Client — satu-satunya tempat fetch ke Workers API.
 * Base URL: relatif '/api' — berfungsi di kedua mode dev:
 *   - npm run api:dev (:8787): Worker langsung handle
 *   - npm run dev (:5173): Vite proxy teruskan ke :8787
 */

const BASE = '/api';

// ─────────────────────────────────────────────────────────────────────────────
// TIPE RAW API (sesuai response JSON dari Worker)
// ─────────────────────────────────────────────────────────────────────────────

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  details?: Record<string, string>;
  /**
   * HTTP status respons, diisi oleh apiFetch(). Bukan bagian dari amplop yang
   * dikirim backend — ditambahkan di klien supaya pemanggil bisa membedakan
   * jenis kegagalan (mis. 403 anti-bot yang perlu token baru) tanpa mencocokkan
   * teks pesan error, yang rapuh terhadap perubahan kata.
   * Tidak terisi kalau request gagal sebelum ada respons (jaringan putus).
   */
  status?: number;
}

/**
 * Baca body JSON sebagai amplop standar `{success, data, error}` yang dihasilkan
 * jsonOk()/jsonError() di functions/api/_shared/response.js.
 *
 * KENAPA HELPER INI ADA. `Response.json()` bertipe `Promise<any>` di lib DOM
 * lama, tapi `Promise<unknown>` di TypeScript modern. Setelah type checking
 * dinyalakan (26 Juli 2026), 76 pemanggilan `await res.json()` di panel admin
 * melahirkan 165 error "Property 'success' does not exist on type 'unknown'".
 * Semuanya berasal dari satu sebab yang sama, jadi diperbaiki di satu tempat
 * alih-alih menaburkan `as any` ke seluruh berkas.
 *
 * `T = any` DISENGAJA sebagai langkah pertama: tujuannya menutup 165 error
 * tanpa memaksa 76 pemanggil menuliskan tipe payload sekarang juga. Pemanggil
 * yang tahu bentuk datanya sebaiknya menyebutkannya — `bacaJson<Lead[]>(res)` —
 * dan dengan begitu pengetatan bisa berjalan bertahap per-berkas.
 */
export async function bacaJson<T = any>(res: Response): Promise<ApiResponse<T>> {
  // Body kosong / bukan JSON (mis. halaman error HTML dari platform) tidak boleh
  // melempar SyntaxError mentah ke UI — kembalikan amplop gagal yang bisa dibaca.
  try {
    return await res.json() as ApiResponse<T>;
  } catch {
    return {
      success: false,
      error: `Server mengembalikan respons tak terduga (HTTP ${res.status}).`,
    };
  }
}

/** Item properti dari GET /api/properties (list) */
export interface ApiPropertyListItem {
  id: number;
  kode_listing: string;
  title: string;
  slug: string;
  jenis_properti: string;
  tujuan: 'dijual' | 'disewa' | 'dijual_disewa';
  harga: number;
  harga_lama: number | null;
  harga_sewa_tahun: number | null;
  nego: number;          // 0|1 — SQLite boolean
  nett: number;
  harga_per_m2: number | null;
  /** 'per_m2' = tanah yang diiklankan per meter; tampilkan per-m2 sebagai
   *  angka utama. Kolom `harga` TETAP total apa pun modenya. */
  harga_mode?: 'total' | 'per_m2';
  jumlah_kamar_tidur: number | null;
  jumlah_kamar_mandi: number | null;
  luas_tanah: number | null;
  luas_bangunan: number | null;
  lebar_depan: number | null;
  lantai: number | null;
  legalitas: string;
  // Opsional karena ApiPropertyDetail meng-extend interface ini, sedangkan
  // jalur detail tidak selalu membawanya: field ini hanya dipakai badge di
  // PropertyCard ("Sertif Di Tangan"/"Di Bank"), bukan halaman detail.
  status_legalitas?: string | null;
  furnished: string | null;
  kecamatan: string;
  kabupaten: string;
  provinsi: string;
  badge_premium: number;
  badge_featured: number;
  badge_hot: number;
  status_sold: number;
  properti_pilihan: number;
  verified: number;
  income_per_bulan: number | null;
  pengeluaran_per_bulan: number | null;
  views_count: number;
  published_at: string;
  updated_at: string;
  cover_url: string | null;
  cover_alt: string | null;
  // HANYA ada di respons DAFTAR (GROUP_CONCAT url_webp dipisah '|||', maks 5)
  // untuk slider di kartu. Respons DETAIL memakai `images: ApiImage[]` sebagai
  // gantinya, jadi field ini wajib opsional agar ApiPropertyDetail valid.
  images_raw?: string | null;
}

export interface ApiPagination {
  total: number;
  page: number;
  limit: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

export interface ApiPropertiesData {
  items: ApiPropertyListItem[];
  pagination: ApiPagination;
}

/** Investment Intelligence dari GET /api/properties/:slug */
export interface InvestmentIntelligence {
  yield_persen: number;
  payback_tahun: number;
  cap_rate_persen: number;
  income_bersih_per_bulan: number;
  income_bersih_per_tahun: number;
  skor_investasi: number;
}

/** Skor Investasi 1–5 bintang dari yield% — SATU SUMBER KEBENARAN, harus identik
 * dengan hitungSkorInvestasi() di functions/api/properties/[slug].js (spec 8.4).
 * Dipakai homepage (teaser) DAN halaman detail (via investment_intelligence API)
 * agar tidak ada dua rumus berbeda yang bisa saling bertentangan. */
export function hitungSkorInvestasi(yieldPersen: number): number {
  if (yieldPersen >= 8) return 5;
  if (yieldPersen >= 6) return 4;
  if (yieldPersen >= 4) return 3;
  if (yieldPersen >= 2) return 2;
  return 1;
}

/** Properti yield tertinggi untuk teaser Investment Intelligence homepage (spec 6.7). */
export interface InvestTeaserProp {
  id: number;
  title: string;
  slug: string;
  jenis_properti: string;
  tujuan: string;
  provinsi: string;
  kabupaten: string;
  kecamatan: string | null;
  harga: number;
  income_per_bulan: number;
  pengeluaran_per_bulan: number;
  yield_persen: number;
}

/** Image dari GET /api/properties/:slug */
export interface ApiImage {
  id: number;
  url_webp: string;
  alt_text: string;
  urutan: number;
  is_cover: number;
}

/** Detail properti dari GET /api/properties/:slug */
export interface ApiPropertyDetail extends ApiPropertyListItem {
  deskripsi: string | null;
  latitude: number | null;
  longitude: number | null;
  gmaps_link: string | null;
  details: Record<string, unknown> | null;
  images: ApiImage[];
  investment_intelligence: InvestmentIntelligence | null;
  video_youtube?: string | null;
  // Dikembalikan GET /api/properties/:slug (lihat SELECT di
  // functions/api/properties/[slug].js) tapi dulu tidak dideklarasikan di sini,
  // padahal normalizePropertyDetail() membacanya. Tipe tertinggal dari API.
  meta_title?: string | null;
  meta_description?: string | null;
  // Endpoint DETAIL mengembalikan kelurahan (endpoint LIST tidak — lihat catatan
  // di normalizeProperty). Opsional supaya konsumen lama tetap valid.
  kelurahan?: string | null;
  // CATATAN: `status_legalitas` SENGAJA tidak diulang di sini — sudah opsional
  // di induknya. Dulu ia dideklarasikan ulang sebagai opsional padahal induknya
  // mewajibkannya, sehingga interface ini gagal meng-extend induk dan setiap
  // pemakaiannya sebagai ApiPropertyListItem ikut rusak.
}

export interface ApiLocation {
  id: number;
  nama: string;
  tipe: string;
  slug: string;
  parent_id: number | null;
  latitude: number | null;
  longitude: number | null;
}

export interface ApiLocationsData {
  items: ApiLocation[];
  total: number;
}

export interface ApiTestimonial {
  id: number;
  nama_klien: string;
  foto_url: string | null;
  lokasi: string | null;
  rating: number;
  isi_testimoni: string;
  jenis_transaksi: string | null;
  tanggal: string | null;
}

export interface ApiTestimonialsData {
  items: ApiTestimonial[];
  total: number;
}

export interface ApiBlogPost {
  id: number;
  judul: string;
  slug: string;
  cover: string | null;
  excerpt: string | null;
  kategori: string | null;
  tags: string[];
  reading_time_menit: number | null;
  published_at: string;
  author: string | null;
}

export interface ApiBlogData {
  items: ApiBlogPost[];
  pagination: ApiPagination;
}

/** Detail artikel dari GET /api/blog/:slug */
export interface ApiBlogDetail extends ApiBlogPost {
  konten: string | null;
  status: string;
  meta_title: string | null;
  meta_description: string | null;
  author_nama: string | null;
  created_at: string;
  updated_at: string;
}

/** Item list admin dari GET /api/admin/blog */
export interface ApiBlogAdminItem {
  id: number;
  judul: string;
  slug: string;
  kategori: string | null;
  status: string;
  published_at: string | null;
  created_at: string;
}

export interface BlogPostInput {
  judul: string;
  konten?: string;
  excerpt?: string;
  kategori?: string;
  tags?: string[];
  cover?: string;
  status?: 'draft' | 'published' | 'scheduled';
  meta_title?: string;
  meta_description?: string;
}

export interface ApiLeadRequest {
  nama: string;
  no_wa: string;
  tipe_pengirim: 'pembeli' | 'penjual' | 'broker';
  source_page: string;
  property_id?: number;
  asal_daerah?: string;
  budget?: string;
  rencana_pembayaran?: 'hard_cash' | 'soft_cash' | 'kpr';
  pesan?: string;
  /** Token Turnstile anti-bot (opsional; diverifikasi server bila TURNSTILE_SECRET di-set) */
  cf_turnstile_token?: string;
}

export interface ApiLeadResponse {
  lead_id: number;
  wa_url: string;
  wa_pesan: string;
  event_id?: string; // untuk dedup CAPI ↔ client Pixel (P4)
}

// ─────────────────────────────────────────────────────────────────────────────
// TIPE NORMALIZED (kompatibel dengan komponen UI yang sudah ada)
// ─────────────────────────────────────────────────────────────────────────────

import { getPropertyTypeLabel, getPropertyTypeEmoji } from './propertyTypes';

/**
 * Konversi ApiPropertyListItem → format Property yang dipakai komponen UI.
 * Semua perubahan field name dan 0/1 → boolean dilakukan di sini.
 */
export function normalizeProperty(p: ApiPropertyListItem) {
  const jenis = p.jenis_properti;
  return {
    id: p.id,
    kode: p.kode_listing,
    slug: p.slug,
    title: p.title,
    jenis: getPropertyTypeLabel(jenis),
    jenisRaw: jenis,
    jenisEmoji: getPropertyTypeEmoji(jenis),
    tujuan: p.tujuan,
    harga: p.harga,
    harga_lama: p.harga_lama ?? undefined,
    harga_sewa: p.harga_sewa_tahun ?? undefined,
    nego: Boolean(p.nego),
    nett: Boolean(p.nett),
    provinsi: p.provinsi,
    kabupaten: p.kabupaten,
    kecamatan: p.kecamatan,
    kelurahan: '',  // tidak ada di response list (privat)
    luas_tanah: p.luas_tanah ?? undefined,
    luas_bangunan: p.luas_bangunan ?? undefined,
    lebar_depan: p.lebar_depan ?? undefined,
    lantai: p.lantai ?? undefined,
    kamar_tidur: p.jumlah_kamar_tidur ?? undefined,
    kamar_mandi: p.jumlah_kamar_mandi ?? undefined,
    legalitas: p.legalitas,
    status_legalitas: p.status_legalitas ?? undefined,
    furnished: p.furnished ?? undefined,
    deskripsi: '',  // tidak ada di response list
    images: p.images_raw
      ? p.images_raw.split('|||').map(u => `/api/media?key=${encodeURIComponent(u)}`)
      : (p.cover_url ? [`/api/media?key=${encodeURIComponent(p.cover_url)}`] : []),
    badge_premium: Boolean(p.badge_premium),
    badge_featured: Boolean(p.badge_featured),
    badge_hot: Boolean(p.badge_hot),
    status_sold: Boolean(p.status_sold),
    properti_pilihan: Boolean(p.properti_pilihan),
    verified: Boolean(p.verified),
    views_count: p.views_count,
    income_per_bulan: p.income_per_bulan ?? undefined,
    pengeluaran_per_bulan: p.pengeluaran_per_bulan ?? undefined,
    status_publish: 'published' as const,
    published_at: p.published_at,
    updated_at: p.updated_at,
    // harga_per_m2 tersedia langsung dari API
    harga_per_m2: p.harga_per_m2 ?? undefined,
    harga_mode: p.harga_mode ?? 'total',
  };
}

export type NormalizedProperty = ReturnType<typeof normalizeProperty>;

/** Konversi ApiPropertyDetail → format detail yang dipakai halaman detail */
export function normalizePropertyDetail(p: ApiPropertyDetail) {
  const base = normalizeProperty(p);
  return {
    ...base,
    deskripsi: p.deskripsi ?? '',
    // ⚠️ Dulu di-hardcode '' di sini, menimpa nilai dari `normalizeProperty` DAN
    // membuang kelurahan yang dikembalikan endpoint detail. Akibatnya JSON-LD dan
    // halaman detail tidak pernah bisa menampilkan kelurahan meskipun datanya ada
    // di database (531 dari 533 properti terisi per 2026-08-03).
    kelurahan: p.kelurahan ?? '',
    latitude: p.latitude ?? undefined,
    longitude: p.longitude ?? undefined,
    gmaps_link: p.gmaps_link ?? undefined,
    details: p.details ?? undefined,
    images: p.images.map(img => `/api/media?key=${encodeURIComponent(img.url_webp)}`),
    imagesData: p.images,
    investment_intelligence: p.investment_intelligence ?? undefined,
    video_youtube: p.video_youtube ?? undefined,
    meta_title: p.meta_title ?? null,
    meta_description: p.meta_description ?? null,
  };
}

export type NormalizedPropertyDetail = ReturnType<typeof normalizePropertyDetail>;

// ─────────────────────────────────────────────────────────────────────────────
// FUNGSI FETCH — semua pakai { success, data, error } pattern
// ─────────────────────────────────────────────────────────────────────────────

async function apiFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<ApiResponse<T>> {
  try {
    const res = await fetch(`${BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', ...init?.headers },
      ...init,
    });
    const json = await res.json() as ApiResponse<T>;
    return { ...json, status: res.status };
  } catch (err) {
    return { success: false, error: String(err) };
  }
}

/** GET /api/health */
export async function getHealth() {
  return apiFetch<{ db: string; locations_count: number; timestamp: string; environment: string }>('/health');
}

/** GET /api/locations?parent_id= */
export async function getLocations(parentId?: number) {
  const qs = parentId != null ? `?parent_id=${parentId}` : '';
  return apiFetch<ApiLocationsData>(`/locations${qs}`);
}

/** GET /api/locations?all=1 — semua lokasi (semua level) untuk index smart-search */
export async function getAllLocations() {
  return apiFetch<ApiLocationsData>(`/locations?all=1`);
}

export interface PropertiesParams {
  tujuan?: string;
  jenis?: string;
  provinsi?: string;
  kabupaten?: string;
  kecamatan?: string;
  kelurahan?: string;
  harga_min?: number;
  harga_max?: number;
  kt?: number;
  km?: number;
  lantai?: number;
  lt?: number;
  lb?: number;
  q?: string;
  sort?: 'terbaru' | 'termurah' | 'termahal' | 'luas' | 'yield';
  page?: number;
  limit?: number;
}

/** GET /api/properties — list dengan filter & pagination */
export async function getProperties(params: PropertiesParams = {}) {
  const q = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== '' && val !== 0) {
      q.set(key, String(val));
    }
  }
  const qs = q.toString() ? `?${q.toString()}` : '';
  return apiFetch<ApiPropertiesData>(`/properties${qs}`);
}

/** GET /api/properties/:slug — detail 1 properti */
export async function getPropertyBySlug(slug: string) {
  return apiFetch<ApiPropertyDetail>(`/properties/${slug}`);
}

export interface MapPinItem {
  id: number;
  slug: string;
  title: string;
  harga: number;
  tujuan: string;
  jenis_properti: string;
  provinsi: string;
  kecamatan: string;
  kabupaten: string;
  luas_tanah: number | null;
  luas_bangunan: number | null;
  jumlah_kamar_tidur: number | null;
  jumlah_kamar_mandi: number | null;
  latitude: number;
  longitude: number;
  cover_url: string | null;
}

/** GET /api/properties/map — pin peta (hanya properti berkoordinat) */
export async function getMapProperties(params: { tujuan?: string; jenis?: string; kabupaten?: string } = {}) {
  const q = new URLSearchParams();
  if (params.tujuan) q.set('tujuan', params.tujuan);
  if (params.jenis)  q.set('jenis', params.jenis);
  if (params.kabupaten) q.set('kabupaten', params.kabupaten);
  const qs = q.toString() ? `?${q.toString()}` : '';
  return apiFetch<{ items: MapPinItem[] }>(`/properties/map${qs}`);
}

/** POST /api/leads ⚠️ K6 kritis */
export async function postLead(body: ApiLeadRequest) {
  return apiFetch<ApiLeadResponse>('/leads', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** POST /api/admin/login */
export async function adminLogin(email: string, password: string) {
  return apiFetch<{ nama: string; role: string }>('/admin/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

/** POST /api/admin/logout */
export async function adminLogout() {
  return apiFetch<{ message: string }>('/admin/logout', { method: 'POST' });
}

/** GET /api/admin/me */
export async function getAdminMe() {
  return apiFetch<{ sub: number; email: string; nama: string; role: string }>('/admin/me');
}

// ─── AI Providers (ViralFrame multi-provider) ────────────────────────────────
export type AiProviderId = 'gemini' | 'groq' | 'mistral' | 'deepseek';
export interface AiKeyInfo { configured: boolean; masked: string | null; source: 'db' | 'secret' | null }
export interface AiStatusInfo { color: 'green' | 'yellow' | 'red'; detail: string; configured: boolean }

/** GET /api/admin/settings/ai-keys — key ter-mask per provider */
export async function getAiKeys() {
  return apiFetch<Record<AiProviderId, AiKeyInfo>>('/admin/settings/ai-keys');
}

/** PATCH /api/admin/settings/ai-keys — simpan key (kirim hanya yang diubah) */
export async function saveAiKeys(body: Partial<Record<AiProviderId, string>>) {
  return apiFetch<{ updated: string[] }>('/admin/settings/ai-keys', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** GET /api/admin/settings/ai-status — status kuota (hijau/kuning/merah) per provider */
export async function getAiStatus() {
  return apiFetch<Record<AiProviderId, AiStatusInfo>>('/admin/settings/ai-status');
}

// ── Scheduler ViralFrame (Buffer + Zernio) ──────────────────────────────────
export type SchedulerProviderId = 'buffer' | 'zernio';
/** Rentang jam tayang. Menit persisnya diundi ber-seed di dalam rentang ini,
 *  lalu tiap platform digeser beberapa menit lagi (migrasi 0041). */
export interface JendelaJam { nama: string; mulai: string; akhir: string }
/** Preset akun utama (2026-08-15): N jam posting tetap + drift linear per hari
 *  — mekanisme lama, editable, menggantikan jendela+seed KHUSUS akun utama. */
export interface PresetUtama { slots: string[]; intervalMenit: number }
/** Mode jadwal sebuah akun (2026-11-05): 'utama' = kartu Jam Posting Agent
 *  Utama; 'manual' = jam tetap milik agent itu (jadwal_manual, migrasi 0057);
 *  'otomatis' = ramp 1→2→3 + jendela primetime. */
export type ModeJadwal = 'utama' | 'manual' | 'otomatis';
export interface SchedulerConfig {
  jendela: JendelaJam[];
  min_panjang_menit?: number;
  preset_utama?: PresetUtama;
}

/** GET /api/admin/settings/scheduler-config — preset jam posting */
export async function getSchedulerConfig() {
  return apiFetch<SchedulerConfig>('/admin/settings/scheduler-config');
}

/** PATCH /api/admin/settings/scheduler-config — balasan cuma berisi field yang
 *  dikirim (jendela ATAU preset_utama, nilai yang sudah dinormalisasi server:
 *  diurutkan/di-dedupe), bukan objek statis "{updated:true}". */
export async function saveSchedulerConfig(body: Partial<SchedulerConfig>) {
  return apiFetch<Partial<SchedulerConfig>>('/admin/settings/scheduler-config', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export interface SchedulerAccountsResult {
  buffer: { ok: boolean; error?: string; channels?: { id: string; name: string; service: string }[] };
  zernio: { ok: boolean; error?: string; accounts?: { id: string | null; platform: string | null; name: string | null; raw?: unknown }[] };
}

/** GET /api/admin/settings/scheduler-accounts?character_id= — daftar channel Buffer
 *  & akun Zernio yang tertaut pada akun agent tsb (untuk mengisi channel ID). */
export async function getSchedulerAccounts(characterId: number) {
  return apiFetch<SchedulerAccountsResult>(`/admin/settings/scheduler-accounts?character_id=${characterId}`);
}

// ── Akun per agent (storage Cloudinary + scheduler) ─────────────────────────
// Rahasia hanya diterima dalam bentuk ter-mask. Mengirim balik nilai ber-'•'
// saat menyimpan = "jangan ubah field ini" (backend melewatinya).
export type SchedulerPlatform = 'youtube' | 'tiktok' | 'threads' | 'facebook' | 'instagram';
/** Provider ditentukan PER PLATFORM per agent — bukan pasangan tetap. Akun Monica
 *  menaruh Threads di Buffer & Instagram di Zernio; agent lain kebalikannya.
 *  Lihat migrasi 0038. */
export type AgentChannels = Partial<Record<SchedulerPlatform, { provider: SchedulerProviderId; id: string }>>;

export interface AgentAccount {
  character_id: number;
  nama: string;
  gmail: string;
  spesialis: string[];
  cloudinary_name: string;
  cloudinary_api_key: string;
  cloudinary_api_secret_masked: string | null;
  buffer_api_key_masked: string | null;
  zernio_api_key_masked: string | null;
  channels: AgentChannels;
  storage_siap: boolean;
  scheduler_siap: boolean;
  video_aktif: number;
  /** Video yang benar-benar akan dikirim cron (aktif, ber-URL, belum pernah
   *  dikirim). Dasar perkiraan "±hari" & peringatan stok. Tidak ada di respons
   *  server lama → opsional. */
  stok_antre?: number;
  /** Jam kirim ke Buffer/Zernio (WIB, kelipatan 30 menit) — BUKAN jam tayang. */
  jam_auto: string;
  auto_aktif: boolean;
  mulai_aktif: string | null;
  auto_terakhir: string | null;
  /** `belum_pasti` (2026-11-17): video yang platformnya timeout/5xx — post-nya
   *  mungkin sudah ada. Bukan kegagalan; tidak ada di hasil lama (undefined). */
  auto_hasil: { terjadwal: number; belum_pasti?: number; gagal: number; alasan: string | null } | null;
  /** Kuota harian efektif: agent utama & mode manual = jumlah jam, mode
   *  otomatis naik menurut hari nyata (1→2→3). */
  kuota: number;
  hari: number | null;
  utama: boolean;
  mode_jadwal: ModeJadwal;
  /** Jam manual tersimpan — hanya terisi saat mode_jadwal === 'manual'. */
  jadwal_manual: PresetUtama | null;
  /** Kuota bila agent ini memakai mode Otomatis (ramp). null untuk agent utama. */
  kuota_otomatis: number | null;
}

export interface AgentAccountInput {
  gmail?: string;
  jam_auto?: string;
  auto_aktif?: boolean;
  spesialis?: string[];
  cloudinary_name?: string;
  cloudinary_api_key?: string;
  cloudinary_api_secret?: string;
  buffer_api_key?: string;
  zernio_api_key?: string;
  channels?: AgentChannels;
  /** Objek = mode Manual (kuota = jumlah jam); null = kembali ke Otomatis. */
  jadwal_manual?: PresetUtama | null;
}

/** 'terpusat' = semua agent memakai akun agent utama (storage + scheduler);
 *  'per_agent' = tiap agent memakai akunnya sendiri. Lihat migrasi 0040. */
export type ModeAkun = 'terpusat' | 'per_agent';

/** GET /api/admin/viralframe/agent-accounts */
export async function getAgentAccounts() {
  return apiFetch<{
    items: AgentAccount[]; mode: ModeAkun; utama: number | null;
    auto_aktif: boolean; auto_terakhir: string | null;
  }>('/admin/viralframe/agent-accounts');
}

/** PATCH /api/admin/viralframe/agent-accounts — mode akun global */
export async function saveModeAkun(body: { mode?: ModeAkun; utama?: number; auto_aktif?: boolean }) {
  return apiFetch<{ mode: ModeAkun; utama: number | null; auto_aktif: boolean }>('/admin/viralframe/agent-accounts', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export interface AgentBaruInput {
  nama: string;
  /** data:image/webp;base64,… — dibuat di browser (lihat TambahAgentForm). */
  foto: string;
  gender?: string;
  usia?: number | null;
  etnik?: string;
  style?: string;
  ciri_fisik?: string;
}

/**
 * POST /api/admin/viralframe/characters — tambah agent Konten Agent baru.
 * Form-nya dulu ada di meja kerja Viral Frame (dihapus 2026-11-21); sejak
 * 2026-11-28 di kartu Akun Agent. Akun & scheduler diisi sesudahnya lewat
 * saveAgentAccount — agent baru otomatis muncul di daftar (LEFT JOIN).
 */
export async function tambahAgent(body: AgentBaruInput) {
  return apiFetch<{ pesan: string; karakter: { id: number; nama: string } }>('/admin/viralframe/characters', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** PUT /api/admin/viralframe/agent-accounts/:id */
export async function saveAgentAccount(characterId: number, body: AgentAccountInput) {
  return apiFetch<{ updated: string[] }>(`/admin/viralframe/agent-accounts/${characterId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}


/** Status slot harian SATU akun (migrasi 0041). Bentuknya berubah total dari
 *  versi 5-slot-global: sekarang per akun, berkuota, dan jamnya rentang. */
export interface StatusSlotAkun {
  akun_id: number;
  kuota: number;
  hari_nyata: number | null;
  akun_utama: boolean;
  mode_jadwal?: ModeJadwal;
  terisi: number;
  sisa: number;
  platform: string[];
  /** `terpakai` per jendela — JANGAN diturunkan dari `terisi`, jendela yang
   *  terisi tidak selalu berurutan. */
  rencana: { nama: string; terpakai: boolean; waktu: Record<string, string> }[];
  tersedia: number;
  /** Ditolak provider dan belum pulih. */
  gagal: { platform: string; error: string | null }[];
  /** Ambigu (timeout/5xx/409) — post-nya mungkin sudah ada. Tidak ada di
   *  respons server lama, jadi opsional. */
  belum_pasti?: { platform: string; error: string | null }[];
}

// ── Performa konten (metrik ditarik otomatis dari Buffer & Zernio, migrasi 0061)
// Aturan statistik: functions/_lib/metrikKonten.js → analisisPerforma().
export interface PerformaKelompok {
  nilai: string;
  /** Jumlah VIDEO (bukan post). */
  n: number;
  n_listing: number;
  n_agent: number;
  /** Median indeks video (views D7 ÷ median akun+platform+minggu). 1 = performa biasa akun itu. */
  median_indeks: number | null;
  /** Porsi video dengan indeks > 1 (0–1). */
  menang: number;
  /** Σinteraksi ÷ Σviews × 1000. */
  kualitas_per_1000: number | null;
  retensi: number | null;
  /** < 8 video ATAU < 3 listing. */
  data_kurang: boolean;
}
export type StatusGrupPerforma = 'sehat' | 'lemah' | 'data_kurang' | 'tanpa_data';
export interface PerformaGrid {
  akun_id: number;
  agent: string | null;
  platform: string;
  n_post: number;
  n_matang: number;
  /** Post berumur ≥ 2 hari, dan berapa yang pernah ditemukan di provider. */
  n_lama: number;
  n_ditemukan: number;
  cakupan_rendah: boolean;
  median_views_d7: number | null;
  persen_nol: number | null;
  retensi: number | null;
  kualitas_per_1000: number | null;
  /** Median views D7 per minggu terbit (Senin), lama → baru, maks 6 minggu. */
  tren: { minggu: string; median: number | null; n: number }[];
  status: StatusGrupPerforma;
}
export interface PerformaVideo {
  video_id: number;
  indeks: number;
  total_views_d7: number;
  agent: string | null;
  talent: string | null;
  kode_listing: string | null;
  jenis_properti: string | null;
  kecamatan: string | null;
  harga: number | null;
  durasi_detik: number | null;
  poster_url: string | null;
  terbit_at: string;
  platform: { platform: string; views_d7: number; indeks: number; kualitas: number | null; retensi: number | null }[];
}
export interface PerformaData {
  filter: { hari: number; platform: string | null; character_id: number | null };
  ditarik_terakhir: string | null;
  agent: { id: number; nama: string }[];
  n_post: number;
  n_matang: number;
  n_video_berindeks: number;
  n_listing_berindeks: number;
  metode: { ambang_sehat_views: number; ambang_sehat_rasio: number; n_min_video: number; n_min_listing: number; n_min_minggu: number; top_min_platform: number };
  ringkasan: { platform: string; n_post: number; n_matang: number; median_views_d7: number | null; total_views: number; kualitas_per_1000: number | null; retensi: number | null; n_akun_sehat: number }[];
  grid: PerformaGrid[];
  akun_lemah: { akun_id: number; agent: string; platform: string; n: number; median_views_d7: number; median_platform: number }[];
  tak_ditemukan: { akun_id: number; agent: string | null; platform: string; n_lama: number; n_ditemukan: number }[];
  top: PerformaVideo[];
  pola: { dimensi: string; n_terisi: number; kelompok: PerformaKelompok[] }[];
}

/** GET /api/admin/viralframe/performa */
export async function getPerforma(q: { hari: number; platform?: string; characterId?: number }) {
  const p = new URLSearchParams({ hari: String(q.hari) });
  if (q.platform) p.set('platform', q.platform);
  if (q.characterId) p.set('character_id', String(q.characterId));
  return apiFetch<PerformaData>(`/admin/viralframe/performa?${p.toString()}`);
}

export async function getScheduleSlotsStatus(characterId: number) {
  return apiFetch<StatusSlotAkun>(`/admin/viralframe/schedule/status?character_id=${characterId}`);
}


// ── Isi pasal perjanjian (Tahap C2, migrasi 0063/0064) ──────────────────────
// Aturan & render: functions/_lib/teksPerjanjian.js.
export interface BlokPasal { judul: string; isi: string }
export interface VarianPasal { listing: 'open' | 'exclusive'; tx: { kode: 'jual' | 'sewa' | 'jual_sewa'; label: string; hasil: string; pihak: string } }
export interface PasalPerjanjian {
  id: number;
  kode_perjanjian: string;
  status: string;
  terkunci: boolean;
  salinan_rusak: boolean;
  /** template = belum ada salinan; salinan = salinan template; kustom = disunting admin; arsip_pdf = signed lama. */
  sumber: 'template' | 'salinan' | 'kustom' | 'arsip_pdf';
  template_versi: number;
  diubah_oleh: string | null;
  diubah_at: string | null;
  varian: VarianPasal;
  varian_sekarang: VarianPasal;
  blok: BlokPasal[];
  data_render: Record<string, string | number | null>;
  placeholder: Record<string, string>;
}
export async function getPasalPerjanjian(id: number | string) {
  return apiFetch<PasalPerjanjian>(`/admin/agreements/${id}/pasal`);
}
export async function simpanPasalPerjanjian(id: number | string, body: { blok: BlokPasal[] } | { reset: true }) {
  return apiFetch<PasalPerjanjian>(`/admin/agreements/${id}/pasal`, { method: 'PUT', body: JSON.stringify(body) });
}

// ── Template perjanjian berversi (Tahap C3, migrasi 0065) ───────────────────
export type ListingTemplate = 'open' | 'exclusive';
export type TujuanTemplate = 'jual' | 'sewa' | 'jual_sewa';
export interface BlokTemplate extends BlokPasal { berlaku: { listing: ListingTemplate[]; tujuan: TujuanTemplate[] } }
export interface RiwayatTemplate { versi: number; catatan: string | null; dibuat_oleh: string | null; dibuat_at: string | null }
export interface TemplatePerjanjian {
  aktif: { versi: number; blok: BlokTemplate[] };
  riwayat: RiwayatTemplate[];
  placeholder: Record<string, string>;
  data_contoh: Record<string, string | number | null>;
}
export async function getTemplatePerjanjian() {
  return apiFetch<TemplatePerjanjian>('/admin/perjanjian-template');
}
export async function getVersiTemplatePerjanjian(versi: number) {
  return apiFetch<{ versi: number; blok: BlokTemplate[] }>(`/admin/perjanjian-template?versi=${versi}`);
}
export async function simpanTemplatePerjanjian(body: { blok: BlokTemplate[]; catatan?: string }) {
  return apiFetch<TemplatePerjanjian>('/admin/perjanjian-template', { method: 'POST', body: JSON.stringify(body) });
}

// ── Portofolio "bukti kerja" (migrasi 0062) ─────────────────────────────────
// Aturan validasi & label kategori: functions/_lib/portfolio.js.
export type KategoriPortfolio = 'ajb' | 'survey' | 'negosiasi' | 'serah_terima' | 'lainnya';
export interface PortfolioItem {
  id: number;
  kategori: KategoriPortfolio;
  foto_key: string;
  thumb_key: string;
  keterangan: string;
  lokasi: string | null;
  tanggal: string | null;
  property_id: number | null;
  kode_listing: string | null;
  tampil: number;
  aman_dikonfirmasi: number;
  urutan: number;
  dibuat_at: string;
  diubah_at: string | null;
}
/** Item publik (beranda & /portfolio) — hanya yang `tampil = 1`. */
export interface PortfolioPublik {
  id: number;
  kategori: KategoriPortfolio;
  foto_key: string;
  thumb_key: string;
  keterangan: string;
  lokasi: string | null;
  tanggal: string | null;
  /** Path listing terkait (hanya bila listing masih tayang). */
  url_listing: string | null;
}
export type IsianPortfolio = Partial<{
  kategori: KategoriPortfolio; keterangan: string; lokasi: string; tanggal: string;
  kode_listing: string; aman_dikonfirmasi: boolean; tampil: boolean;
}>;
/** URL publik foto portofolio (prefiks portfolio/ diizinkan di /api/media). */
export const urlFotoPortfolio = (key: string) => `/api/media?key=${encodeURIComponent(key)}`;

export async function getPortfolioAdmin() {
  return apiFetch<{ items: PortfolioItem[] }>('/admin/portfolio');
}
export async function unggahFotoPortfolio(foto: string, thumb: string) {
  return apiFetch<{ foto_key: string; thumb_key: string }>('/admin/portfolio/foto', {
    method: 'POST', body: JSON.stringify({ foto, thumb }),
  });
}
export async function buatPortfolio(body: IsianPortfolio & { foto_key: string; thumb_key: string }) {
  return apiFetch<{ item: PortfolioItem }>('/admin/portfolio', { method: 'POST', body: JSON.stringify(body) });
}
export async function ubahPortfolio(id: number, body: IsianPortfolio) {
  return apiFetch<{ item: PortfolioItem }>(`/admin/portfolio/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}
/**
 * Ganti foto item (setelah "Tutup bagian sensitif" pada foto tersimpan). Key
 * baru dari unggahFotoPortfolio; server menghapus objek lama dari R2.
 * `foto_lama_terhapus: false` = versi lama masih ada di penyimpanan (langka) —
 * WAJIB dilaporkan ke admin, karena versi itu belum disensor.
 */
export async function gantiFotoPortfolio(id: number, keys: { foto_key: string; thumb_key: string }) {
  return apiFetch<{ item: PortfolioItem; foto_lama_terhapus: boolean; foto_lama_gagal?: string[] }>(
    `/admin/portfolio/${id}`, { method: 'PATCH', body: JSON.stringify(keys) },
  );
}
export async function hapusPortfolio(id: number) {
  return apiFetch<{ id: number; dihapus: boolean }>(`/admin/portfolio/${id}`, { method: 'DELETE' });
}
export async function urutPortfolio(ids: number[]) {
  return apiFetch<{ jumlah: number }>('/admin/portfolio/urutan', { method: 'POST', body: JSON.stringify({ ids }) });
}

/** GET /api/testimonials */
export async function getTestimonials() {
  return apiFetch<ApiTestimonialsData>('/testimonials');
}

/** GET /api/blog */
export async function getBlogPosts(params: { limit?: number; page?: number } = {}) {
  const q = new URLSearchParams();
  if (params.limit) q.set('limit', String(params.limit));
  if (params.page)  q.set('page',  String(params.page));
  const qs = q.toString() ? `?${q.toString()}` : '';
  return apiFetch<ApiBlogData>(`/blog${qs}`);
}

/** GET /api/blog/:slug — detail 1 artikel publik */
export async function getBlogBySlug(slug: string) {
  return apiFetch<ApiBlogDetail>(`/blog/${slug}`);
}

/** GET /api/admin/blog — list semua artikel (admin) */
export async function getBlogPostsAdmin() {
  return apiFetch<{ items: ApiBlogAdminItem[]; total: number }>('/admin/blog');
}

/** POST /api/admin/blog — buat artikel baru */
export async function createBlogPost(input: BlogPostInput) {
  return apiFetch<{ id: number; slug: string }>('/admin/blog', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** GET /api/admin/blog/:id — detail artikel (admin, semua status) */
export async function getBlogPostAdmin(id: number) {
  return apiFetch<ApiBlogDetail>(`/admin/blog/${id}`);
}

/** PATCH /api/admin/blog/:id — update artikel */
export async function updateBlogPost(id: number, input: Partial<BlogPostInput>) {
  return apiFetch<{ pesan: string }>(`/admin/blog/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

/** DELETE /api/admin/blog/:id — hapus artikel */
export async function deleteBlogPost(id: number) {
  return apiFetch<{ success: boolean }>(`/admin/blog/${id}`, { method: 'DELETE' });
}

// ─── Upload Studio (2026-12-02) ──────────────────────────────────────────────

/** Satu properti dari GET /api/admin/properties — hanya field yang dipakai Upload Studio. */
export interface PropertiStudio {
  id: number;
  kode_listing: string;
  title: string;
  jenis_properti: string;
  tujuan: string;
  harga: number | null;
  harga_sewa_tahun: number | null;
  nego: number | null;
  kecamatan: string | null;
  kabupaten: string | null;
  provinsi: string | null;
  status_publish: string;
  status_sold: number | null;
  badge_premium: number | null;
  badge_featured: number | null;
  badge_hot: number | null;
  properti_pilihan: number | null;
  /** Key R2 foto sampul (property-photos/…), bukan URL. */
  cover_url: string | null;
}

/** GET /api/admin/properties — daftar lengkap untuk grid Upload Studio. */
export async function getPropertiStudio() {
  return apiFetch<{ properties: PropertiStudio[]; total: number; truncated: boolean }>('/admin/properties');
}

export interface RingkasanStudio {
  property_id: number;
  /** Video aktif (bukan Sampah) properti ini di SEMUA agent. */
  jumlah_video: number;
  /** Nomor angle terbesar yang pernah dipakai (termasuk Sampah). 0 = belum ada. */
  angle_terakhir: number;
}

/** GET /api/admin/viralframe/upload-studio — agent tujuan + ringkasan per properti. */
export async function getRingkasanStudio() {
  return apiFetch<{ tujuan: { id: number; nama: string } | null; ringkasan: RingkasanStudio[] }>('/admin/viralframe/upload-studio');
}

/** POST /api/admin/viralframe/upload-studio/caption — caption + 5 hashtag AI, dicek rotasinya di server. */
export async function generateCaptionStudio(body: { property_id: number; angle_no?: number; hindari?: string[] }) {
  return apiFetch<{ isi: string; peringatan: string[]; masih_mirip: boolean; provider: string | null }>(
    '/admin/viralframe/upload-studio/caption',
    { method: 'POST', body: JSON.stringify(body) },
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// RE-EXPORT formatRupiah agar komponen tidak perlu import dari dua tempat.
// ⚠️ Sumbernya ./format, BUKAN data/mockData: re-export dari mockData dulu
// menyeret 13,8 KB data tiruan ke chunk SSR & ke setiap halaman browser.
// ─────────────────────────────────────────────────────────────────────────────
export { formatRupiah, formatRupiahFull } from './format';
