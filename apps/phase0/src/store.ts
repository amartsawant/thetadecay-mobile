// Saves every check's result as a JSON file on the phone, and exports them for the Phase 0
// report. Nothing here ever holds the data token.
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { istDate } from './time';

const DIR = 'phase0';

export type Saved = { name: string; at: number; kind: string; result: unknown };

/** Saves a result. Passing the same `name` again overwrites it (used for a running session). */
export async function save(kind: string, result: unknown, fixedName?: string): Promise<string> {
  const at = Date.now();
  const name = fixedName ?? `${istDate(at)}_${at}_${kind}.json`;
  const record: Saved = { name, at, kind, result };
  await Filesystem.writeFile({
    path: `${DIR}/${name}`,
    data: JSON.stringify(record),
    directory: Directory.Data,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  return name;
}

export async function listSaved(): Promise<string[]> {
  try {
    const { files } = await Filesystem.readdir({ path: DIR, directory: Directory.Data });
    return files.map((f) => f.name).sort();
  } catch {
    return [];
  }
}

/** Bundles every saved result (plus `extra`) into one file and opens the share sheet. */
export async function exportAll(extra: Record<string, unknown>): Promise<number> {
  const names = await listSaved();
  const records: unknown[] = [];
  for (const name of names) {
    const file = await Filesystem.readFile({
      path: `${DIR}/${name}`,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    if (typeof file.data === 'string') records.push(JSON.parse(file.data));
  }
  const at = Date.now();
  const written = await Filesystem.writeFile({
    path: `phase0-export-${istDate(at)}-${at}.json`,
    data: JSON.stringify({ exportedAt: at, ...extra, records }),
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });
  await Share.share({ title: 'Phase 0 results', files: [written.uri] });
  return records.length;
}
