import type { ParticipantInput } from '@/services/storage';

const FIRST_NAMES = [
  'Aditya', 'Budi', 'Citra', 'Dewi', 'Eko', 'Fajar', 'Gita', 'Hendra', 'Indah', 'Joko',
  'Kartika', 'Lukman', 'Maya', 'Nadia', 'Oki', 'Putra', 'Putri', 'Rizky', 'Sari', 'Taufik',
  'Utami', 'Vina', 'Wahyu', 'Yudi', 'Zaskia', 'Andi', 'Bagus', 'Chandra', 'Dian', 'Farhan',
  'Galih', 'Hana', 'Irfan', 'Kevin', 'Lestari', 'michael', 'Nanda', 'Pratama', 'Rama', 'Shinta',
].map((s) => s.charAt(0).toUpperCase() + s.slice(1));

const LAST_NAMES = [
  'Santoso', 'Wijaya', 'Kusuma', 'Pratama', 'Saputra', 'Hidayat', 'Nugroho', 'Setiawan',
  'gunawan', 'Halim', 'Susanto', 'Permana', 'Wibowo', 'Siregar', 'Nasution', 'Utomo',
  'Hartono', 'Suryadi', 'Mahendra', 'Kurniawan', 'Lesmana', 'Tanuwijaya', 'Purnomo', 'Hakim',
  'Ramadhan', 'Firmansyah', 'Budiman', 'Hardiansyah', 'Sulistyo', 'Subagyo',
].map((s) => s.charAt(0).toUpperCase() + s.slice(1));

const MARATHON_CATEGORIES = [
  'Full Marathon (42K)',
  'Half Marathon (21K)',
  '10K Run',
  '5K Fun Run',
];

/**
 * Generates `count` (default 1,000) realistic marathon participants with 6-digit
 * leading-zero string Bib numbers ("000001" .. "001000").
 */
export function generateDummyParticipants(
  count: number = 1000,
  startBibIndex: number = 1
): ParticipantInput[] {
  const list: ParticipantInput[] = [];
  for (let i = 0; i < count; i++) {
    const num = startBibIndex + i;
    const bib = String(num).padStart(6, '0');
    const first = FIRST_NAMES[(i * 7) % FIRST_NAMES.length];
    const last = LAST_NAMES[(i * 13 + Math.floor(i / FIRST_NAMES.length)) % LAST_NAMES.length];
    const category = MARATHON_CATEGORIES[i % MARATHON_CATEGORIES.length];

    list.push({
      bib_number: bib,
      full_name: `${first} ${last}`,
      category,
      eligibility_status: 'eligible',
    });
  }
  return list;
}
