import fs from "node:fs/promises";
import path from "node:path";

export const rootDir = process.cwd();
export const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(rootDir, "server", "data");
export const uploadsDir = process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : path.join(rootDir, "server", "uploads");
export const materialsPath = path.join(dataDir, "materials.json");

const DEFAULT_LIMIT = 50 * 1024 * 1024;

export async function ensureStorage() {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(uploadsDir, { recursive: true });

  try {
    await fs.access(materialsPath);
  } catch {
    await fs.writeFile(materialsPath, "[]\n", "utf8");
  }
}

export async function readMaterials() {
  await ensureStorage();
  const raw = await fs.readFile(materialsPath, "utf8");
  return JSON.parse(raw || "[]");
}

export async function writeMaterials(materials) {
  await ensureStorage();
  await fs.writeFile(materialsPath, `${JSON.stringify(materials, null, 2)}\n`, "utf8");
}

export function getStorageLimit() {
  const parsed = Number(process.env.STORAGE_LIMIT_BYTES);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_LIMIT;
}

export async function getUploadFiles() {
  await ensureStorage();
  const names = await fs.readdir(uploadsDir);
  const files = [];

  for (const name of names) {
    if (name === ".gitkeep") continue;
    const fullPath = path.join(uploadsDir, name);
    const stat = await fs.stat(fullPath);
    if (stat.isFile()) {
      files.push({ name, path: fullPath, size: stat.size, createdAt: stat.birthtimeMs || stat.mtimeMs });
    }
  }

  return files.sort((a, b) => a.createdAt - b.createdAt);
}

export async function getStorageStats() {
  const files = await getUploadFiles();
  const usedBytes = files.reduce((sum, file) => sum + file.size, 0);
  const limitBytes = getStorageLimit();
  const percent = limitBytes ? Math.min(100, Math.round((usedBytes / limitBytes) * 100)) : 0;

  return {
    usedBytes,
    limitBytes,
    percent,
    warning: percent >= 80,
    fileCount: files.length
  };
}

export async function deleteMaterialImages(material) {
  const images = material?.images ?? [];
  await Promise.all(
    images.map(async (image) => {
      if (!image.filename) return;
      try {
        await fs.unlink(path.join(uploadsDir, image.filename));
      } catch {
        // The index may outlive an already-pruned image.
      }
    })
  );
}

export async function enforceStorageLimit(materials) {
  let stats = await getStorageStats();
  const limit = getStorageLimit();

  if (stats.usedBytes <= limit) {
    return { materials, stats };
  }

  const nextMaterials = [...materials].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  while (stats.usedBytes > limit && nextMaterials.length > 0) {
    const oldest = nextMaterials.shift();
    await deleteMaterialImages(oldest);
    const remaining = materials.filter((item) => item.id !== oldest.id);
    materials.splice(0, materials.length, ...remaining);
    stats = await getStorageStats();
  }

  await writeMaterials(materials);
  return { materials, stats };
}
