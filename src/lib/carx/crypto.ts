import * as pako from 'pako';

export function unwrapCompressedText(compressedStr: string): string {
  if (!compressedStr) throw new Error("Empty payload");

  const hasPrefix = compressedStr.startsWith("l84l");
  const b64Data = hasPrefix ? compressedStr.slice(4) : compressedStr;

  if (b64Data.trim().startsWith('{') || b64Data.trim().startsWith('[')) {
    return b64Data;
  }

  let decoded: Buffer;
  try {
    decoded = Buffer.from(b64Data, 'base64');
  } catch (_) {
    return b64Data;
  }

  const hasFourByteGzip =
    !hasPrefix && decoded.length >= 6 && decoded[4] === 0x1f && decoded[5] === 0x8b;

  const candidates = hasFourByteGzip
    ? [
        decoded.subarray(4),
        decoded,
        decoded.subarray(1),
        decoded.subarray(2),
      ]
    : [
        decoded.subarray(1),
        decoded,
        decoded.subarray(2),
        decoded.subarray(4),
      ];

  const decompressMethods = [
    (buf: Uint8Array) => pako.ungzip(buf),
    (buf: Uint8Array) => pako.inflate(buf),
    (buf: Uint8Array) => pako.inflateRaw(buf),
  ];

  for (const buf of candidates) {
    if (!buf || buf.length === 0) continue;

    for (const decompress of decompressMethods) {
      try {
        const decompressed = decompress(buf);
        const str = Buffer.from(decompressed).toString('utf-8');
        if (str.trim().startsWith('{') || str.trim().startsWith('[')) {
          return str;
        }
      } catch (_) {}
    }

    try {
      const str = buf.toString('utf-8');
      if (str.trim().startsWith('{') || str.trim().startsWith('[')) {
        return str;
      }
    } catch (_) {}
  }

  throw new Error("incorrect header check or unsupported compression format");
}

export function decryptPayload(compressedStr: string): any {
  try {
    const str = unwrapCompressedText(compressedStr);
    return JSON.parse(str);
  } catch (err: any) {
    console.error("[Crypto] Decrypt Error:", err.message);
    throw new Error(`Failed to decrypt profile: ${err.message}`);
  }
}

export function wrapCompressed(payload: any): string {
  try {
    const jsonStr = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const rawBytes = Buffer.from(jsonStr, 'utf-8');
    const gzipped = Buffer.from(pako.gzip(rawBytes));
    const lenPrefix = Buffer.alloc(4);
    lenPrefix.writeUInt32LE(rawBytes.length, 0);
    return Buffer.concat([lenPrefix, gzipped]).toString('base64');
  } catch (err: any) {
    console.error("[Crypto] wrapCompressed Error:", err.message);
    throw new Error(`Failed to compress profile payload: ${err.message}`);
  }
}

export function encryptPayloadStrict(profileDict: any): string {
  try {
    const jsonStr = JSON.stringify(profileDict);
    const gzipped = pako.gzip(jsonStr);
    // Standard CarX padding: prepend a null byte
    const combined = Buffer.concat([Buffer.from([0x00]), Buffer.from(gzipped)]);
    return "l84l" + combined.toString('base64');
  } catch (err: any) {
    console.error("[Crypto] Encrypt Error:", err.message);
    throw new Error(`Failed to encrypt profile: ${err.message}`);
  }
}

export function findCompressedData(d: any): any {
  if (typeof d === 'object' && d !== null) {
    if ('compressed_data' in d) return d;
    for (const key in d) {
      const res = findCompressedData(d[key]);
      if (res) return res;
    }
  } else if (Array.isArray(d)) {
    for (const item of d) {
      const res = findCompressedData(item);
      if (res) return res;
    }
  }
  return null;
}
