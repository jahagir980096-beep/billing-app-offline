import { describe, expect, it, beforeEach } from 'vitest';
import {
  extractMdbBufferOnServer,
  validateAccessBinaryHeader,
  detectServerMdbCapabilities,
  MAX_MDB_UPLOAD_BYTES,
} from '../../../server/mdbExtractor';
import {
  MigrationAbortedError,
  buildFullMdbMigrationPreview,
  classifyMdbTable,
  detectAccessBinaryFormat,
  parseMdbFileInBrowser,
  sortTableNamesByBusinessPriority,
  uploadAndParseMdb,
} from '../mdbImportService';
import { erpStore } from '../erpStore';

// ============================================================================
// REAL JET 4.0 BINARY .MDB GENERATOR (Zero-Dependency Authentic Access Builder)
// Produces genuine Jet 4.0 pages parsed end-to-end by `mdb-reader` & our server
// ============================================================================

type JetColSpec =
  | { name: string; kind: 'long'; autoIncrement?: boolean }
  | { name: string; kind: 'int' }
  | { name: string; kind: 'double' }
  | { name: string; kind: 'text' };

interface JetTableSpec {
  name: string;
  columns: JetColSpec[];
  rows: Record<string, any>[];
}

function rc4(key: number[], data: Buffer): Buffer {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 0xff;
    const tmp = s[i];
    s[i] = s[j];
    s[j] = tmp;
  }
  const out = Buffer.alloc(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 0xff;
    j = (j + s[i]) & 0xff;
    const tmp = s[i];
    s[i] = s[j];
    s[j] = tmp;
    out[k] = data[k] ^ s[(s[i] + s[j]) & 0xff];
  }
  return out;
}

function encodeJet4Row(columns: JetColSpec[], row: Record<string, any>): Buffer {
  const fixedCols = columns
    .map((c, idx) => ({ c, idx }))
    .filter((x) => x.c.kind !== 'text');
  const varCols = columns
    .map((c, idx) => ({ c, idx }))
    .filter((x) => x.c.kind === 'text');

  // Fixed payload
  const fixedParts: Buffer[] = [];
  for (const { c } of fixedCols) {
    const val = row[c.name];
    if (c.kind === 'long') {
      const b = Buffer.alloc(4);
      b.writeInt32LE(Number(val || 0) | 0, 0);
      fixedParts.push(b);
    } else if (c.kind === 'int') {
      const b = Buffer.alloc(2);
      b.writeInt16LE(Number(val || 0) | 0, 0);
      fixedParts.push(b);
    } else if (c.kind === 'double') {
      const b = Buffer.alloc(8);
      b.writeDoubleLE(Number(val || 0), 0);
      fixedParts.push(b);
    }
  }
  const fixedBuf = Buffer.concat(fixedParts);

  // Variable payload (UCS-2 LE text)
  const varPayloads: Buffer[] = [];
  for (const { c } of varCols) {
    const raw = row[c.name];
    const str = raw === null || raw === undefined ? '' : String(raw);
    varPayloads.push(Buffer.from(str, 'utf16le'));
  }

  const colCountBuf = Buffer.alloc(2);
  colCountBuf.writeUInt16LE(columns.length, 0);

  const varDataBuf = Buffer.concat(varPayloads);
  let cursor = 2 + fixedBuf.length;
  const varOffsets: number[] = [];
  for (const p of varPayloads) {
    varOffsets.push(cursor);
    cursor += p.length;
  }
  varOffsets.push(cursor);

  const varMetaParts: Buffer[] = [];
  if (varCols.length > 0) {
    // Offsets stored in reverse order right before varColCount (Jet 4)
    for (let i = varOffsets.length - 1; i >= 0; i--) {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(varOffsets[i], 0);
      varMetaParts.push(b);
    }
    const vcCountBuf = Buffer.alloc(2);
    vcCountBuf.writeUInt16LE(varCols.length, 0);
    varMetaParts.push(vcCountBuf);
  }

  // Null bitmap (1 = non-null)
  const bitmaskSize = Math.ceil(columns.length / 8);
  const nullMask = Buffer.alloc(bitmaskSize, 0);
  for (let i = 0; i < columns.length; i++) {
    const val = row[columns[i].name];
    if (val !== null && val !== undefined) {
      nullMask[Math.floor(i / 8)] |= 1 << (i % 8);
    }
  }

  return Buffer.concat([colCountBuf, fixedBuf, varDataBuf, ...varMetaParts, nullMask]);
}

function packDataPages(tdefPageNum: number, rows: Buffer[]): Buffer[] {
  const PAGE_SIZE = 4096;
  const pages: Buffer[] = [];
  let idx = 0;

  while (idx < rows.length || pages.length === 0) {
    const page = Buffer.alloc(PAGE_SIZE, 0);
    page[0] = 0x01; // DataPage
    page[1] = 0x01;
    page.writeUInt32LE(tdefPageNum, 4);

    const offsets: number[] = [];
    let writeEnd = PAGE_SIZE;

    while (idx < rows.length) {
      const rowBuf = rows[idx];
      const nextHeaderEnd = 14 + (offsets.length + 1) * 2;
      if (writeEnd - rowBuf.length < nextHeaderEnd + 4) {
        break;
      }
      writeEnd -= rowBuf.length;
      rowBuf.copy(page, writeEnd);
      offsets.push(writeEnd);
      idx++;
      if (offsets.length >= 250) break;
    }

    page.writeUInt16LE(offsets.length, 12);
    for (let r = 0; r < offsets.length; r++) {
      page.writeUInt16LE(offsets[r], 14 + r * 2);
    }
    pages.push(page);
    if (idx >= rows.length) break;
  }

  return pages;
}

function buildUsageMapRecord(dataPageNums: number[]): Buffer {
  if (dataPageNums.length === 0) {
    const b = Buffer.alloc(6, 0);
    b[0] = 0x00;
    b.writeUInt32LE(0, 1);
    return b;
  }
  const minPage = Math.min(...dataPageNums);
  const maxPage = Math.max(...dataPageNums);
  const bitCount = maxPage - minPage + 1;
  const byteCount = Math.ceil(bitCount / 8);
  const b = Buffer.alloc(5 + byteCount, 0);
  b[0] = 0x00;
  b.writeUInt32LE(minPage, 1);
  for (const p of dataPageNums) {
    const delta = p - minPage;
    b[5 + Math.floor(delta / 8)] |= 1 << (delta % 8);
  }
  return b;
}

function buildTableDefinitionPage(
  columns: JetColSpec[],
  rowCount: number,
  usageMapPageRow: number
): Buffer {
  const PAGE_SIZE = 4096;
  const page = Buffer.alloc(PAGE_SIZE, 0);
  page[0] = 0x02; // TableDefinition
  page[1] = 0x01;
  page.writeUInt32LE(0, 4); // nextDefinitionPage = 0
  page.writeUInt32LE(rowCount, 16);

  const varColsCount = columns.filter((c) => c.kind === 'text').length;
  page.writeUInt16LE(varColsCount, 43);
  page.writeUInt16LE(columns.length, 45);
  page.writeInt32LE(0, 47); // logicalIndexCount
  page.writeInt32LE(0, 51); // realIndexCount
  page.writeUInt32LE(usageMapPageRow, 55);

  let colPos = 63; // realIndexStartOffset with 0 real indices
  let fixedCursor = 0;
  let varCursor = 0;

  for (let i = 0; i < columns.length; i++) {
    const c = columns[i];
    const typeByte = c.kind === 'long' ? 0x04 : c.kind === 'int' ? 0x03 : c.kind === 'double' ? 0x07 : 0x0a;
    const isFixed = c.kind !== 'text';
    const size = c.kind === 'long' ? 4 : c.kind === 'int' ? 2 : c.kind === 'double' ? 8 : 255;
    let flags = 0x02; // nullable
    if (isFixed) flags |= 0x01;
    if (c.kind === 'long' && c.autoIncrement) flags |= 0x04;

    page.writeUInt8(typeByte, colPos + 0);
    page.writeUInt8(i, colPos + 5); // index
    page.writeUInt8(isFixed ? 0 : varCursor++, colPos + 7); // variableIndex
    page.writeUInt8(flags, colPos + 15);
    page.writeUInt16LE(isFixed ? fixedCursor : 0, colPos + 21); // fixedIndex
    page.writeUInt16LE(size, colPos + 23);
    if (isFixed) fixedCursor += size;
    colPos += 25;
  }

  let namePos = colPos;
  for (const c of columns) {
    const nameBuf = Buffer.from(c.name, 'utf16le');
    page.writeUInt16LE(nameBuf.length, namePos);
    namePos += 2;
    nameBuf.copy(page, namePos);
    namePos += nameBuf.length;
  }

  return page;
}

function buildRealJet4Mdb(tables: JetTableSpec[]): Buffer {
  const PAGE_SIZE = 4096;
  const pages: Buffer[] = [];

  // Page 0: DatabaseDefinitionPage
  const page0 = Buffer.alloc(PAGE_SIZE, 0);
  page0[0] = 0x00;
  page0[1] = 0x01;
  Buffer.from('Standard Jet DB', 'ascii').copy(page0, 4);
  page0[0x14] = 0x01; // JET 4
  // Encrypt 128 zero bytes at 0x18 so Database.js decrypts them cleanly to zeros (no password, no encoding key)
  const encHeader = rc4([0xc7, 0xda, 0x39, 0x6b], Buffer.alloc(128, 0));
  encHeader.copy(page0, 0x18);
  pages.push(page0);

  // Page 1: reserved blank page
  pages.push(Buffer.alloc(PAGE_SIZE, 0));

  // Page 2: placeholder for MSysObjects TDEF
  pages.push(Buffer.alloc(PAGE_SIZE, 0));

  // Page 3: Usage Map DataPage (stores usage map records for MSysObjects + all user tables)
  const usageMapPageNum = 3;
  pages.push(Buffer.alloc(PAGE_SIZE, 0));
  const usageMapRecords: Buffer[] = [];

  const addUsageMap = (dataPageNums: number[]): number => {
    const rowIdx = usageMapRecords.length;
    usageMapRecords.push(buildUsageMapRecord(dataPageNums));
    return (usageMapPageNum << 8) | rowIdx;
  };

  const sysObjRows: Record<string, any>[] = [];

  // Build each user table (TDEF page + its DataPages)
  for (const tbl of tables) {
    const tdefPageNum = pages.length;
    pages.push(Buffer.alloc(PAGE_SIZE, 0)); // placeholder for TDEF

    const encodedRows = tbl.rows.map((r) => encodeJet4Row(tbl.columns, r));
    const dataPages = packDataPages(tdefPageNum, encodedRows);
    const dataPageNums: number[] = [];
    for (const dp of dataPages) {
      dataPageNums.push(pages.length);
      pages.push(dp);
    }

    const usageMapPtr = addUsageMap(dataPageNums);
    pages[tdefPageNum] = buildTableDefinitionPage(tbl.columns, tbl.rows.length, usageMapPtr);

    sysObjRows.push({
      Id: tdefPageNum,
      Name: tbl.name,
      Type: 1, // SysObjectTypes.Table
      Flags: 0, // Normal user table
    });
  }

  // Build MSysObjects (Page 2 TDEF + its DataPages)
  const msysCols: JetColSpec[] = [
    { name: 'Id', kind: 'long' },
    { name: 'Name', kind: 'text' },
    { name: 'Type', kind: 'int' },
    { name: 'Flags', kind: 'long' },
  ];
  const msysEncoded = sysObjRows.map((r) => encodeJet4Row(msysCols, r));
  const msysDataPages = packDataPages(2, msysEncoded);
  const msysDataPageNums: number[] = [];
  for (const dp of msysDataPages) {
    msysDataPageNums.push(pages.length);
    pages.push(dp);
  }
  const msysUsagePtr = addUsageMap(msysDataPageNums);
  pages[2] = buildTableDefinitionPage(msysCols, sysObjRows.length, msysUsagePtr);

  // Pack all usage map records into Page 3
  const usagePages = packDataPages(usageMapPageNum, usageMapRecords);
  pages[usageMapPageNum] = usagePages[0];

  return Buffer.concat(pages);
}

function makeTestFile(buf: Buffer, name: string): File {
  const ab = new ArrayBuffer(buf.byteLength);
  new Uint8Array(ab).set(buf);
  return new File([ab], name, { type: 'application/octet-stream' });
}

// ============================================================================
// TEST SUITE
// ============================================================================

describe('MY ERP SHOP — Complete .MDB Migration, Validation, Duplicate & Rollback Suite', () => {
  beforeEach(() => {
    erpStore.isOnline = false; // Keep tests purely offline & deterministic (never touch live Firestore)
  });

  it('1. Detects server MDB extraction capabilities honestly without crashing', () => {
    const caps = detectServerMdbCapabilities();
    expect(caps.nodeMdbReaderAvailable).toBe(true);
    expect(caps.maxUploadBytes).toBe(MAX_MDB_UPLOAD_BYTES);
    expect(typeof caps.platform).toBe('string');
    expect(typeof caps.recommendedEngine).toBe('string');
  });

  it('2. Rejects invalid, empty, JSON-as-MDB, ZIP/XLSX-as-MDB, SQLite, and oversized files cleanly', async () => {
    const emptyCheck = validateAccessBinaryHeader(Buffer.alloc(0), 'empty.mdb');
    expect(emptyCheck.valid).toBe(false);
    expect(emptyCheck.errorEn).toMatch(/empty/i);

    const tinyFile = Buffer.from('tiny', 'utf8');
    const tinyCheck = validateAccessBinaryHeader(tinyFile, 'tiny.mdb');
    expect(tinyCheck.valid).toBe(false);
    expect(tinyCheck.errorEn).toMatch(/small|corrupted/i);

    const jsonAsMdb = Buffer.from(
      JSON.stringify({ hello: 'world', note: 'This is a plain JSON file mistakenly renamed to .mdb for testing.' }),
      'utf8'
    );
    const jsonCheck = validateAccessBinaryHeader(jsonAsMdb, 'fake.mdb');
    expect(jsonCheck.valid).toBe(false);
    expect(jsonCheck.errorEn).toMatch(/text|json|header/i);

    const zipAsMdb = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(120, 0)]);
    const zipCheck = validateAccessBinaryHeader(zipAsMdb, 'excel_renamed.mdb');
    expect(zipCheck.valid).toBe(false);
    expect(zipCheck.errorEn).toMatch(/xlsx|zip/i);

    const sqliteAsMdb = Buffer.concat([Buffer.from('SQLite format 3\0', 'ascii'), Buffer.alloc(120, 0)]);
    const sqliteCheck = validateAccessBinaryHeader(sqliteAsMdb, 'sqlite.mdb');
    expect(sqliteCheck.valid).toBe(false);
    expect(sqliteCheck.errorEn).toMatch(/sqlite/i);

    // Browser header check matches server behavior
    expect(detectAccessBinaryFormat(new Uint8Array(zipAsMdb)).valid).toBe(false);
    expect(detectAccessBinaryFormat(new Uint8Array(jsonAsMdb)).valid).toBe(false);

    // Server extractor throws clear error on invalid buffer
    await expect(extractMdbBufferOnServer(jsonAsMdb, { fileName: 'fake.mdb' })).rejects.toThrow(
      /JSON|text|header|Access/i
    );
  });

  it('3. Rejects corrupted .mdb file (valid Jet header with broken pages) with explicit error', async () => {
    const corrupt = Buffer.alloc(4096, 0);
    corrupt[0] = 0x00;
    Buffer.from('Standard Jet DB', 'ascii').copy(corrupt, 4);
    corrupt[0x14] = 0x01; // Jet 4
    // Missing page 2 (MSysObjects) -> truncated/corrupt
    await expect(extractMdbBufferOnServer(corrupt, { fileName: 'corrupted.mdb' })).rejects.toThrow(
      /corrupt|open|page|Access/i
    );
  });

  it('4. Extracts small multi-table real Jet 4.0 .mdb AND fixes the ProPrevPrice auto-selection bug from screenshot', async () => {
    const mdbBuf = buildRealJet4Mdb([
      {
        // Reproduces exact user screenshot trap: 62 rows in ProPrevPrice with NO ProductName column
        name: 'ProPrevPrice',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'OldRate', kind: 'double' },
          { name: 'NewRate', kind: 'double' },
        ],
        rows: Array.from({ length: 62 }, (_, i) => ({ Id: i + 1, OldRate: 10 + i, NewRate: 12 + i })),
      },
      {
        name: 'ProductMaster',
        columns: [
          { name: 'PrdId', kind: 'long', autoIncrement: true },
          { name: 'PrdCode', kind: 'text' },
          { name: 'PrdName', kind: 'text' },
          { name: 'PurRate', kind: 'double' },
          { name: 'SalRate', kind: 'double' },
          { name: 'ClQty', kind: 'long' },
        ],
        rows: [
          { PrdId: 1, PrdCode: 'P-1001', PrdName: 'Fast USB-C Cable 2M', PurRate: 8.5, SalRate: 25, ClQty: 40 },
          { PrdId: 2, PrdCode: 'P-1002', PrdName: 'MagSafe Silicone Case', PurRate: 14, SalRate: 45, ClQty: 15 },
        ],
      },
      {
        name: 'CustomerMaster',
        columns: [
          { name: 'CustId', kind: 'long', autoIncrement: true },
          { name: 'CustName', kind: 'text' },
          { name: 'MobileNo', kind: 'text' },
          { name: 'OpBal', kind: 'double' },
        ],
        rows: [{ CustId: 1, CustName: 'Al Rayyan Traders', MobileNo: '55112233', OpBal: 350 }],
      },
    ]);

    const extracted = await extractMdbBufferOnServer(mdbBuf, { fileName: 'M_U2025BAK.mdb' });
    expect(extracted.ok).toBe(true);
    expect(extracted.tableNames).toContain('ProductMaster');
    expect(extracted.tableNames).toContain('CustomerMaster');
    expect(extracted.tableNames).toContain('ProPrevPrice');
    expect(extracted.tables['ProductMaster'].rows).toHaveLength(2);
    expect(extracted.tables['ProductMaster'].primaryKeys).toContain('PrdId');
    expect(extracted.tables['ProductMaster'].columnDefs.length).toBe(6);
    expect(extracted.tables['ProPrevPrice'].rows).toHaveLength(62);

    // Verify smart classifier demotes ProPrevPrice as auxiliary/unmapped!
    const prevPriceCls = classifyMdbTable(extracted.tables['ProPrevPrice']);
    expect(prevPriceCls.isAuxiliary).toBe(true);
    expect(prevPriceCls.module).toBe('unmapped');

    const prodCls = classifyMdbTable(extracted.tables['ProductMaster']);
    expect(prodCls.module).toBe('products');
    expect(prodCls.mappedColumns.nameEn).toBe('PrdName');
    expect(prodCls.mappedColumns.purchasePrice).toBe('PurRate');
    expect(prodCls.mappedColumns.sellingPrice).toBe('SalRate');
    expect(prodCls.mappedColumns.stock).toBe('ClQty');

    // Verify sorting puts ProductMaster BEFORE ProPrevPrice despite ProPrevPrice having 62 rows!
    const sorted = sortTableNamesByBusinessPriority(extracted.tableNames, extracted.tables);
    expect(sorted[0]).toBe('ProductMaster');
    expect(sorted[sorted.length - 1]).toBe('ProPrevPrice');

    // Also verify browser parser handles the exact same binary .mdb file
    const browserFile = makeTestFile(mdbBuf, 'M_U2025BAK.mdb');
    const browserParsed = await parseMdbFileInBrowser(browserFile);
    expect(browserParsed.tableNames[0]).toBe('ProductMaster');
    expect(browserParsed.tables['ProductMaster'].rows[0]['PrdName']).toBe('Fast USB-C Cable 2M');
  });

  it('5. Extracts LARGE real Jet 4.0 .mdb (>5,500 rows) with ZERO 5,000-row silent truncation', async () => {
    const LARGE_ROW_COUNT = 5600;
    const largeBuf = buildRealJet4Mdb([
      {
        name: 'ItemMaster',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'ItemName', kind: 'text' },
          { name: 'Price', kind: 'double' },
          { name: 'Qty', kind: 'long' },
        ],
        rows: Array.from({ length: LARGE_ROW_COUNT }, (_, i) => ({
          Id: i + 1,
          ItemName: `Bulk Item #${i + 1}`,
          Price: 10 + (i % 50),
          Qty: 2,
        })),
      },
    ]);

    const res = await extractMdbBufferOnServer(largeBuf, { fileName: 'large_5600.mdb' });
    expect(res.ok).toBe(true);
    expect(res.tables['ItemMaster'].rows.length).toBe(LARGE_ROW_COUNT);
    expect(res.tables['ItemMaster'].truncated).toBe(false);
    expect(res.totalRowsAllTables).toBe(LARGE_ROW_COUNT);
    expect(res.tables['ItemMaster'].rows[5599]['ItemName']).toBe('Bulk Item #5600');
  });

  it('6. Handles interrupted/cancelled upload cleanly via AbortController with zero side effects', async () => {
    const validBuf = buildRealJet4Mdb([
      {
        name: 'Products',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'ProductName', kind: 'text' },
        ],
        rows: [{ Id: 1, ProductName: 'Test Item' }],
      },
    ]);
    const file = makeTestFile(validBuf, 'cancel_test.mdb');
    const abortCtrl = new AbortController();
    abortCtrl.abort();

    await expect(
      uploadAndParseMdb(file, {
        signal: abortCtrl.signal,
        preferClientOnly: true,
      })
    ).rejects.toBeInstanceOf(MigrationAbortedError);
  });

  it('7. End-to-end Full Multi-Module Restore + Financial Reconciliation + Duplicate Prevention + Rollback (Zero Data Loss)', async () => {
    if (erpStore.branches.length === 0) {
      erpStore.branches = [
        {
          id: 'br-mdb-test',
          branchCode: '006',
          name: 'BLUE MAX',
          address: 'Doha',
          phone: '+974 5000 0006',
          email: 'bluemax@myerpshop.qa',
          managerName: 'Admin',
          username: 'bluemax_mdb',
          passwordHash: 'sha256_test',
          permissions: ['dashboard', 'sales_billing', 'inventory'],
          isActive: true,
          status: 'active',
          createdAt: '2026-11-01T00:00:00Z',
        } as any,
      ];
    }
    const targetBranch = erpStore.getDefaultBranchId();
    const uniqueTag = `T${Date.now()}`;

    // Snapshot pre-existing business data counts & financials BEFORE migration
    const baselineAccessories = erpStore.accessories.filter((a) => !a.isDeleted).length;
    const baselineSales = erpStore.sales.filter((s) => !s.isDeleted).length;
    const baselinePurchases = erpStore.purchases.filter((p) => !p.isDeleted).length;
    const baselineSnapshot = erpStore.captureFinancialSnapshot(targetBranch);

    const fullMdbBuf = buildRealJet4Mdb([
      {
        name: 'ProPrevPrice',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'PrevRate', kind: 'double' },
        ],
        rows: [{ Id: 1, PrevRate: 99 }],
      },
      {
        name: 'ProductMaster',
        columns: [
          { name: 'PrdId', kind: 'long', autoIncrement: true },
          { name: 'PrdCode', kind: 'text' },
          { name: 'PrdName', kind: 'text' },
          { name: 'PurRate', kind: 'double' },
          { name: 'SalRate', kind: 'double' },
          { name: 'ClQty', kind: 'long' },
        ],
        rows: [
          { PrdId: 1, PrdCode: `CODE-${uniqueTag}-1`, PrdName: `Migrated Charger ${uniqueTag}`, PurRate: 20, SalRate: 50, ClQty: 12 },
          { PrdId: 2, PrdCode: `CODE-${uniqueTag}-2`, PrdName: `Migrated Earbuds ${uniqueTag}`, PurRate: 45, SalRate: 110, ClQty: 8 },
        ],
      },
      {
        name: 'MobileIMEI',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'Brand', kind: 'text' },
          { name: 'Model', kind: 'text' },
          { name: 'IMEI1', kind: 'text' },
          { name: 'PurRate', kind: 'double' },
          { name: 'SalRate', kind: 'double' },
        ],
        rows: [
          { Id: 1, Brand: 'Samsung', Model: `Galaxy A55 ${uniqueTag}`, IMEI1: `359000${uniqueTag.slice(-9)}`, PurRate: 900, SalRate: 1150 },
        ],
      },
      {
        name: 'WatchStock',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'Brand', kind: 'text' },
          { name: 'Model', kind: 'text' },
          { name: 'SerialNo', kind: 'text' },
          { name: 'CostPrice', kind: 'double' },
          { name: 'SellingPrice', kind: 'double' },
          { name: 'Qty', kind: 'long' },
        ],
        rows: [
          { Id: 1, Brand: 'Casio', Model: `G-Shock ${uniqueTag}`, SerialNo: `W-${uniqueTag}`, CostPrice: 120, SellingPrice: 220, Qty: 3 },
        ],
      },
      {
        name: 'CustomerMaster',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'CustName', kind: 'text' },
          { name: 'Phone', kind: 'text' },
          { name: 'OpBal', kind: 'double' },
        ],
        rows: [{ Id: 1, CustName: `Customer ${uniqueTag}`, Phone: '55001122', OpBal: 425.5 }],
      },
      {
        name: 'SupplierMaster',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'SuppName', kind: 'text' },
          { name: 'Phone', kind: 'text' },
          { name: 'OpBal', kind: 'double' },
        ],
        rows: [{ Id: 1, SuppName: `Supplier ${uniqueTag}`, Phone: '44009988', OpBal: 800 }],
      },
      {
        name: 'PurchaseMaster',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'InvNo', kind: 'text' },
          { name: 'InvDate', kind: 'text' },
          { name: 'SuppName', kind: 'text' },
          { name: 'NetAmt', kind: 'double' },
          { name: 'PaidAmount', kind: 'double' },
        ],
        rows: [
          { Id: 1, InvNo: `PUR-${uniqueTag}`, InvDate: '2025-11-10', SuppName: `Supplier ${uniqueTag}`, NetAmt: 1250.75, PaidAmount: 1250.75 },
        ],
      },
      {
        name: 'PurchaseReturn',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'RetNo', kind: 'text' },
          { name: 'RetDate', kind: 'text' },
          { name: 'SuppName', kind: 'text' },
          { name: 'ReturnAmount', kind: 'double' },
        ],
        rows: [
          { Id: 1, RetNo: `PR-${uniqueTag}`, RetDate: '2025-11-11', SuppName: `Supplier ${uniqueTag}`, ReturnAmount: 150 },
        ],
      },
      {
        name: 'SalesMaster',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'InvNo', kind: 'text' },
          { name: 'SaleDate', kind: 'text' },
          { name: 'CustName', kind: 'text' },
          { name: 'GrandTotal', kind: 'double' },
          { name: 'PaidAmount', kind: 'double' },
        ],
        rows: [
          { Id: 1, InvNo: `SAL-${uniqueTag}`, SaleDate: '2025-11-12', CustName: `Customer ${uniqueTag}`, GrandTotal: 640.25, PaidAmount: 640.25 },
        ],
      },
      {
        name: 'SalesReturn',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'RetNo', kind: 'text' },
          { name: 'RetDate', kind: 'text' },
          { name: 'CustName', kind: 'text' },
          { name: 'TotalRefund', kind: 'double' },
        ],
        rows: [
          { Id: 1, RetNo: `SR-${uniqueTag}`, RetDate: '2025-11-13', CustName: `Customer ${uniqueTag}`, TotalRefund: 50 },
        ],
      },
      {
        name: 'Expenses',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'VchNo', kind: 'text' },
          { name: 'ExpDate', kind: 'text' },
          { name: 'ExpHead', kind: 'text' },
          { name: 'Amount', kind: 'double' },
        ],
        rows: [
          { Id: 1, VchNo: `EXP-${uniqueTag}`, ExpDate: '2025-11-14', ExpHead: 'rent', Amount: 300 },
        ],
      },
      {
        name: 'ReceiptVoucher',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'RvNo', kind: 'text' },
          { name: 'VchDate', kind: 'text' },
          { name: 'CustName', kind: 'text' },
          { name: 'Amount', kind: 'double' },
        ],
        rows: [
          { Id: 1, RvNo: `RV-${uniqueTag}`, VchDate: '2025-11-15', CustName: `Customer ${uniqueTag}`, Amount: 200 },
        ],
      },
      {
        name: 'PaymentVoucher',
        columns: [
          { name: 'Id', kind: 'long', autoIncrement: true },
          { name: 'PvNo', kind: 'text' },
          { name: 'VchDate', kind: 'text' },
          { name: 'SuppName', kind: 'text' },
          { name: 'Amount', kind: 'double' },
        ],
        rows: [
          { Id: 1, PvNo: `PV-${uniqueTag}`, VchDate: '2025-11-16', SuppName: `Supplier ${uniqueTag}`, Amount: 180 },
        ],
      },
    ]);

    const parsed = await extractMdbBufferOnServer(fullMdbBuf, { fileName: `full_${uniqueTag}.mdb` });
    const preview = buildFullMdbMigrationPreview(parsed, erpStore.buildExistingDuplicateIndex(targetBranch));

    // ProPrevPrice must be unmapped & disabled; all 12 business tables enabled
    expect(preview.unmappedTables).toContain('ProPrevPrice');
    const selectedTasks = preview.tablePreviews
      .filter((t) => t.enabled && t.selectedModule !== 'unmapped')
      .map((t) => ({ tableName: t.tableName, module: t.selectedModule, mappedColumns: t.mappedColumns }));
    expect(selectedTasks.length).toBe(12);

    // 7A. First test FAILED IMPORT with AUTOMATIC ATOMIC ROLLBACK
    await expect(
      erpStore.executeFullMdbMigration(
        {
          sourceFileName: parsed.fileName,
          branchId: targetBranch,
          duplicateStrategy: 'skip',
          preview,
          tables: parsed.tables,
          selectedTableModules: selectedTasks,
          createPreImportBackup: false,
          simulateFailureAfterRows: 4,
        },
        'Super Admin',
        'super_admin'
      )
    ).rejects.toThrow(/rolled back|ZERO data loss/i);

    // Verify 100% atomic rollback: store counts & financials are UNCHANGED!
    expect(erpStore.accessories.filter((a) => !a.isDeleted).length).toBe(baselineAccessories);
    expect(erpStore.sales.filter((s) => !s.isDeleted).length).toBe(baselineSales);
    expect(erpStore.purchases.filter((p) => !p.isDeleted).length).toBe(baselinePurchases);
    expect(erpStore.captureFinancialSnapshot(targetBranch)).toEqual(baselineSnapshot);

    // 7B. Execute REAL Full Multi-Module Restore
    const { log, report } = await erpStore.executeFullMdbMigration(
      {
        sourceFileName: parsed.fileName,
        branchId: targetBranch,
        duplicateStrategy: 'skip',
        preview,
        tables: parsed.tables,
        selectedTableModules: selectedTasks,
        createPreImportBackup: false,
      },
      'Super Admin',
      'super_admin'
    );

    expect(log.importedCount).toBe(13); // 2 products + 1 mobile + 1 watch + 1 cust + 1 supp + 1 pur + 1 pr + 1 sale + 1 sr + 1 exp + 1 rv + 1 pv
    expect(log.failedCount || 0).toBe(0);
    expect(report.hasDiscrepancy).toBe(false);
    expect(report.metrics.every((m) => m.matched)).toBe(true);

    // Existing records preserved (baseline + newly added)
    expect(erpStore.accessories.filter((a) => !a.isDeleted).length).toBe(baselineAccessories + 2);
    expect(erpStore.sales.filter((s) => !s.isDeleted).length).toBe(baselineSales + 1);
    expect(erpStore.purchases.filter((p) => !p.isDeleted).length).toBe(baselinePurchases + 1);

    const afterFirstSnapshot = erpStore.captureFinancialSnapshot(targetBranch);
    expect(afterFirstSnapshot.purchasesTotal).toBeCloseTo(baselineSnapshot.purchasesTotal + 1250.75, 2);
    expect(afterFirstSnapshot.salesTotal).toBeCloseTo(baselineSnapshot.salesTotal + 640.25, 2);
    expect(afterFirstSnapshot.stockQtyTotal).toBeCloseTo(baselineSnapshot.stockQtyTotal + 24, 2); // 12 + 8 + 1 mobile + 3 watch

    // 7C. Re-import SAME .mdb file -> 100% duplicates detected & skipped, ZERO double-counting!
    const dupPreview = buildFullMdbMigrationPreview(parsed, erpStore.buildExistingDuplicateIndex(targetBranch));
    expect(dupPreview.totalEstimatedDuplicates).toBeGreaterThanOrEqual(10);

    const { log: dupLog } = await erpStore.executeFullMdbMigration(
      {
        sourceFileName: parsed.fileName,
        branchId: targetBranch,
        duplicateStrategy: 'skip',
        preview: dupPreview,
        tables: parsed.tables,
        selectedTableModules: selectedTasks,
        createPreImportBackup: false,
      },
      'Super Admin',
      'super_admin'
    );
    expect(dupLog.importedCount).toBe(0);
    expect(dupLog.skippedCount).toBe(13);
    expect(erpStore.captureFinancialSnapshot(targetBranch)).toEqual(afterFirstSnapshot);

    // 7D. Manual Rollback of the batch -> restores exact baseline financial snapshot!
    await erpStore.rollbackImportBatch(log.id, 'Super Admin', 'super_admin');
    expect(log.rolledBack).toBe(true);
    expect(erpStore.accessories.filter((a) => !a.isDeleted).length).toBe(baselineAccessories);
    expect(erpStore.sales.filter((s) => !s.isDeleted).length).toBe(baselineSales);
    expect(erpStore.purchases.filter((p) => !p.isDeleted).length).toBe(baselinePurchases);
    expect(erpStore.captureFinancialSnapshot(targetBranch)).toEqual(baselineSnapshot);
  });

  it('8. Browser/Electron sandbox compatibility: streamShim supports ES5 Transform.call(this) and parseMdbFileInBrowser succeeds even when globalThis.process is undefined', async () => {
    // 8A. Verify streamShim supports ES5 `Transform.call(this)` used by cipher-base & hash-base
    const streamShim = await import('../../utils/streamShim');
    function MockCipherBase(this: any) {
      streamShim.Transform.call(this);
      this.ok = true;
    }
    MockCipherBase.prototype = Object.create(streamShim.Transform.prototype);
    const cipherInst = new (MockCipherBase as any)();
    expect(cipherInst.ok).toBe(true);
    expect(typeof cipherInst.pipe).toBe('function');

    // 8B. Build a real Jet 4.0 .mdb test copy and parse it with globalThis.process removed
    const mdbBuf = buildRealJet4Mdb([
      {
        name: 'ItemMaster',
        columns: [
          { name: 'ItemCode', kind: 'text' },
          { name: 'ItemName', kind: 'text' },
          { name: 'Barcode', kind: 'text' },
          { name: 'Qty', kind: 'long' },
          { name: 'SellingPrice', kind: 'double' },
        ],
        rows: [
          { ItemCode: 'SB-01', ItemName: 'Sandbox Verified Cable', Barcode: '777000111222', Qty: 15, SellingPrice: 35.5 },
          { ItemCode: 'SB-02', ItemName: 'Sandbox Verified Charger', Barcode: '777000111223', Qty: 8, SellingPrice: 95.0 },
        ],
      },
    ]);
    const file = makeTestFile(mdbBuf, 'sandbox-browser-test.mdb');

    const g = globalThis as Record<string, any>;
    const savedProcess = g.process;
    try {
      delete g.process;
      expect(typeof g.process).toBe('undefined');

      const parsed = await parseMdbFileInBrowser(file);
      expect(parsed.engine).toBe('browser-mdb-reader');
      expect(parsed.tableNames).toContain('ItemMaster');
      expect(parsed.tables.ItemMaster.rows.length).toBe(2);
      expect(parsed.tables.ItemMaster.rows[0].ItemName).toBe('Sandbox Verified Cable');
      expect(parsed.tables.ItemMaster.rows[1].SellingPrice).toBe(95);
      // Browser-safe process shim should be cleanly installed without throwing
      expect(g.process?.browser).toBe(true);
      expect(typeof g.process?.nextTick).toBe('function');
    } finally {
      g.process = savedProcess;
    }
  });

  it('9. Real Jet 4.0 multi-table MDB: resolves Categories, Suppliers & Child Barcodes, keeps Name/Description separate, preserves real Barcode, and enforces Branch Isolation', async () => {
    const mdbBuf = buildRealJet4Mdb([
      {
        name: 'Categories',
        columns: [
          { name: 'CategoryID', kind: 'long' },
          { name: 'CategoryName', kind: 'text' },
        ],
        rows: [
          { CategoryID: 1, CategoryName: 'Fast Chargers' },
          { CategoryID: 2, CategoryName: 'Tempered Glass' },
        ],
      },
      {
        name: 'Suppliers',
        columns: [
          { name: 'SupplierID', kind: 'long' },
          { name: 'SupplierName', kind: 'text' },
          { name: 'Phone', kind: 'text' },
        ],
        rows: [
          { SupplierID: 10, SupplierName: 'Al Rashid Trading', Phone: '+97455112233' },
          { SupplierID: 20, SupplierName: 'RP Electronics', Phone: '+97455998877' },
        ],
      },
      {
        name: 'ProductBarcodes',
        columns: [
          { name: 'ProductID', kind: 'long' },
          { name: 'Barcode', kind: 'text' },
        ],
        rows: [
          { ProductID: 101, Barcode: '8801234567891' },
          { ProductID: 102, Barcode: '8801234567892' },
        ],
      },
      {
        name: 'Products',
        columns: [
          { name: 'ProductID', kind: 'long' },
          { name: 'ProductName', kind: 'text' },
          { name: 'Description', kind: 'text' },
          { name: 'CategoryID', kind: 'long' },
          { name: 'SupplierID', kind: 'long' },
          { name: 'PurchasePrice', kind: 'double' },
          { name: 'SalePrice', kind: 'double' },
          { name: 'Qty', kind: 'long' },
        ],
        rows: [
          {
            ProductID: 101,
            ProductName: 'Anker 65W GaN Charger',
            Description: '3-Port USB-C PD Fast Wall Adapter Black',
            CategoryID: 1,
            SupplierID: 10,
            PurchasePrice: 85.5,
            SalePrice: 145,
            Qty: 12,
          },
          {
            ProductID: 102,
            ProductName: 'iPhone 16 Pro Privacy Glass',
            Description: '9H Anti-Spy Edge-to-Edge Screen Protector',
            CategoryID: 2,
            SupplierID: 20,
            PurchasePrice: 12,
            SalePrice: 35,
            Qty: 40,
          },
        ],
      },
    ]);

    const file = makeTestFile(mdbBuf, 'relational-shop.mdb');
    const parsed = await parseMdbFileInBrowser(file);

    // Pre-seed Branch A & Branch B and one existing supplier in Branch A
    erpStore.branches = [
      { id: 'br-a', name: 'Magic Phone', branchCode: '001', isActive: true } as any,
      { id: 'br-b', name: 'Blue Max', branchCode: '002', isActive: true } as any,
    ];
    erpStore.accessories = [];
    erpStore.parties = [
      {
        id: 'sup-existing-a',
        branchId: 'br-a',
        name: 'Al Rashid Trading',
        phone: '+97455112233',
        type: 'supplier',
        category: 'general',
        openingBalance: 0,
        currentBalance: 0,
        createdAt: '2026-12-01T00:00:00.000Z',
      } as any,
    ];

    const preview = buildFullMdbMigrationPreview(parsed, erpStore.buildExistingDuplicateIndex('br-a'));
    expect(preview.hasBlockingMappingErrors).toBe(false);
    expect(preview.relationships.length).toBeGreaterThanOrEqual(3); // Category, Supplier, Child Barcode

    const prodPreview = preview.tablePreviews.find((t) => t.tableName === 'Products')!;
    expect(prodPreview.selectedModule).toBe('products');
    expect(prodPreview.mappedProductSamples).toHaveLength(2);
    expect(prodPreview.mappedProductSamples![0]).toMatchObject({
      nameEn: 'Anker 65W GaN Charger',
      description: '3-Port USB-C PD Fast Wall Adapter Black',
      barcode: '8801234567891',
      purchasePrice: 85.5,
      sellingPrice: 145,
      stock: 12,
      supplierName: 'Al Rashid Trading',
      category: 'Fast Chargers',
    });

    // Import strictly into Branch A
    const { log, report } = await erpStore.executeFullMdbMigration(
      {
        sourceFileName: 'relational-shop.mdb',
        branchId: 'br-a',
        duplicateStrategy: 'skip',
        autoCreateMissingSuppliers: true,
        preview,
        tables: parsed.tables,
        selectedTableModules: [
          { tableName: 'Products', module: 'products', mappedColumns: prodPreview.mappedColumns },
        ],
      },
      'Super Admin',
      'super_admin'
    );

    expect(report.importedCount).toBe(2);
    expect(report.failedCount).toBe(0);

    // Verify exact Product Name, separate Description, REAL Barcode, Prices, Stock, Supplier & Category in Branch A
    const brAItems = erpStore.accessories.filter((a) => a.branchId === 'br-a');
    expect(brAItems).toHaveLength(2);
    const anker = brAItems.find((a) => a.barcode === '8801234567891')!;
    expect(anker).toBeDefined();
    expect(anker.nameEn).toBe('Anker 65W GaN Charger');
    expect(anker.description).toBe('3-Port USB-C PD Fast Wall Adapter Black');
    expect(anker.purchasePrice).toBe(85.5);
    expect(anker.sellingPrice).toBe(145);
    expect(anker.stock).toBe(12);
    expect(anker.supplierName).toBe('Al Rashid Trading');
    expect(anker.category).toBe('Fast Chargers');

    // Missing supplier "RP Electronics" auto-created safely in Branch A (and existing "Al Rashid Trading" NOT duplicated)
    const brASuppliers = erpStore.parties.filter((p) => p.type === 'supplier' && p.branchId === 'br-a');
    expect(brASuppliers.map((s) => s.name).sort()).toEqual(['Al Rashid Trading', 'RP Electronics']);

    // Strict Branch Isolation: Branch B has ZERO products & ZERO suppliers from this import
    expect(erpStore.accessories.filter((a) => a.branchId === 'br-b')).toHaveLength(0);
    expect(erpStore.parties.filter((p) => p.branchId === 'br-b')).toHaveLength(0);

    // Rollback cleans up both imported products and auto-created supplier
    await erpStore.rollbackImportBatch(log.id, 'Super Admin', 'super_admin');
    expect(erpStore.accessories.filter((a) => !a.isDeleted && a.branchId === 'br-a')).toHaveLength(0);
    expect(erpStore.parties.filter((p) => !p.isDeleted && p.type === 'supplier' && p.branchId === 'br-a')).toHaveLength(1);
  });

  it('10. Blocks barcode-only / mis-mapped column imports and supports Skip, Update, and Import as New duplicate strategies', async () => {
    const mdbBuf = buildRealJet4Mdb([
      {
        name: 'Products',
        columns: [
          { name: 'ProductName', kind: 'text' },
          { name: 'Description', kind: 'text' },
          { name: 'Barcode', kind: 'text' },
          { name: 'PurchasePrice', kind: 'double' },
          { name: 'SalePrice', kind: 'double' },
          { name: 'Qty', kind: 'long' },
        ],
        rows: [
          {
            ProductName: 'Samsung 45W Adapter',
            Description: 'Original Super Fast Charger',
            Barcode: '990011223344',
            PurchasePrice: 60,
            SalePrice: 110,
            Qty: 5,
          },
        ],
      },
    ]);
    const parsed = await parseMdbFileInBrowser(makeTestFile(mdbBuf, 'dup-test.mdb'));

    erpStore.branches = [{ id: 'br-a', name: 'Magic Phone', branchCode: '001', isActive: true } as any];
    erpStore.accessories = [];
    erpStore.parties = [];

    // A. Invalid mapping (Barcode mapped as Product Name) MUST be blocked!
    const badPreview = buildFullMdbMigrationPreview(parsed, {}, {}, { Products: { nameEn: 'Barcode', barcode: 'Barcode' } });
    expect(badPreview.hasBlockingMappingErrors).toBe(true);
    await expect(
      erpStore.executeFullMdbMigration(
        {
          sourceFileName: 'dup-test.mdb',
          branchId: 'br-a',
          duplicateStrategy: 'skip',
          preview: badPreview,
          tables: parsed.tables,
          selectedTableModules: [
            { tableName: 'Products', module: 'products', mappedColumns: { nameEn: 'Barcode', barcode: 'Barcode' } },
          ],
        },
        'Super Admin',
        'super_admin'
      )
    ).rejects.toThrow(/Invalid column mapping/i);

    // B. Initial clean import
    const goodPreview = buildFullMdbMigrationPreview(parsed, erpStore.buildExistingDuplicateIndex('br-a'));
    const prodPrev = goodPreview.tablePreviews.find((t) => t.tableName === 'Products')!;
    await erpStore.executeFullMdbMigration(
      {
        sourceFileName: 'dup-test.mdb',
        branchId: 'br-a',
        duplicateStrategy: 'skip',
        preview: goodPreview,
        tables: parsed.tables,
        selectedTableModules: [{ tableName: 'Products', module: 'products', mappedColumns: prodPrev.mappedColumns }],
      },
      'Super Admin',
      'super_admin'
    );
    expect(erpStore.accessories).toHaveLength(1);
    expect(erpStore.accessories[0].stock).toBe(5);

    // C. Re-import with SKIP -> existing untouched, duplicateCount = 1, skippedCount = 1
    parsed.tables.Products.rows[0].Qty = 99;
    const skipRes = await erpStore.executeFullMdbMigration(
      {
        sourceFileName: 'dup-test.mdb',
        branchId: 'br-a',
        duplicateStrategy: 'skip',
        preview: goodPreview,
        tables: parsed.tables,
        selectedTableModules: [{ tableName: 'Products', module: 'products', mappedColumns: prodPrev.mappedColumns }],
      },
      'Super Admin',
      'super_admin'
    );
    expect(skipRes.report.duplicateCount).toBe(1);
    expect(skipRes.report.skippedCount).toBe(1);
    expect(erpStore.accessories).toHaveLength(1);
    expect(erpStore.accessories[0].stock).toBe(5); // Never silently overwritten!

    // D. Re-import with UPDATE -> existing updated to Qty = 99
    const updRes = await erpStore.executeFullMdbMigration(
      {
        sourceFileName: 'dup-test.mdb',
        branchId: 'br-a',
        duplicateStrategy: 'update',
        preview: goodPreview,
        tables: parsed.tables,
        selectedTableModules: [{ tableName: 'Products', module: 'products', mappedColumns: prodPrev.mappedColumns }],
      },
      'Super Admin',
      'super_admin'
    );
    expect(updRes.report.updatedCount).toBe(1);
    expect(erpStore.accessories).toHaveLength(1);
    expect(erpStore.accessories[0].stock).toBe(99);

    // E. Re-import with IMPORT_AS_NEW -> creates a second distinct record without touching original
    parsed.tables.Products.rows[0].Qty = 7;
    const newRes = await erpStore.executeFullMdbMigration(
      {
        sourceFileName: 'dup-test.mdb',
        branchId: 'br-a',
        duplicateStrategy: 'import_as_new',
        preview: goodPreview,
        tables: parsed.tables,
        selectedTableModules: [{ tableName: 'Products', module: 'products', mappedColumns: prodPrev.mappedColumns }],
      },
      'Super Admin',
      'super_admin'
    );
    expect(newRes.report.importedCount).toBe(1);
    expect(erpStore.accessories).toHaveLength(2);
    expect(erpStore.accessories.some((a) => a.stock === 99)).toBe(true);
    expect(erpStore.accessories.some((a) => a.stock === 7)).toBe(true);
  });
});


