// src/utils/qrCode.js
// Pure JS ISO/IEC 18004 QR Code encoder (Byte mode UTF-8, EC level M, versions 1-10).
// Zero external dependencies or network requests (100% compatible with strict CSP and Node ESM).

// Level M capacity & RS block specs:
// [ecCodewordsPerBlock, group1Count, group1DataCW, group2Count, group2DataCW]
const VERSION_SPEC_M = [
  null,
  [10, 1, 16, 0, 0], // v1 (21x21)
  [16, 1, 28, 0, 0], // v2 (25x25)
  [26, 1, 44, 0, 0], // v3 (29x29)
  [18, 2, 32, 0, 0], // v4 (33x33)
  [24, 2, 43, 0, 0], // v5 (37x37)
  [16, 4, 27, 0, 0], // v6 (41x41)
  [18, 4, 31, 0, 0], // v7 (45x45)
  [22, 2, 38, 2, 39], // v8 (49x49)
  [22, 3, 36, 2, 37], // v9 (53x53)
  [26, 4, 43, 1, 44], // v10 (57x57)
];

const ALIGNMENT_COORDS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// GF(256) with primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

export function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

/**
 * Computes Reed-Solomon error correction codewords for a data block.
 * Exported for mathematical syndrome verification in unit tests.
 */
export function computeRsBlock(dataBytes, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < dataBytes.length; i++) {
    const factor = dataBytes[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return Array.from(rem);
}

function encodeUtf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(str));
  }
  const utf8 = unescape(encodeURIComponent(str));
  const out = [];
  for (let i = 0; i < utf8.length; i++) {
    out.push(utf8.charCodeAt(i));
  }
  return out;
}

function selectVersion(byteLength) {
  for (let v = 1; v <= 10; v++) {
    const [, g1c, g1d, g2c, g2d] = VERSION_SPEC_M[v];
    const dataCw = g1c * g1d + g2c * g2d;
    const countBits = v >= 10 ? 16 : 8;
    const totalBitsNeeded = 4 + countBits + byteLength * 8;
    if (totalBitsNeeded <= dataCw * 8) {
      return v;
    }
  }
  throw new Error(`QR payload too long (${byteLength} bytes, max 213 bytes for version 10-M).`);
}

function buildDataCodewords(bytes, version) {
  const [, g1c, g1d, g2c, g2d] = VERSION_SPEC_M[version];
  const maxDataCw = g1c * g1d + g2c * g2d;
  const maxDataBits = maxDataCw * 8;
  const countBits = version >= 10 ? 16 : 8;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte mode = 0100
  pushBits(0b0100, 4);
  // Character count indicator
  pushBits(bytes.length, countBits);
  // Payload bytes
  for (const b of bytes) {
    pushBits(b, 8);
  }
  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, maxDataBits - bits.length);
  pushBits(0, terminatorLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) {
      byte = (byte << 1) | bits[i + j];
    }
    codewords.push(byte);
  }

  // Pad codewords alternating 0xEC, 0x11
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < maxDataCw) {
    codewords.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }
  return codewords;
}

function interleaveBlocks(dataCodewords, version) {
  const [ecPerBlock, g1c, g1d, g2c, g2d] = VERSION_SPEC_M[version];
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let i = 0; i < g1c; i++) {
    const blk = dataCodewords.slice(offset, offset + g1d);
    offset += g1d;
    dataBlocks.push(blk);
    ecBlocks.push(computeRsBlock(blk, ecPerBlock));
  }
  for (let i = 0; i < g2c; i++) {
    const blk = dataCodewords.slice(offset, offset + g2d);
    offset += g2d;
    dataBlocks.push(blk);
    ecBlocks.push(computeRsBlock(blk, ecPerBlock));
  }

  const result = [];
  const maxDataLen = Math.max(g1d, g2d);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) result.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of ecBlocks) {
      result.push(blk[i]);
    }
  }
  return result;
}

function computeBchFormatInfo(maskId) {
  // Error Correction Level M = 0b00
  const data = (0b00 << 3) | (maskId & 0b111);
  let bits = data << 10;
  const gen = 0x537;
  for (let i = 14; i >= 10; i--) {
    if ((bits >>> i) & 1) {
      bits ^= gen << (i - 10);
    }
  }
  return ((data << 10) | bits) ^ 0x5412;
}

function computeBchVersionInfo(version) {
  let bits = version << 12;
  const gen = 0x1f25;
  for (let i = 17; i >= 12; i--) {
    if ((bits >>> i) & 1) {
      bits ^= gen << (i - 12);
    }
  }
  return (version << 12) | bits;
}

function maskBit(maskId, r, c) {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function createEmptyMatrix(size) {
  return Array.from({ length: size }, () => new Array(size).fill(false));
}

function createFunctionMask(version) {
  const size = 17 + 4 * version;
  const modules = createEmptyMatrix(size);
  const isFunc = createEmptyMatrix(size);

  const setFunc = (r, c, val) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = Boolean(val);
      isFunc[r][c] = true;
    }
  };

  // Finder patterns (7x7) + separators (1px quiet border)
  const placeFinder = (top, left) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        if (!inOuter) {
          setFunc(rr, cc, false);
        } else {
          const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
          const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          setFunc(rr, cc, isBorder || isCenter);
        }
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Alignment patterns (5x5)
  const centers = ALIGNMENT_COORDS[version] || [];
  for (const cr of centers) {
    for (const cc of centers) {
      // Skip corners overlapping finder patterns
      if ((cr <= 8 && cc <= 8) || (cr <= 8 && cc >= size - 9) || (cr >= size - 9 && cc <= 8)) {
        continue;
      }
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const isDark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
          setFunc(cr + r, cc + c, isDark);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Dark module
  setFunc(4 * version + 9, 8, true);

  // Reserve Format Information areas
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i++) {
    setFunc(8, i, false);
  }
  for (let i = size - 7; i < size; i++) {
    setFunc(i, 8, false);
  }

  // Version Information (v >= 7)
  if (version >= 7) {
    const vBits = computeBchVersionInfo(version);
    for (let i = 0; i < 18; i++) {
      const bit = Boolean((vBits >>> i) & 1);
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(b, a, bit);
      setFunc(a, b, bit);
    }
  }

  return { size, modules, isFunc };
}

function writeFormatInfo(modules, size, maskId) {
  const formatBits = computeBchFormatInfo(maskId);
  // Copy 1: around top-left finder
  for (let i = 0; i <= 5; i++) {
    modules[8][i] = Boolean((formatBits >>> (14 - i)) & 1);
  }
  modules[8][7] = Boolean((formatBits >>> 8) & 1);
  modules[8][8] = Boolean((formatBits >>> 7) & 1);
  modules[7][8] = Boolean((formatBits >>> 6) & 1);
  for (let i = 0; i <= 5; i++) {
    modules[5 - i][8] = Boolean((formatBits >>> (5 - i)) & 1);
  }

  // Copy 2: bottom-left (bits 14..8) and top-right (bits 7..0)
  for (let i = 0; i <= 6; i++) {
    modules[size - 1 - i][8] = Boolean((formatBits >>> (14 - i)) & 1);
  }
  for (let i = 0; i <= 7; i++) {
    modules[8][size - 8 + i] = Boolean((formatBits >>> (7 - i)) & 1);
  }
}

function placeDataBits(modules, isFunc, size, allCodewords) {
  const bitStream = [];
  for (const cw of allCodewords) {
    for (let i = 7; i >= 0; i--) {
      bitStream.push((cw >>> i) & 1);
    }
  }

  let bitIdx = 0;
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5; // Skip vertical timing column
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = rightCol - j;
        if (!isFunc[r][c]) {
          modules[r][c] = bitIdx < bitStream.length ? Boolean(bitStream[bitIdx]) : false;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }
}

function computePenalty(modules, size) {
  let penalty = 0;

  // Rule 1: runs of 5+ identical modules in rows and columns
  const scoreRuns = (get) => {
    for (let i = 0; i < size; i++) {
      let runColor = get(i, 0);
      let runLen = 1;
      for (let j = 1; j < size; j++) {
        const color = get(i, j);
        if (color === runColor) {
          runLen += 1;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = color;
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }
  };
  scoreRuns((r, c) => modules[r][c]);
  scoreRuns((c, r) => modules[r][c]);

  // Rule 2: 2x2 solid blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like patterns (1:1:3:1:1 with 4 light on either side)
  const patternA = [true, false, true, true, true, false, true, false, false, false, false];
  const patternB = [false, false, false, false, true, false, true, true, true, false, true];
  const matchAt = (line, start, pat) => {
    for (let k = 0; k < 11; k++) {
      if (line[start + k] !== pat[k]) return false;
    }
    return true;
  };
  for (let r = 0; r < size; r++) {
    const row = modules[r];
    for (let c = 0; c <= size - 11; c++) {
      if (matchAt(row, c, patternA) || matchAt(row, c, patternB)) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    const col = [];
    for (let r = 0; r < size; r++) col.push(modules[r][c]);
    for (let r = 0; r <= size - 11; r++) {
      if (matchAt(col, r, patternA) || matchAt(col, r, patternB)) penalty += 40;
    }
  }

  // Rule 4: dark module balance around 50%
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) dark += 1;
    }
  }
  const total = size * size;
  const pct = (dark * 100) / total;
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

/**
 * Generates a QR Code matrix (Byte mode UTF-8, EC level M, versions 1-10).
 * Returns { size, version, modules } where modules[row][col] is boolean (true = dark).
 */
export function generateQrMatrix(text) {
  const payload = String(text ?? '');
  const bytes = encodeUtf8Bytes(payload);
  const version = selectVersion(bytes.length);
  const dataCw = buildDataCodewords(bytes, version);
  const interleaved = interleaveBlocks(dataCw, version);

  const { size, modules: baseModules, isFunc } = createFunctionMask(version);
  placeDataBits(baseModules, isFunc, size, interleaved);

  let bestPenalty = Infinity;
  let bestModules = null;

  for (let maskId = 0; maskId < 8; maskId++) {
    const candidate = baseModules.map((row) => row.slice());
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskBit(maskId, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    writeFormatInfo(candidate, size, maskId);
    const p = computePenalty(candidate, size);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestModules = candidate;
    }
  }

  return { size, version, modules: bestModules };
}
