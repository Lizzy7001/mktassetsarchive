export const CATEGORIES = [
  {
    id: "poster",
    zh: "海报",
    en: "Poster",
    keywords: ["海报", "设计", "插画", "视觉", "kv", "单页", "poster", "visual", "illustration", "design", "key visual"]
  },
  {
    id: "copy",
    zh: "文稿",
    en: "Copy",
    keywords: ["文案", "脚本", "推文", "公众号", "软文", "写作", "copy", "script", "article", "newsletter", "writing"]
  },
  {
    id: "video",
    zh: "视频",
    en: "Video",
    keywords: ["视频", "短视频", "tvc", "剪辑", "直播", "片场", "video", "reel", "film", "live", "editing"]
  },
  {
    id: "ppt",
    zh: "PPT",
    en: "PPT",
    keywords: ["ppt", "powerpoint", "deck", "slides", "slide"]
  },
  {
    id: "news",
    zh: "资讯",
    en: "News",
    keywords: ["资讯", "新闻", "快讯", "报道", "行业动态", "news", "media", "press", "update", "trend"]
  },
  {
    id: "knowledge",
    zh: "干货",
    en: "Know-how",
    keywords: ["方法论", "复盘", "报告", "逻辑", "底层", "framework", "report", "strategy", "methodology", "insight"]
  }
];

export function getCategory(id) {
  return CATEGORIES.find((item) => item.id === id) ?? CATEGORIES[CATEGORIES.length - 1];
}

export function categorizeMaterial(title = "", description = "") {
  const haystack = `${title} ${description}`.toLowerCase();

  for (const category of CATEGORIES) {
    if (category.keywords.some((keyword) => haystack.includes(keyword.toLowerCase()))) {
      return category.id;
    }
  }

  return "knowledge";
}
