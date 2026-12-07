import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { Participant, EligibilityStatus, DrawRecord } from '@/types';
import type { ParticipantInput } from './storage';

export interface ColumnMapping {
  bibColumn: string;
  bibPrefixColumn?: string;
  teamColumn?: string;
  nameColumn: string;
  categoryColumn: string;
  statusColumn: string;
}

export interface RawSheetData {
  fileName: string;
  headers: string[];
  rawRows: Record<string, unknown>[];
  suggestedMapping: ColumnMapping;
}

export interface ParsedRowValidation {
  rowNumber: number;
  data: ParticipantInput;
  isValid: boolean;
  errors: string[];
  isInternalDuplicate: boolean;
  isExistingDuplicate: boolean;
}

export interface ParseResult {
  fileName: string;
  headers: string[];
  mapping: ColumnMapping;
  totalRows: number;
  validRows: ParsedRowValidation[];
  invalidRows: ParsedRowValidation[];
  internalDuplicatesCount: number;
  existingDuplicatesCount: number;
  ekidenTeamsMergedCount?: number;
  canImport: boolean;
}

const BIB_CANDIDATES = [
  'bib',
  'bib_number',
  'bibnumber',
  'bib number',
  'nomor bib',
  'no bib',
  'number',
  'no',
  'no.',
  'runner_bib',
  'peserta_no',
];

const BIB_PREFIX_CANDIDATES = [
  'gen',
  'gender',
  'sex',
  'jk',
  'jeniskelamin',
  'kelamin',
  'bibprefix',
  'bib_prefix',
  'prefix',
  'mf',
  'm/f',
];

const TEAM_CANDIDATES = [
  'team',
  'team_name',
  'teamname',
  'team name',
  'namatim',
  'nama tim',
  'ekiden team',
  'ekiden_team',
  'tim',
  'squad',
];

const NAME_CANDIDATES = [
  'name',
  'full_name',
  'fullname',
  'full name',
  'nama',
  'nama lengkap',
  'runner',
  'runner_name',
  'participant',
  'athlete',
];

const CATEGORY_CANDIDATES = [
  'category',
  'running_category',
  'running category',
  'kategori',
  'distance',
  'jarak',
  'race',
  'group',
  'division',
  'event',
];

const STATUS_CANDIDATES = [
  'status',
  'eligibility',
  'eligibility_status',
  'eligibility status',
  'eligible',
];

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[\s_.-]/g, '');
}

function normalizeBibPrefixValue(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'm' || s === 'male' || s === 'laki-laki' || s === 'lakilaki' || s === 'pria' || s === 'l') {
    return 'M';
  }
  if (s === 'f' || s === 'female' || s === 'perempuan' || s === 'wanita' || s === 'p' || s === 'w') {
    return 'F';
  }
  if (/^[a-z]$/i.test(s)) {
    return s.toUpperCase();
  }
  return '';
}

function matchBestHeader(headers: string[], candidates: string[]): string {
  for (const ck of candidates) {
    const normCk = normalizeKey(ck);
    const exact = headers.find((h) => normalizeKey(h) === normCk);
    if (exact) return exact;
  }
  for (const ck of candidates) {
    const normCk = normalizeKey(ck);
    if (normCk.length < 3) continue;
    const partial = headers.find((h) => normalizeKey(h).includes(normCk));
    if (partial) return partial;
  }
  return '';
}

export const ImportExportService = {
  /**
   * Read CSV or XLSX into raw rows + headers + suggested field mapping
   */
  async extractRawData(file: File): Promise<RawSheetData> {
    const fileName = file.name;
    const extension = fileName.split('.').pop()?.toLowerCase();

    let rawRows: Record<string, unknown>[] = [];

    if (extension === 'csv') {
      rawRows = await this.parseCsv(file);
    } else if (extension === 'xlsx' || extension === 'xls') {
      rawRows = await this.parseExcel(file);
    } else {
      throw new Error(
        `Unsupported file type: .${extension || 'unknown'}. Please select a .csv or .xlsx file.`
      );
    }

    const headerSet = new Set<string>();
    rawRows.slice(0, 20).forEach((row) => {
      Object.keys(row).forEach((k) => {
        if (k.trim()) headerSet.add(k);
      });
    });
    const headers = Array.from(headerSet);

    const suggestedMapping = this.detectDefaultMapping(headers, rawRows);

    return {
      fileName,
      headers,
      rawRows,
      suggestedMapping,
    };
  },

  detectDefaultMapping(
    headers: string[],
    sampleRows: Record<string, unknown>[] = []
  ): ColumnMapping {
    const bibColumn = matchBestHeader(headers, BIB_CANDIDATES) || headers[0] || '';
    const nameColumn = matchBestHeader(headers, NAME_CANDIDATES) || headers[1] || '';
    const categoryColumn = matchBestHeader(headers, CATEGORY_CANDIDATES) || '';
    const statusColumn = matchBestHeader(headers, STATUS_CANDIDATES) || '';

    const candidatePrefixCol = matchBestHeader(headers, BIB_PREFIX_CANDIDATES);
    let bibPrefixColumn = '';
    if (candidatePrefixCol && candidatePrefixCol !== bibColumn) {
      if (sampleRows.length === 0) {
        bibPrefixColumn = candidatePrefixCol;
      } else {
        const hasValidPrefix = sampleRows.some(
          (r) => normalizeBibPrefixValue(r[candidatePrefixCol]).length === 1
        );
        const bibNeedsPrefix = sampleRows.some((r) => {
          const b = String(r[bibColumn] ?? '').trim();
          return /^\d+$/.test(b);
        });
        if (hasValidPrefix && bibNeedsPrefix) {
          bibPrefixColumn = candidatePrefixCol;
        }
      }
    }

    const candidateTeamCol = matchBestHeader(headers, TEAM_CANDIDATES);
    let teamColumn = '';
    if (
      candidateTeamCol &&
      candidateTeamCol !== bibColumn &&
      candidateTeamCol !== nameColumn &&
      candidateTeamCol !== categoryColumn &&
      candidateTeamCol !== statusColumn
    ) {
      if (sampleRows.length === 0) {
        teamColumn = candidateTeamCol;
      } else {
        const hasEkidenTeamValue = sampleRows.some((r) => {
          const teamVal = String(r[candidateTeamCol] ?? '').trim();
          if (!teamVal) return false;
          const catVal = categoryColumn ? String(r[categoryColumn] ?? '').toLowerCase() : 'ekiden';
          return catVal.includes('ekiden');
        });
        if (hasEkidenTeamValue) {
          teamColumn = candidateTeamCol;
        }
      }
    }

    return {
      bibColumn,
      bibPrefixColumn,
      teamColumn,
      nameColumn,
      categoryColumn,
      statusColumn,
    };
  },

  async parseFile(
    file: File,
    existingBibs: Set<string>,
    customMapping?: ColumnMapping
  ): Promise<ParseResult> {
    const rawData = await this.extractRawData(file);
    const mapping = customMapping || rawData.suggestedMapping;
    return this.validateRawRows(
      rawData.fileName,
      rawData.rawRows,
      existingBibs,
      rawData.headers,
      mapping
    );
  },

  parseCsv(file: File): Promise<Record<string, unknown>[]> {
    return new Promise((resolve, reject) => {
      Papa.parse(file, {
        header: true,
        dynamicTyping: false, // Strictly keep all values (including "000123") as strings!
        skipEmptyLines: 'greedy',
        transformHeader: (h) => h.trim(),
        complete: (results) => {
          resolve(results.data as Record<string, unknown>[]);
        },
        error: (err) => {
          reject(new Error(`Failed to parse CSV: ${err.message}`));
        },
      });
    });
  },

  async parseExcel(file: File): Promise<Record<string, unknown>[]> {
    const arrayBuffer = await file.arrayBuffer();
    // raw: false + cellText: true guarantees formatted strings like "000123" are never stripped of leading zeros
    const workbook = XLSX.read(arrayBuffer, { type: 'array', cellText: true, raw: false });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('Excel workbook contains no sheets');
    }
    const worksheet = workbook.Sheets[firstSheetName];
    const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
      raw: false,
      defval: '',
    });
    return data;
  },

  validateRawRows(
    fileName: string,
    rawRows: Record<string, unknown>[],
    existingBibs: Set<string>,
    headers: string[] = [],
    mapping?: ColumnMapping
  ): ParseResult {
    const validRows: ParsedRowValidation[] = [];
    const invalidRows: ParsedRowValidation[] = [];
    const seenBibsInFile = new Map<string, number>();
    const seenEkidenTeams = new Map<string, ParsedRowValidation>();

    const effectiveHeaders =
      headers.length > 0
        ? headers
        : rawRows.length > 0
        ? Object.keys(rawRows[0])
        : [];
    const activeMapping = mapping || this.detectDefaultMapping(effectiveHeaders, rawRows);

    let internalDuplicatesCount = 0;
    let existingDuplicatesCount = 0;
    let ekidenTeamsMergedCount = 0;

    rawRows.forEach((row, idx) => {
      const rowNum = idx + 1;
      const errors: string[] = [];

      const bibRaw = activeMapping.bibColumn
        ? row[activeMapping.bibColumn]
        : this.findFieldValue(row, BIB_CANDIDATES);
      const prefixRaw = activeMapping.bibPrefixColumn
        ? row[activeMapping.bibPrefixColumn]
        : '';
      const teamRaw = activeMapping.teamColumn
        ? row[activeMapping.teamColumn]
        : '';
      const nameRaw = activeMapping.nameColumn
        ? row[activeMapping.nameColumn]
        : this.findFieldValue(row, NAME_CANDIDATES);
      const categoryRaw = activeMapping.categoryColumn
        ? row[activeMapping.categoryColumn]
        : this.findFieldValue(row, CATEGORY_CANDIDATES);
      const statusRaw = activeMapping.statusColumn
        ? row[activeMapping.statusColumn]
        : this.findFieldValue(row, STATUS_CANDIDATES);

      // Strictly preserve string formatting and leading zeros (e.g. "000123"),
      // prepending M/F gender prefix when a separate Gender/Prefix column is mapped.
      const baseBib = bibRaw !== undefined && bibRaw !== null ? String(bibRaw).trim() : '';
      const normalizedPrefix = activeMapping.bibPrefixColumn
        ? normalizeBibPrefixValue(prefixRaw)
        : '';
      let bibNumber = baseBib;
      if (normalizedPrefix && baseBib && !/^[a-zA-Z]/.test(baseBib)) {
        const paddedDigits = /^\d+$/.test(baseBib) && baseBib.length < 5
          ? baseBib.padStart(5, '0')
          : baseBib;
        bibNumber = `${normalizedPrefix}${paddedDigits}`;
      }
      const runnerName = nameRaw !== undefined && nameRaw !== null ? String(nameRaw).trim() : '';
      const teamName = teamRaw !== undefined && teamRaw !== null ? String(teamRaw).trim() : '';
      const category =
        categoryRaw !== undefined && categoryRaw !== null && String(categoryRaw).trim()
          ? String(categoryRaw).trim()
          : 'Full Marathon';

      const isEkidenTeamRow = category.toLowerCase().includes('ekiden') && teamName.length > 0;
      const fullName = isEkidenTeamRow ? teamName : runnerName;

      let status: EligibilityStatus = 'eligible';
      const sLower = String(statusRaw || '').toLowerCase().trim();
      if (sLower.includes('inelig') || sLower === 'no' || sLower === 'false') {
        status = 'ineligible';
      } else if (sLower.includes('disq') || sLower.includes('dq')) {
        status = 'disqualified';
      } else if (sLower && sLower !== 'eligible' && sLower !== 'yes' && sLower !== 'true' && sLower !== '1') {
        errors.push(`Unrecognized eligibility value "${String(statusRaw).trim()}"`);
      }

      // Collapse multi-member Ekiden rows (e.g. 4 runners in 1 team) into 1 representative entry
      // displaying the Team Name instead of individual runner names.
      const ekidenTeamKey = isEkidenTeamRow
        ? `${category.toLowerCase()}::${teamName.toLowerCase()}`
        : '';
      if (ekidenTeamKey && seenEkidenTeams.has(ekidenTeamKey)) {
        const rep = seenEkidenTeams.get(ekidenTeamKey)!;
        if (!rep.data.bib_number && bibNumber) {
          rep.data.bib_number = bibNumber;
        }
        if (status === 'eligible' && rep.data.eligibility_status !== 'eligible') {
          rep.data.eligibility_status = 'eligible';
        }
        ekidenTeamsMergedCount++;
        return;
      }

      if (!bibNumber) {
        errors.push('Bib number is missing or empty');
      }

      if (!fullName) {
        errors.push('Full name is missing or empty');
      }

      let isInternalDuplicate = false;
      const lowerBib = bibNumber.toLowerCase();
      if (lowerBib) {
        if (seenBibsInFile.has(lowerBib)) {
          isInternalDuplicate = true;
          internalDuplicatesCount++;
          errors.push(
            `Duplicate bib "${bibNumber}" in file (first seen on row ${seenBibsInFile.get(lowerBib)})`
          );
        } else {
          seenBibsInFile.set(lowerBib, rowNum);
        }
      }

      const isExistingDuplicate = lowerBib ? existingBibs.has(lowerBib) : false;
      if (isExistingDuplicate) {
        existingDuplicatesCount++;
      }

      const rowValidation: ParsedRowValidation = {
        rowNumber: rowNum,
        data: {
          bib_number: bibNumber,
          full_name: fullName,
          category,
          eligibility_status: status,
        },
        isValid: errors.length === 0,
        errors,
        isInternalDuplicate,
        isExistingDuplicate,
      };

      if (rowValidation.isValid) {
        if (ekidenTeamKey) {
          seenEkidenTeams.set(ekidenTeamKey, rowValidation);
        }
        validRows.push(rowValidation);
      } else {
        invalidRows.push(rowValidation);
      }
    });

    return {
      fileName,
      headers: effectiveHeaders,
      mapping: activeMapping,
      totalRows: rawRows.length,
      validRows,
      invalidRows,
      internalDuplicatesCount,
      existingDuplicatesCount,
      ekidenTeamsMergedCount,
      canImport: validRows.length > 0,
    };
  },

  findFieldValue(row: Record<string, unknown>, candidateKeys: string[]): unknown {
    const keys = Object.keys(row);
    for (const ck of candidateKeys) {
      const match = keys.find((k) => normalizeKey(k) === normalizeKey(ck));
      if (match && row[match] !== undefined && row[match] !== null) {
        return row[match];
      }
    }
    return '';
  },

  exportParticipantsCsv(participants: Participant[], filename: string = 'participants.csv') {
    const csv = Papa.unparse(
      participants.map((p) => ({
        'Bib Number': p.bib_number,
        'Full Name': p.full_name,
        Category: p.category,
        'Eligibility Status': p.eligibility_status,
        'Updated At': p.updated_at,
      }))
    );
    this.downloadFile(csv, filename, 'text/csv;charset=utf-8;');
  },

  exportParticipantsExcel(participants: Participant[], filename: string = 'participants.xlsx') {
    const data = participants.map((p) => ({
      'Bib Number': p.bib_number,
      'Full Name': p.full_name,
      Category: p.category,
      'Eligibility Status': p.eligibility_status,
      'Updated At': p.updated_at,
    }));
    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Participants');
    XLSX.writeFile(workbook, filename);
  },

  exportDrawHistoryExcel(draws: DrawRecord[], filename: string = 'draw_results.xlsx') {
    const data = draws.map((d) => ({
      'Draw ID': d.id,
      'Prize Name': d.prize_name,
      'Prize Tier': d.prize_tier,
      'Winning Bib Number': d.bib_number_snapshot,
      'Winner Name': d.participant_name_snapshot,
      Category: d.category_snapshot,
      'Candidate Pool Size': d.candidate_pool_size,
      'Draw Status': d.draw_status,
      'Invalidation Reason': d.invalidation_reason || '',
      'Drawn At': d.drawn_at,
      'Confirmed At': d.confirmed_at || '',
    }));
    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Draw History');
    XLSX.writeFile(workbook, filename);
  },

  downloadFile(content: string, filename: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
};
