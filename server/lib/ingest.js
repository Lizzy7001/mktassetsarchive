import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import * as cheerio from "cheerio";
import { categorizeMaterial } from "./categories.js";
import { uploadsDir } from "./storage.js";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

function absoluteUrl(value, baseUrl) {
  if (!value || value.startsWith("data:")) return null;
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return null;
  }
}

function extensionFrom(contentType = "", imageUrl = "") {
  const cleanUrl = imageUrl.split("?")[0].toLowerCase();
  if (contentType.includes("png") || cleanUrl.endsWith(".png")) return ".png";
  if (contentType.includes("webp") || cleanUrl.endsWith(".webp")) return ".webp";
  if (contentType.includes("gif") || cleanUrl.endsWith(".gif")) return ".gif";
  if (contentType.includes("svg") || cleanUrl.endsWith(".svg")) return ".svg";
  return ".jpg";
}

function decodeHtml(value = "") {
  return value
    .replaceAll("\\u002F", "/")
    .replaceAll("\\u003A", ":")
    .replaceAll("\\u003F", "?")
    .replaceAll("\\u0026", "&")
    .replaceAll("\\u003D", "=")
    .replaceAll("\\/", "/")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#34;", '"');
}

function addImageCandidate(candidates, value, baseUrl) {
  const decoded = decodeHtml(String(value || "").trim());
  const imageUrl = absoluteUrl(decoded, baseUrl);
  if (imageUrl) candidates.push(imageUrl);
}

function addSrcsetCandidates(candidates, value, baseUrl) {
  for (const part of String(value || "").split(",")) {
    addImageCandidate(candidates, part.trim().split(/\s+/)[0], baseUrl);
  }
}

function collectJsonImages(value, candidates, baseUrl) {
  if (!value) return;
  if (typeof value === "string") {
    addImageCandidate(candidates, value, baseUrl);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectJsonImages(item, candidates, baseUrl));
    return;
  }
  if (typeof value !== "object") return;

  for (const key of [
    "image",
    "images",
    "imageList",
    "thumbnail",
    "thumbnailUrl",
    "poster",
    "urlDefault",
    "urlPre",
    "urlSizeLarge",
    "urlSizeMedium",
    "urlSizeSmall"
  ]) {
    if (key in value) collectJsonImages(value[key], candidates, baseUrl);
  }
  for (const key of ["url", "contentUrl"]) {
    if (key in value && typeof value[key] === "string" && looksLikeImageUrl(value[key])) {
      addImageCandidate(candidates, value[key], baseUrl);
    }
  }
  if (value["@graph"]) collectJsonImages(value["@graph"], candidates, baseUrl);
}

function looksLikeImageUrl(value) {
  const lower = value.toLowerCase();
  return (
    /\.(jpe?g|png|webp|gif|svg)(\?|$)/.test(lower) ||
    /(qpic|xhscdn|douyinpic|byteimg|pstatp|sinaimg|wbimg|image|img)/.test(lower)
  );
}

function collectInlineImageUrls(html, candidates, baseUrl) {
  const normalizedHtml = decodeHtml(html);
  const urlPattern = /(?:https?:)?\/\/[^"' <>)\\]+/gi;
  for (const match of normalizedHtml.matchAll(urlPattern)) {
    const value = match[0];
    if (looksLikeImageUrl(value)) addImageCandidate(candidates, value, baseUrl);
  }
}

export async function fetchPageMeta(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml"
    }
  });

  if (!response.ok) {
    throw new Error(`The page returned HTTP ${response.status}.`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);
  const title = $("meta[property='og:title']").attr("content") || $("title").first().text() || url;
  const description =
    $("meta[name='description']").attr("content") ||
    $("meta[property='og:description']").attr("content") ||
    "";

  const imageCandidates = [];

  $("meta").each((_, element) => {
    const key = [$(element).attr("property"), $(element).attr("name"), $(element).attr("itemprop")]
      .filter(Boolean)
      .join(":")
      .toLowerCase();
    if (/(^|:)(og:image|twitter:image|image|thumbnail|thumbnailurl|poster)(:|$)/.test(key)) {
      addImageCandidate(imageCandidates, $(element).attr("content"), url);
    }
  });

  $("link[rel~='image_src'], link[rel~='preload'][as='image']").each((_, element) => {
    addImageCandidate(imageCandidates, $(element).attr("href"), url);
    addSrcsetCandidates(imageCandidates, $(element).attr("imagesrcset"), url);
  });

  $("img, source, video").each((_, element) => {
    for (const attribute of ["src", "data-src", "data-original", "data-lazy-src", "data-url", "data-image", "poster"]) {
      addImageCandidate(imageCandidates, $(element).attr(attribute), url);
    }
    addSrcsetCandidates(imageCandidates, $(element).attr("srcset"), url);
    addSrcsetCandidates(imageCandidates, $(element).attr("data-srcset"), url);
  });

  $("script[type='application/ld+json']").each((_, element) => {
    try {
      collectJsonImages(JSON.parse($(element).text()), imageCandidates, url);
    } catch {
      // Ignore malformed structured data; inline URL scanning below is the fallback.
    }
  });

  collectInlineImageUrls(html, imageCandidates, url);

  const uniqueImages = [...new Set(imageCandidates)];

  return {
    title: title.trim(),
    description: description.trim(),
    category: categorizeMaterial(title, description),
    imageUrls: uniqueImages
  };
}

export async function downloadImages(imageUrls, sourceUrl, maxImages) {
  const selected = imageUrls.slice(0, maxImages);
  const images = [];

  for (const imageUrl of selected) {
    try {
      const response = await fetch(imageUrl, {
        headers: {
          "User-Agent": USER_AGENT,
          Referer: sourceUrl,
          Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8"
        }
      });

      if (!response.ok) continue;

      const contentType = response.headers.get("content-type") || "";
      if (contentType && !contentType.toLowerCase().startsWith("image/")) continue;
      const buffer = Buffer.from(await response.arrayBuffer());
      const filename = `${Date.now()}-${crypto.randomUUID()}${extensionFrom(contentType, imageUrl)}`;
      await fs.writeFile(path.join(uploadsDir, filename), buffer);
      images.push({
        filename,
        url: `/media/${filename}`,
        sourceUrl: imageUrl,
        size: buffer.byteLength
      });
    } catch {
      // Keep ingest resilient when an image has anti-hotlinking or times out.
    }
  }

  return images;
}

export async function checkUrlStatus(url) {
  let headStatus = 0;
  try {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      headers: { "User-Agent": USER_AGENT }
    });

    headStatus = response.status;
    if (response.ok) {
      return {
        status: response.status,
        broken: false
      };
    }
  } catch {
    // Some content platforms reject HEAD even when the page opens normally.
  }

  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,*/*;q=0.8"
      }
    });

    return {
      status: response.status,
      broken: response.status === 404 || response.status === 410 || response.status >= 500
    };
  } catch {
    return {
      status: headStatus,
      broken: true
    };
  }
}
