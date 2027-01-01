export function pastedImage(data: DataTransfer | null) {
  if (!data) return null;
  for (const item of Array.from(data.items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file?.size) return file;
    }
  }
  return Array.from(data.files).find((file) => file.size && (
    file.type.startsWith('image/') || (!file.type && /\.(png|jpe?g|webp)$/i.test(file.name))
  )) ?? null;
}

export async function clipboardImage(): Promise<Blob | null> {
  if (!navigator.clipboard?.read) return null;
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((format) => format.startsWith('image/'));
      if (type) return await item.getType(type);
    }
  } catch {
    // Clipboard permission is optional. The user may have linked a screenshot folder.
  }
  return null;
}

export interface ScreenshotDirectory {
  values(): AsyncIterable<FileSystemHandle>;
}

export const pickScreenshots = (globalThis as typeof globalThis & {
  showDirectoryPicker?: (options: { id: string; mode: 'read' }) => Promise<ScreenshotDirectory>;
}).showDirectoryPicker;

export async function latestScreenshot(folder: ScreenshotDirectory) {
  let latest: File | undefined;
  for await (const entry of folder.values()) {
    if (entry.kind !== 'file' || !/\.(png|jpe?g|webp)$/i.test(entry.name)) continue;
    const file = await (entry as FileSystemFileHandle).getFile();
    if (!latest || file.lastModified > latest.lastModified) latest = file;
  }
  if (!latest) throw new Error('연결한 폴더에 스크린샷이 없습니다.');
  return latest;
}
