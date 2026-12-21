export interface ExportedFile {
  path: string;
  content: Uint8Array;
}

/**
 * The paths of the files that contain `needle`. A file's bytes are searched as they are, because a
 * Hermes bundle is binary and keeps its strings as plain text inside it.
 */
export function filesContaining(files: ExportedFile[], needle: string): string[] {
  const wanted = Buffer.from(needle);

  return files
    .filter(({ content }) =>
      Buffer.from(content.buffer, content.byteOffset, content.length).includes(wanted),
    )
    .map(({ path }) => path);
}
