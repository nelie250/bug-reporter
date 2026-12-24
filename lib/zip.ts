/**
 * Reads the files in a zip archive, enough to check the extension zip that
 * `wxt zip` makes. Supports stored and deflated entries without zip64 or
 * encryption, and checks every offset, so a broken file throws instead of
 * reading past the end. CRCs are not checked.
 *
 * `inflateRaw` is passed in (Node's zlib.inflateRawSync in the script), so
 * this module stays free of Node and browser APIs.
 */
export function readZipEntries(
  bytes: Uint8Array,
  inflateRaw: (data: Uint8Array) => Uint8Array,
): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number): number => {
    need(at + 2 <= bytes.length);
    return view.getUint16(at, true);
  };
  const u32 = (at: number): number => {
    need(at + 4 <= bytes.length);
    return view.getUint32(at, true);
  };

  const end = findEndOfCentralDirectory(bytes, view);
  const count = u16(end + 10);
  const directoryOffset = u32(end + 16);
  if (count === 0xffff || directoryOffset === 0xffffffff) {
    throw new Error('Zip64 archives are not supported.');
  }

  const decoder = new TextDecoder();
  const entries = new Map<string, Uint8Array>();
  let at = directoryOffset;
  for (let index = 0; index < count; index += 1) {
    if (u32(at) !== 0x02014b50) {
      throw new Error('The zip central directory is broken.');
    }
    const flags = u16(at + 8);
    const method = u16(at + 10);
    const compressedSize = u32(at + 20);
    const size = u32(at + 24);
    const nameLength = u16(at + 28);
    const extraLength = u16(at + 30);
    const commentLength = u16(at + 32);
    const localOffset = u32(at + 42);
    need(at + 46 + nameLength <= bytes.length);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;

    if ((flags & 1) !== 0) {
      throw new Error(`${name} is encrypted.`);
    }
    if (u32(localOffset) !== 0x04034b50) {
      throw new Error(`The local header of ${name} is broken.`);
    }
    const dataStart =
      localOffset + 30 + u16(localOffset + 26) + u16(localOffset + 28);
    need(dataStart + compressedSize <= bytes.length);
    const data = bytes.subarray(dataStart, dataStart + compressedSize);

    let content: Uint8Array;
    if (method === 0) {
      content = data;
    } else if (method === 8) {
      content = inflateRaw(data);
    } else {
      throw new Error(`${name} uses an unsupported compression method.`);
    }
    if (content.length !== size) {
      throw new Error(`${name} has the wrong size.`);
    }
    entries.set(name, content);
  }
  return entries;
}

function findEndOfCentralDirectory(bytes: Uint8Array, view: DataView): number {
  // The record is 22 bytes plus a comment of up to 65,535 bytes.
  const earliest = Math.max(0, bytes.length - 22 - 0xffff);
  for (let at = bytes.length - 22; at >= earliest; at -= 1) {
    if (view.getUint32(at, true) === 0x06054b50) {
      return at;
    }
  }
  throw new Error('This is not a zip file.');
}

function need(condition: boolean): void {
  if (!condition) {
    throw new Error('The zip file is truncated.');
  }
}
