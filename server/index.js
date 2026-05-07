import express from "express";
import cors from "cors";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CATEGORIES } from "./lib/categories.js";
import { checkUrlStatus, downloadImages, fetchPageMeta } from "./lib/ingest.js";
import {
  deleteMaterialImages,
  enforceStorageLimit,
  ensureStorage,
  getStorageStats,
  readMaterials,
  uploadsDir,
  writeMaterials
} from "./lib/storage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const app = express();
const port = Number(process.env.PORT || 4174);

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use("/media", express.static(uploadsDir));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "marketing-material-archive" });
});

app.get("/api/categories", (_req, res) => {
  res.json(CATEGORIES.map(({ id, zh, en }) => ({ id, zh, en })));
});

app.get("/api/storage", async (_req, res, next) => {
  try {
    res.json(await getStorageStats());
  } catch (error) {
    next(error);
  }
});

app.get("/api/materials", async (req, res, next) => {
  try {
    const { category = "all", q = "" } = req.query;
    const needle = String(q).trim().toLowerCase();
    const materials = await readMaterials();
    const filtered = materials.filter((material) => {
      const categoryMatch = category === "all" || material.category === category;
      const searchMatch =
        !needle ||
        material.title.toLowerCase().includes(needle) ||
        material.description.toLowerCase().includes(needle) ||
        material.category.toLowerCase().includes(needle);
      return categoryMatch && searchMatch;
    });

    res.json(filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
  } catch (error) {
    next(error);
  }
});

app.post("/api/materials/ingest", async (req, res, next) => {
  try {
    const { url } = req.body ?? {};
    if (!url) {
      return res.status(400).json({ message: "URL is required." });
    }

    const parsedUrl = new URL(url).toString();
    const meta = await fetchPageMeta(parsedUrl);
    const maxImages = meta.category === "poster" ? 10 : 1;
    const images = await downloadImages(meta.imageUrls, parsedUrl, maxImages);
    const linkStatus = await checkUrlStatus(parsedUrl);
    const material = {
      id: crypto.randomUUID(),
      url: parsedUrl,
      title: meta.title,
      description: meta.description,
      category: meta.category,
      images,
      imageCount: images.length,
      originalImageCount: meta.imageUrls.length,
      broken: linkStatus.broken,
      status: linkStatus.status,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const materials = await readMaterials();
    materials.push(material);
    await writeMaterials(materials);
    await enforceStorageLimit(materials);

    res.status(201).json(material);
  } catch (error) {
    next(error);
  }
});

app.patch("/api/materials/:id/category", async (req, res, next) => {
  try {
    const { category } = req.body ?? {};
    if (!CATEGORIES.some((item) => item.id === category)) {
      return res.status(400).json({ message: "Unknown category." });
    }

    const materials = await readMaterials();
    const material = materials.find((item) => item.id === req.params.id);
    if (!material) {
      return res.status(404).json({ message: "Material not found." });
    }

    material.category = category;
    material.updatedAt = new Date().toISOString();
    await writeMaterials(materials);
    res.json(material);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/materials/:id", async (req, res, next) => {
  try {
    const materials = await readMaterials();
    const material = materials.find((item) => item.id === req.params.id);
    if (!material) {
      return res.status(404).json({ message: "Material not found." });
    }

    await deleteMaterialImages(material);
    await writeMaterials(materials.filter((item) => item.id !== material.id));
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/materials/:id/check", async (req, res, next) => {
  try {
    const materials = await readMaterials();
    const material = materials.find((item) => item.id === req.params.id);
    if (!material) {
      return res.status(404).json({ message: "Material not found." });
    }

    const result = await checkUrlStatus(material.url);
    material.status = result.status;
    material.broken = result.broken;
    material.checkedAt = new Date().toISOString();
    if (!material.images?.length) {
      try {
        const meta = await fetchPageMeta(material.url);
        const maxImages = material.category === "poster" ? 10 : 1;
        const images = await downloadImages(meta.imageUrls, material.url, maxImages);
        if (images.length) {
          material.images = images;
          material.imageCount = images.length;
          material.originalImageCount = meta.imageUrls.length;
        }
      } catch {
        // Link checking should still succeed even if preview image extraction is blocked.
      }
    }
    material.updatedAt = new Date().toISOString();
    await writeMaterials(materials);
    res.json(material);
  } catch (error) {
    next(error);
  }
});

const distDir = path.join(rootDir, "dist");
if (process.env.NODE_ENV === "production" || fs.existsSync(path.join(distDir, "index.html"))) {
  app.use(express.static(distDir));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

app.use((error, _req, res, _next) => {
  const status = error instanceof TypeError ? 400 : 500;
  res.status(status).json({ message: error.message || "Unexpected server error." });
});

await ensureStorage();

if (process.env.NODE_ENV !== "test") {
  app.listen(port, () => {
    console.log(`Archive API listening on http://localhost:${port}`);
  });
}

export default app;
