/**
 * 改寫 OpenType 字型（sfnt）name 表裡的字型名稱
 *
 * SIL OFL 1.1 第 3 條：修改版（子集也算）不得使用原字型的保留名稱（jf open 粉圓的保留名稱是 "open huninn"）。
 * 所以子集字型要換掉對外顯示的名稱：家族名（1、16）、完整名稱（4）、PostScript 名稱（6）、唯一識別（3）。
 * 版權（0）、商標（7）、授權（13、14）等說明原樣保留——OFL 要求保留版權聲明，提到原字型名稱也無妨。
 *
 * 只處理 name 表 format 0 與 Unicode／Windows 平台的字串（jf-openhuninn 只有這些）；
 * 遇到其他情況直接丟錯，避免默默產出壞字型。
 */

/** @typedef {{ family: string, postScript: string, uniqueId: string }} FontNames */

const RENAMED_IDS = new Set([1, 3, 4, 6, 16]);

/** @param {Buffer} sfnt */
function readTables(sfnt) {
  const numTables = sfnt.readUInt16BE(4);
  const tables = [];
  for (let i = 0; i < numTables; i++) {
    const record = 12 + i * 16;
    const tag = sfnt.toString("latin1", record, record + 4);
    const offset = sfnt.readUInt32BE(record + 8);
    const length = sfnt.readUInt32BE(record + 12);
    tables.push({ tag, data: Buffer.from(sfnt.subarray(offset, offset + length)) });
  }
  return tables;
}

function encodeUtf16be(text) {
  const buffer = Buffer.alloc(text.length * 2);
  for (let i = 0; i < text.length; i++) buffer.writeUInt16BE(text.charCodeAt(i), i * 2);
  return buffer;
}

/**
 * @param {Buffer} name
 * @param {FontNames} names
 */
function rewriteNameTable(name, names) {
  const format = name.readUInt16BE(0);
  if (format !== 0) throw new Error(`不支援 name 表 format ${format}`);
  const count = name.readUInt16BE(2);
  const stringOffset = name.readUInt16BE(4);
  const replacement = {
    1: names.family,
    3: names.uniqueId,
    4: names.family,
    6: names.postScript,
    16: names.family,
  };

  const records = [];
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    const platformId = name.readUInt16BE(r);
    const encodingId = name.readUInt16BE(r + 2);
    const languageId = name.readUInt16BE(r + 4);
    const nameId = name.readUInt16BE(r + 6);
    const length = name.readUInt16BE(r + 8);
    const offset = name.readUInt16BE(r + 10);
    let bytes = name.subarray(stringOffset + offset, stringOffset + offset + length);
    if (RENAMED_IDS.has(nameId)) {
      if (platformId !== 0 && platformId !== 3) {
        throw new Error(`不支援平台 ${platformId} 的名稱（nameID ${nameId}）`);
      }
      bytes = encodeUtf16be(replacement[nameId]);
    }
    records.push({ platformId, encodingId, languageId, nameId, bytes });
  }

  // 規格要求記錄依 platform、encoding、language、nameID 排序
  records.sort(
    (a, b) =>
      a.platformId - b.platformId ||
      a.encodingId - b.encodingId ||
      a.languageId - b.languageId ||
      a.nameId - b.nameId,
  );

  const header = Buffer.alloc(6 + records.length * 12);
  header.writeUInt16BE(0, 0);
  header.writeUInt16BE(records.length, 2);
  header.writeUInt16BE(header.length, 4);
  const strings = [];
  const seen = new Map();
  let cursor = 0;
  records.forEach((record, i) => {
    const key = record.bytes.toString("hex");
    let offset = seen.get(key);
    if (offset === undefined) {
      offset = cursor;
      seen.set(key, offset);
      strings.push(record.bytes);
      cursor += record.bytes.length;
    }
    const r = 6 + i * 12;
    header.writeUInt16BE(record.platformId, r);
    header.writeUInt16BE(record.encodingId, r + 2);
    header.writeUInt16BE(record.languageId, r + 4);
    header.writeUInt16BE(record.nameId, r + 6);
    header.writeUInt16BE(record.bytes.length, r + 8);
    header.writeUInt16BE(offset, r + 10);
  });
  return Buffer.concat([header, ...strings]);
}

function checksum(buffer) {
  const padded = Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4)]);
  let sum = 0;
  for (let i = 0; i < padded.length; i += 4) sum = (sum + padded.readUInt32BE(i)) >>> 0;
  return sum;
}

/** 用給定的表重新組出 sfnt，重算目錄、對齊與 head.checkSumAdjustment */
function buildSfnt(sfntVersion, tables) {
  const sorted = [...tables].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const numTables = sorted.length;
  const maxPower = 2 ** Math.floor(Math.log2(numTables));
  const header = Buffer.alloc(12 + numTables * 16);
  header.writeUInt32BE(sfntVersion, 0);
  header.writeUInt16BE(numTables, 4);
  header.writeUInt16BE(maxPower * 16, 6);
  header.writeUInt16BE(Math.log2(maxPower), 8);
  header.writeUInt16BE(numTables * 16 - maxPower * 16, 10);

  const head = sorted.find((t) => t.tag === "head");
  if (!head) throw new Error("字型缺少 head 表");
  head.data.writeUInt32BE(0, 8); // 先歸零 checkSumAdjustment 再算整體校驗和

  const chunks = [header];
  let offset = header.length;
  sorted.forEach((table, i) => {
    const r = 12 + i * 16;
    header.write(table.tag, r, 4, "latin1");
    header.writeUInt32BE(checksum(table.data), r + 4);
    header.writeUInt32BE(offset, r + 8);
    header.writeUInt32BE(table.data.length, r + 12);
    const padding = Buffer.alloc((4 - (table.data.length % 4)) % 4);
    chunks.push(table.data, padding);
    offset += table.data.length + padding.length;
  });
  const font = Buffer.concat(chunks);
  const adjustment = (0xb1b0afba - checksum(font)) >>> 0;
  const headOffset = header.readUInt32BE(12 + sorted.indexOf(head) * 16 + 8);
  font.writeUInt32BE(adjustment, headOffset + 8);
  return font;
}

/**
 * @param {Buffer} sfnt TrueType／OpenType 字型
 * @param {FontNames} names
 * @returns {Buffer}
 */
export function renameFont(sfnt, names) {
  const tables = readTables(sfnt);
  const name = tables.find((t) => t.tag === "name");
  if (!name) throw new Error("字型缺少 name 表");
  name.data = rewriteNameTable(name.data, names);
  return buildSfnt(sfnt.readUInt32BE(0), tables);
}

/**
 * 讀出 name 表所有 Unicode／Windows 字串，供檢查用
 * @param {Buffer} sfnt
 * @returns {{ nameId: number, languageId: number, text: string }[]}
 */
export function readNames(sfnt) {
  const name = readTables(sfnt).find((t) => t.tag === "name");
  if (!name) return [];
  const data = name.data;
  const count = data.readUInt16BE(2);
  const stringOffset = data.readUInt16BE(4);
  const result = [];
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    const platformId = data.readUInt16BE(r);
    if (platformId !== 0 && platformId !== 3) continue;
    const length = data.readUInt16BE(r + 8);
    const offset = data.readUInt16BE(r + 10);
    const bytes = data.subarray(stringOffset + offset, stringOffset + offset + length);
    let text = "";
    for (let j = 0; j + 1 < bytes.length; j += 2)
      text += String.fromCharCode(bytes.readUInt16BE(j));
    result.push({ nameId: data.readUInt16BE(r + 6), languageId: data.readUInt16BE(r + 4), text });
  }
  return result;
}
