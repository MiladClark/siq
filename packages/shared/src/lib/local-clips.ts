// Store only normalized, short mono samples locally. No files or file names leave the device.
export interface LocalClip { id: `local:${string}`; label: string; pcm: Float32Array }
let database: Promise<IDBDatabase> | undefined;
async function store(mode: IDBTransactionMode) {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("siq-ui-clips", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("clips", { keyPath: "id" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  const db = await database;
  return db.transaction("clips", mode).objectStore("clips");
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const tx = request.transaction!;
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
export async function listClips(): Promise<LocalClip[]> {
  return result((await store("readonly")).getAll());
}
export async function readClip(id: string): Promise<LocalClip | undefined> {
  return result((await store("readonly")).get(id));
}
export async function deleteClip(id: string) {
  await result((await store("readwrite")).delete(id));
}
export async function importClip(file: File): Promise<LocalClip> {
  if (!file.size || file.size > 1024 * 1024) throw Error("Choose a clip up to 1 MB.");
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
  if (decoded.duration > 4 || decoded.duration < .035) throw Error("Choose a sound between 35 ms and 4 seconds.");
  const pcm = new Float32Array(decoded.length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const data = decoded.getChannelData(c);
    for (let i = 0; i < pcm.length; i++) pcm[i] += data[i] / decoded.numberOfChannels;
  }
  let peak = 0;
  for (const x of pcm) peak = Math.max(peak, Math.abs(x));
  if (!Number.isFinite(peak) || peak < .0001) throw Error("This clip is silent or invalid.");
  for (let i = 0; i < pcm.length; i++) pcm[i] *= Math.min(1, i / 64, (pcm.length - 1 - i) / 96) * .36 / peak;
  const clip: LocalClip = { id: `local:${crypto.randomUUID()}`, label: file.name.replace(/\.[^.]+$/, "").slice(0, 42), pcm };
  await result((await store("readwrite")).add(clip));
  return clip;
}
