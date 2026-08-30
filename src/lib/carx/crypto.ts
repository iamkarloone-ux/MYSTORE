import * as pako from 'pako';

export function decryptPayload(compressedStr: string): any {
  try {
    if (!compressedStr) throw new Error("Empty payload");
    
    // Check for l84l prefix or any custom prefix
    const hasPrefix = compressedStr.startsWith("l84l");
    const b64Data = hasPrefix ? compressedStr.slice(4) : compressedStr;
    
    // If it's directly JSON string
    if (b64Data.trim().startsWith('{') || b64Data.trim().startsWith('[')) {
      try {
        return JSON.parse(b64Data);
      } catch (_) {}
    }

    let decoded: Buffer;
    try {
      decoded = Buffer.from(b64Data, 'base64');
    } catch (e) {
      return JSON.parse(b64Data);
    }
    
    // Candidate buffers to attempt decompressing
    const candidates = [
      decoded.subarray(1), // Standard CarX 1-byte padding offset
      decoded,             // No offset
      decoded.subarray(2),
      decoded.subarray(4)
    ];

    const decompressMethods = [
      (buf: Uint8Array) => pako.ungzip(buf),
      (buf: Uint8Array) => pako.inflate(buf),
      (buf: Uint8Array) => pako.inflateRaw(buf),
    ];

    for (const buf of candidates) {
      if (!buf || buf.length === 0) continue;

      // 1. Try decompression methods
      for (const decompress of decompressMethods) {
        try {
          const decompressed = decompress(buf);
          const str = Buffer.from(decompressed).toString('utf-8');
          if (str.trim().startsWith('{') || str.trim().startsWith('[')) {
            return JSON.parse(str);
          }
        } catch (_) {
          // Continue to next method
        }
      }

      // 2. Try raw string parse
      try {
        const str = buf.toString('utf-8');
        if (str.trim().startsWith('{') || str.trim().startsWith('[')) {
          return JSON.parse(str);
        }
      } catch (_) {}
    }

    throw new Error("incorrect header check or unsupported compression format");
  } catch (err: any) {
    console.error("[Crypto] Decrypt Error:", err.message);
    throw new Error(`Failed to decrypt profile: ${err.message}`);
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
