/**
 * Shared, strictly non-destructive RAM & Storage display formatting utilities
 * used consistently across MY SHOP ERP (Stock Master, Split View, POS, Purchases,
 * Stock Checking, Reports, Item Details, Zebra GC420t 52x25mm Labels, and Epson TM-U220 Receipts).
 *
 * Never mutates stored database records or consolidation keys.
 * Uses whole-token matching (never substring .includes()) so "4GB" is never dropped
 * inside "64GB", "8GB" is never dropped inside "128GB", and "6GB" is never dropped inside "256GB".
 */

const IGNORED_SPEC_RE =
  /^(smartphones?|mobiles?|phones?|watches?|accessories|spare\s*parts?|standard|none|null|undefined|n\/?a|-|—)$/i;

export function cleanSpecPart(val?: string | null): string {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (!s || IGNORED_SPEC_RE.test(s)) return '';
  return s;
}

const IGNORED_COLOR_RE =
  /^(standard|no\s*color|unspecified|none|null|undefined|n\/?a|-|—)$/i;

/**
 * Cleans optional product color for storage/display:
 * - Preserves any real color entered by the user (e.g. "Black", "Titanium Blue").
 * - Returns "" for empty or legacy placeholder values ("Standard", "No Color", "Unspecified", "None", "N/A").
 */
export function cleanDisplayColor(color?: string | null): string {
  if (color === null || color === undefined) return '';
  const s = String(color).trim();
  if (!s || IGNORED_COLOR_RE.test(s)) return '';
  return s;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeSpecToken(tok: string): string {
  return tok.replace(/\s+/g, '').toLowerCase();
}

function parseCapacityToGb(tok: string): number | null {
  const m = tok.trim().match(/^(\d+(?:\.\d+)?)\s*(mb|gb|tb)$/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  const unit = m[2].toLowerCase();
  if (unit === 'tb') return n * 1024;
  if (unit === 'mb') return n / 1024;
  return n;
}

function splitCombinedTokens(raw: string): string[] {
  return raw
    .split(/\s*(?:\/|\+|\||,)\s*/)
    .map((part) => cleanSpecPart(part))
    .filter(Boolean);
}

/**
 * Checks if `text` contains `token` as a whole spec token (bounded by start/end or delimiter),
 * NOT as an accidental substring inside a larger number like "4GB" inside "64GB".
 */
export function hasWholeSpecToken(text?: string | null, token?: string | null): boolean {
  const hay = String(text || '').trim();
  const needle = cleanSpecPart(token);
  if (!hay || !needle) return false;
  const flexible = escapeRegExp(needle).replace(/\s+/g, '\\s*');
  const re = new RegExp(`(?:^|[\\s(/+,|\\-·•])${flexible}(?=$|[\\s)/+,|\\-·•])`, 'i');
  return re.test(hay);
}

/**
 * Safely resolves distinct { ram, storage } strings from separate or combined fields
 * without ever duplicating values or dropping RAM due to substring overlap.
 */
export function parseRamStorage(
  ram?: string | null,
  storage?: string | null,
  storageRam?: string | null
): { ram: string; storage: string } {
  let cleanRam = cleanSpecPart(ram);
  let cleanStorage = cleanSpecPart(storage);
  const cleanCombined = cleanSpecPart(storageRam);

  // If RAM was accidentally stored as a combined string like "4GB / 64GB" and storage is empty
  if (cleanRam && !cleanStorage) {
    const ramParts = splitCombinedTokens(cleanRam);
    if (ramParts.length >= 2) {
      cleanRam = ramParts[0];
      cleanStorage = ramParts[1];
    }
  }

  // If storage is a combined string like "4GB / 64GB" or "64GB / 4GB"
  if (cleanStorage) {
    const storageParts = splitCombinedTokens(cleanStorage);
    if (storageParts.length >= 2) {
      if (cleanRam) {
        const normRam = normalizeSpecToken(cleanRam);
        const remaining = storageParts.filter((p) => normalizeSpecToken(p) !== normRam);
        cleanStorage = remaining.length > 0 ? remaining.join(' / ') : '';
      } else {
        const [a, b] = storageParts;
        const aGb = parseCapacityToGb(a);
        const bGb = parseCapacityToGb(b);
        if (aGb !== null && bGb !== null && aGb > bGb) {
          cleanRam = b;
          cleanStorage = a;
        } else {
          cleanRam = a;
          cleanStorage = b;
        }
      }
    }
  }

  // Fill any missing part from legacy storageRam field
  if (cleanCombined && (!cleanRam || !cleanStorage)) {
    const combParts = splitCombinedTokens(cleanCombined);
    if (combParts.length >= 2) {
      if (cleanRam && !cleanStorage) {
        const normRam = normalizeSpecToken(cleanRam);
        const other = combParts.find((p) => normalizeSpecToken(p) !== normRam);
        if (other) cleanStorage = other;
      } else if (!cleanRam && cleanStorage) {
        const normStorage = normalizeSpecToken(cleanStorage);
        const other = combParts.find((p) => normalizeSpecToken(p) !== normStorage);
        if (other) cleanRam = other;
      } else if (!cleanRam && !cleanStorage) {
        const [a, b] = combParts;
        const aGb = parseCapacityToGb(a);
        const bGb = parseCapacityToGb(b);
        if (aGb !== null && bGb !== null && aGb > bGb) {
          cleanRam = b;
          cleanStorage = a;
        } else {
          cleanRam = a;
          cleanStorage = b;
        }
      }
    } else if (combParts.length === 1) {
      const single = combParts[0];
      if (!cleanStorage && (!cleanRam || normalizeSpecToken(single) !== normalizeSpecToken(cleanRam))) {
        cleanStorage = single;
      }
    }
  }

  // Guard against exact identical RAM and Storage token duplication (only if truly identical)
  if (cleanRam && cleanStorage && normalizeSpecToken(cleanRam) === normalizeSpecToken(cleanStorage)) {
    cleanRam = '';
  }

  return { ram: cleanRam, storage: cleanStorage };
}

/**
 * Formats RAM and Storage cleanly:
 * - Both present: "4GB / 64GB" (or custom separator)
 * - Only RAM: "4GB"
 * - Only Storage: "64GB"
 * - Neither: ""
 */
export function formatRamStorage(
  ram?: string | null,
  storage?: string | null,
  storageRam?: string | null,
  separator = ' / '
): string {
  const parsed = parseRamStorage(ram, storage, storageRam);
  if (parsed.ram && parsed.storage) {
    return `${parsed.ram}${separator}${parsed.storage}`;
  }
  return parsed.ram || parsed.storage || '';
}

/**
 * Removes trailing or parenthesized RAM/Storage spec annotations from a product title
 * so that a complete, standardized "(RAM / Storage)" or dedicated label spec line
 * can be rendered cleanly without duplicate or partial specs like "METROLA G06 (64GB) (4GB / 64GB)".
 */
export function stripVariantSpecFromTitle(
  title?: string | null,
  ram?: string | null,
  storage?: string | null,
  storageRam?: string | null
): string {
  const original = String(title || '').trim();
  if (!original) return '';

  const parsed = parseRamStorage(ram, storage, storageRam);
  const cleanCombined = cleanSpecPart(storageRam);
  const candidates = [
    parsed.ram && parsed.storage ? `${parsed.ram}/${parsed.storage}` : '',
    parsed.ram && parsed.storage ? `${parsed.storage}/${parsed.ram}` : '',
    parsed.ram && parsed.storage ? `${parsed.ram}+${parsed.storage}` : '',
    parsed.ram && parsed.storage ? `${parsed.storage}+${parsed.ram}` : '',
    cleanCombined,
    parsed.storage,
    parsed.ram,
  ]
    .map((c) => c.trim())
    .filter(Boolean);

  // Deduplicate and try longer patterns first
  const uniqueCandidates = Array.from(new Set(candidates)).sort((a, b) => b.length - a.length);

  let out = original;
  for (const cand of uniqueCandidates) {
    const flexible = escapeRegExp(cand)
      .replace(/\\\//g, '\\s*(?:\\/|\\+)\\s*')
      .replace(/\\\+/g, '\\s*(?:\\/|\\+)\\s*')
      .replace(/\s+/g, '\\s*');
    out = out
      .replace(new RegExp(`\\s*\\(\\s*${flexible}\\s*\\)`, 'ig'), '')
      .replace(new RegExp(`\\s+${flexible}$`, 'ig'), '')
      .trim();
  }

  // Clean up any leftover empty parens or trailing separator punctuation
  out = out
    .replace(/\s*\(\s*\)\s*/g, ' ')
    .replace(/\s*[-–·•/]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return out || original;
}

/**
 * Extracts the latest 5G or 4G network tag present in a product/model string.
 */
export function extractNetworkTag(text?: string | null): '5G' | '4G' | '' {
  const s = String(text || '').trim();
  if (!s) return '';
  const matches = s.match(/(?:^|[\s/(\-_])(5g|4g)(?=$|[\s/)\-_])/gi);
  if (!matches || matches.length === 0) return '';
  const last = matches[matches.length - 1].toUpperCase();
  if (last.includes('5G')) return '5G';
  if (last.includes('4G')) return '4G';
  return '';
}

/**
 * Ensures any 4G / 5G tag present in `model` is consistently included in `baseName`
 * (without duplicating it) and normalized to uppercase `4G` / `5G`.
 */
export function ensureNetworkTagInName(
  baseName?: string | null,
  model?: string | null
): string {
  const raw = String(baseName || '').trim();
  if (!raw) return '';
  const normalizedBase = raw.replace(/(^|[\s/(\-_])(5g|4g)(?=$|[\s/)\-_])/gi, (_, pre, tag) => `${pre}${String(tag).toUpperCase()}`);
  const baseTag = extractNetworkTag(normalizedBase);
  const modelTag = extractNetworkTag(model);
  if (!modelTag) return normalizedBase;
  if (baseTag) {
    // If base already has 4G or 5G, keep it normalized
    return normalizedBase;
  }
  return `${normalizedBase} ${modelTag}`.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Formats a product's display name with 4G/5G (when present on name or model)
 * and BOTH RAM and Storage whenever available:
 * e.g. "Samsung A35" + model="A35 5G" + ram="8GB", storage="128GB" -> "Samsung A35 5G (8GB / 128GB)"
 *      "METROLA G06 (64GB)" + ram="4GB", storage="64GB" -> "METROLA G06 (4GB / 64GB)"
 *      "iPhone 15 Pro" + storage="256GB" -> "iPhone 15 Pro (256GB)"
 *      "USB Cable" -> "USB Cable"
 */
export function formatProductDisplayName(
  baseName?: string | null,
  ram?: string | null,
  storage?: string | null,
  storageRam?: string | null,
  separator = ' / ',
  model?: string | null
): string {
  const rawName = String(baseName || '').trim();
  if (!rawName) return '';

  const parsed = parseRamStorage(ram, storage, storageRam);
  const spec = formatRamStorage(parsed.ram, parsed.storage, undefined, separator);
  if (!spec) return ensureNetworkTagInName(rawName, model);

  const cleanBase = ensureNetworkTagInName(
    stripVariantSpecFromTitle(rawName, parsed.ram, parsed.storage, storageRam),
    model
  );
  const hasRamAlready = !parsed.ram || hasWholeSpecToken(cleanBase, parsed.ram);
  const hasStorageAlready = !parsed.storage || hasWholeSpecToken(cleanBase, parsed.storage);
  if (hasRamAlready && hasStorageAlready) {
    return cleanBase;
  }

  return `${cleanBase} (${spec})`;
}
