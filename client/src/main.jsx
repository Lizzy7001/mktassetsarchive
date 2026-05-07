import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import heroImage from "./assets/images/hero-archive-room.png";
import "./styles.css";

const categories = [
  { id: "all", zh: "全部", en: "All" },
  { id: "poster", zh: "海报", en: "Poster" },
  { id: "copy", zh: "文稿", en: "Copy" },
  { id: "video", zh: "视频", en: "Video" },
  { id: "ppt", zh: "PPT", en: "PPT" },
  { id: "news", zh: "资讯", en: "News" },
  { id: "knowledge", zh: "干货", en: "Know-how" }
];

const copy = {
  zh: {
    appName: "营销素材馆",
    subtitle: "把全网灵感链接变成可智能管理的个人素材库",
    urlPlaceholder: "粘贴公开 URL，自动识别标题、描述与图片",
    searchPlaceholder: "搜索标题、描述或分类",
    ingest: "归档",
    ingesting: "归档中",
    storage: "存储",
    storageTitle: "本地存储空间",
    storageImages: "已保存的本地图片",
    warning: "空间使用已达到预警阈值",
    empty: "还没有素材，先粘贴一个链接开始归档。",
    noResults: "没有匹配的素材。",
    move: "移动分类",
    open: "打开原链",
    check: "检测",
    delete: "删除",
    broken: "原链接已失效",
    images: "张本地图片",
    saved: "已归档",
    failed: "解析失败，请确认链接可公开访问。",
    search: "搜索",
    close: "关闭",
    imageSource: "来源素材"
  },
  en: {
    appName: "Marketing Archive",
    subtitle: "Turn inspiration links into a personal library you can manage intelligently.",
    urlPlaceholder: "Paste a public URL to extract title, description, and images",
    searchPlaceholder: "Search title, description, or category",
    ingest: "Archive",
    ingesting: "Archiving",
    storage: "Storage",
    storageTitle: "Local Storage",
    storageImages: "Saved Local Images",
    warning: "Storage usage has reached the warning threshold",
    empty: "No materials yet. Paste a link to start archiving.",
    noResults: "No matching materials.",
    move: "Move category",
    open: "Open source",
    check: "Check",
    delete: "Delete",
    broken: "Original link unavailable",
    images: "local images",
    saved: "Archived",
    failed: "Ingest failed. Make sure the link is publicly reachable.",
    search: "Search",
    close: "Close",
    imageSource: "Source material"
  }
};

function formatBytes(bytes) {
  if (!bytes) return "0 MB";
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[unit]}`;
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || "Request failed");
  }
  if (response.status === 204) return null;
  return response.json();
}

function HeroVisual() {
  return (
    <div className="heroVisual" aria-hidden="true">
      <img src={heroImage} alt="" />
    </div>
  );
}

function App() {
  const [lang, setLang] = useState("zh");
  const [page, setPage] = useState(() => (window.location.hash === "#storage" ? "storage" : "home"));
  const [activeCategory, setActiveCategory] = useState("all");
  const [url, setUrl] = useState("");
  const [materials, setMaterials] = useState([]);
  const [allMaterials, setAllMaterials] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [storage, setStorage] = useState({ usedBytes: 0, limitBytes: 0, percent: 0, warning: false });
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const t = copy[lang];

  const localImages = useMemo(
    () =>
      allMaterials.flatMap((material) =>
        (material.images || []).map((image) => ({
          ...image,
          materialTitle: material.title,
          materialUrl: material.url
        }))
      ),
    [allMaterials]
  );

  async function refresh() {
    const params = new URLSearchParams();
    if (activeCategory !== "all") params.set("category", activeCategory);
    const [nextMaterials, nextAllMaterials, nextStorage] = await Promise.all([
      requestJson(`/api/materials?${params.toString()}`),
      requestJson("/api/materials"),
      requestJson("/api/storage")
    ]);
    setMaterials(nextMaterials);
    setAllMaterials(nextAllMaterials);
    setStorage(nextStorage);
  }

  useEffect(() => {
    refresh().catch(() => setError(t.failed));
  }, [activeCategory]);

  useEffect(() => {
    const handleHashChange = () => setPage(window.location.hash === "#storage" ? "storage" : "home");
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const timeout = window.setTimeout(async () => {
      if (!searchTerm.trim()) {
        setSearchResults([]);
        return;
      }
      const params = new URLSearchParams({ q: searchTerm.trim() });
      setSearchResults(await requestJson(`/api/materials?${params.toString()}`));
    }, 160);
    return () => window.clearTimeout(timeout);
  }, [searchOpen, searchTerm]);

  async function handleIngest(event) {
    event.preventDefault();
    if (!url.trim()) return;
    setLoading(true);
    setError("");
    setStatus("");
    try {
      await requestJson("/api/materials/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() })
      });
      setUrl("");
      setStatus(t.saved);
      await refresh();
    } catch {
      setError(t.failed);
    } finally {
      setLoading(false);
    }
  }

  async function updateCategory(id, category) {
    await requestJson(`/api/materials/${id}/category`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category })
    });
    await refresh();
  }

  async function deleteMaterial(id) {
    await requestJson(`/api/materials/${id}`, { method: "DELETE" });
    await refresh();
  }

  async function checkMaterial(id) {
    await requestJson(`/api/materials/${id}/check`, { method: "POST" });
    await refresh();
  }

  function openMaterial(material) {
    window.open(material.url, "_blank", "noopener,noreferrer");
  }

  function showHome(category = activeCategory) {
    setActiveCategory(category);
    window.location.hash = "";
    setPage("home");
  }

  function showStorage() {
    window.location.hash = "storage";
    setPage("storage");
  }

  function renderCard(material, compact = false) {
    return (
      <article
        className={compact ? "card compact" : "card"}
        key={material.id}
        role="link"
        tabIndex={0}
        title={material.url}
        onClick={() => openMaterial(material)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openMaterial(material);
          }
        }}
      >
        <div className="thumb">
          {material.images?.[0] ? <img src={material.images[0].url} alt="" /> : <div className="thumbFallback">ARCHIVE</div>}
          {material.broken && material.checkedAt && <span className="brokenBadge">{t.broken}</span>}
        </div>
        <div className="cardBody">
          <div className="cardMeta">
            <span>{categories.find((item) => item.id === material.category)?.[lang]}</span>
          </div>
          <h3>{material.title}</h3>
          <p>{material.description || material.url}</p>
          <div className="cardActions" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
            <select value={material.category} aria-label={t.move} onChange={(event) => updateCategory(material.id, event.target.value)}>
              {categories
                .filter((category) => category.id !== "all")
                .map((category) => (
                  <option key={category.id} value={category.id}>
                    {category[lang]}
                  </option>
                ))}
            </select>
            <button onClick={() => checkMaterial(material.id)}>{t.check}</button>
            <button className="danger" onClick={() => deleteMaterial(material.id)}>
              {t.delete}
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <main className={`shell ${lang === "zh" ? "langZh" : "langEn"}`}>
      <header className="topbar">
        <button className="brandMark" aria-label={t.appName} onClick={() => showHome("all")}>
          <span>*</span>
        </button>
        <nav className="navPills" aria-label="Categories">
          {categories.map((category) => (
            <button
              className={category.id === activeCategory && page === "home" ? "pill active" : "pill"}
              key={category.id}
              onClick={() => showHome(category.id)}
            >
              {category[lang]}
            </button>
          ))}
        </nav>
        <div className="topActions">
          <button className={page === "storage" ? "textNav active" : "textNav"} onClick={showStorage}>
            {t.storage}
          </button>
          <button className="iconButton" aria-label={t.search} onClick={() => setSearchOpen(true)}>
            <span />
          </button>
          <button className="langSwitch" onClick={() => setLang(lang === "zh" ? "en" : "zh")}>
            {lang === "zh" ? "EN" : "中文"}
          </button>
        </div>
      </header>

      {page === "home" ? (
        <>
          <section className="heroBand">
            <div className="heroCopy">
              <p className="eyebrow">Personal Archive</p>
              <h1 className="flowTitle">
                {lang === "zh" ? (
                  <>
                    <span>营销</span>
                    <span>素材馆</span>
                  </>
                ) : (
                  <span>{t.appName}</span>
                )}
              </h1>
              <p>{t.subtitle}</p>
              <form className="heroInput" onSubmit={handleIngest}>
                <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder={t.urlPlaceholder} />
                <button className="primaryButton" disabled={loading}>
                  {loading ? t.ingesting : t.ingest}
                </button>
              </form>
              {(status || error) && <p className={error ? "notice error" : "notice"}>{error || status}</p>}
            </div>
            <HeroVisual />
          </section>

          <section className="grid" aria-live="polite">
            {materials.length === 0 ? <div className="emptyState">{t.empty}</div> : materials.map((material) => renderCard(material))}
          </section>
        </>
      ) : (
        <section className="storagePage">
          <div className={storage.warning ? "storagePanel warning" : "storagePanel"}>
            <div>
              <span>{t.storageTitle}</span>
              <strong>{storage.percent}%</strong>
            </div>
            <div className="storageTrack">
              <i style={{ width: `${storage.percent}%` }} />
            </div>
            <p>
              {formatBytes(storage.usedBytes)} / {formatBytes(storage.limitBytes)}
            </p>
            {storage.warning && <b>{t.warning}</b>}
          </div>

          <div className="imageLibrary">
            <h2>{t.storageImages}</h2>
            {localImages.length === 0 ? (
              <div className="emptyState">{t.empty}</div>
            ) : (
              <div className="imageGrid">
                {localImages.map((image) => (
                  <a className="imageTile" href={image.url} target="_blank" rel="noreferrer" key={image.filename}>
                    <img src={image.url} alt="" />
                    <span>{image.materialTitle}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {searchOpen && (
        <div className="searchOverlay" role="dialog" aria-modal="true" aria-label={t.search}>
          <button className="overlayScrim" aria-label={t.close} onClick={() => setSearchOpen(false)} />
          <section className="searchModal">
            <div className="searchBox">
              <span />
              <input autoFocus value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder={t.searchPlaceholder} />
              <button onClick={() => setSearchOpen(false)}>{t.close}</button>
            </div>
            <div className="searchResults">
              {!searchTerm.trim() ? (
                <p>{t.searchPlaceholder}</p>
              ) : searchResults.length === 0 ? (
                <p>{t.noResults}</p>
              ) : (
                searchResults.map((material) => renderCard(material, true))
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
