// Older uploads stored the UTF-8 bytes of the multipart filename as Latin-1.
export function lectureFileName(name: string): string {
  if (Array.from(name).some((c) => c.charCodeAt(0) > 255)) return name;
  try {
    const bytes = Uint8Array.from(name, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return name;
  }
}
