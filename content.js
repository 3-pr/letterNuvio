/**
 * LetterNuvio — Content Script v1.0
 * Injects a "Watch on Nuvio" button on Letterboxd film pages.
 */

(() => {
  "use strict";

  const BUTTON_ID = "letternuvio-watch-btn";
  const CONTAINER_ID = "letternuvio-container";
  // Nuvio uses TMDB IDs mostly, Stremio uses Cinemeta (IMDb/TMDB)
  const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

  // ─── URL & Page Helpers ────────────────────────────────────────────

  function getFilmSlug() {
    const match = window.location.pathname.match(/\/film\/([^\/]+)/);
    return match ? match[1] : null;
  }

  function isFilmPage() {
    return /\/film\//.test(window.location.pathname);
  }

  // ─── Film Metadata Extraction ──────────────────────────────────────

  function getFilmTitle() {
    const reviewTitle = document.querySelector("h2.primaryname a, h2.headline-2 a, h2.primaryname");
    if (reviewTitle) {
      const text = reviewTitle.textContent.trim();
      if (text && !/[\u2605\u2606\u00BD]/.test(text)) return text;
    }

    const directTitle = document.querySelector("h1.headline-1.primaryname .name, h1.headline-1 .name, h1.headline-1");
    if (directTitle) {
      const text = directTitle.textContent.trim();
      if (text && !/[\u2605\u2606\u00BD]/.test(text)) return text;
    }

    const selectors = [
      ".film-title-wrapper h1",
      "h2.headline-2",
      "h1.headline-2 a",
      "h1.headline-2"
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        const text = el.textContent.trim();
        if (text && !/[\u2605\u2606\u00BD]/.test(text)) return text;
      }
    }

    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        if (data.name) return data.name;
      } catch (_) {}
    }

    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      let title = ogTitle.content;
      title = title.replace(/\s+directed by\s+.*/i, "");
      title = title.replace(/\s*\(\d{4}\)\s*$/, "");
      return title.trim();
    }

    return null;
  }

  function getFilmYear() {
    const yearLink = document.querySelector(
      'a[href*="/films/year/"], .film-title-wrapper small a, small.number a'
    );
    if (yearLink) {
      const match = yearLink.textContent.match(/(\d{4})/);
      if (match) return match[1];
    }

    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        if (data.datePublished) {
          const match = data.datePublished.match(/(\d{4})/);
          if (match) return match[1];
        }
      } catch (_) {}
    }

    const titleMatch = document.title.match(/\((\d{4})\)/);
    if (titleMatch) return titleMatch[1];

    return null;
  }

  function getPosterUrl() {
    const selectors = [
      "#js-poster-col .film-poster img",
      ".film-poster img",
      'img[alt^="Poster for"]',
      ".poster img"
    ];

    for (const selector of selectors) {
      const imgs = document.querySelectorAll(selector);
      for (const img of imgs) {
        const url = img.src || img.getAttribute("data-src") || (img.srcset ? img.srcset.split(" ")[0] : null);
        if (url && !url.includes("placeholder") && !url.includes("empty-poster") && url.length > 10) {
          return url;
        }
      }
    }
    return "";
  }

  // ─── ID Extraction ────────────────────────────────────────────

  function findImdbInDom(root) {
    const links = root.querySelectorAll('a[href*="imdb.com"]');
    for (const link of links) {
      const match = link.href.match(/(tt\d+)/);
      if (match) return match[1];
    }
    return null;
  }

  async function extractImdbId(contentType) {
    const slug = getFilmSlug();
    const title = getFilmTitle();
    const year = getFilmYear();

    let id = findImdbInDom(document);
    if (id) return id;

    // Fallback to Cinemeta for IMDb ID
    if (title) {
        try {
            const query = encodeURIComponent(title);
            const res = await fetch(`${CINEMETA_BASE}/catalog/${contentType}/top/search=${query}.json`);
            const data = await res.json();
            if (data.metas && data.metas.length > 0) {
                const match = year ? data.metas.find(m => m.releaseInfo === year) : data.metas[0];
                return match ? (match.imdb_id || match.id) : data.metas[0].id;
            }
        } catch(e) {}
    }

    return null;
  }

  function detectContentType() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        const type = data["@type"];
        if (type === "TVSeries" || type === "TVMiniSeries") return "series";
      } catch (_) {}
    }
    return "movie";
  }

  // ─── SVG Assets ──────────────────────────────────────────────────

  const NUVIO_LOGO_SVG = `<svg class="ln-logo" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
    <circle cx="16" cy="16" r="14" fill="currentColor" opacity="0.2"/>
    <path fill="currentColor" d="M11 10l12 6-12 6V10z"/>
  </svg>`;

  const PLUS_ICON = `<svg class="ln-icon-stroke" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`;

  // ─── Widget Creation ──────────────────────────────────────────────

  function createButtonElement() {
    const container = document.createElement("div");
    container.id = CONTAINER_ID;

    const header = document.createElement("div");
    header.className = "ln-header";
    header.innerHTML = `
      ${NUVIO_LOGO_SVG}
      <span class="ln-status" id="ln-status">Finding on Nuvio...</span>
    `;

    const body = document.createElement("div");
    body.className = "ln-body";

    const btnLibrary = document.createElement("button");
    btnLibrary.id = BUTTON_ID + "-library";
    btnLibrary.className = "ln-btn ln-btn-library ln-loading";
    btnLibrary.type = "button";
    btnLibrary.innerHTML = `${PLUS_ICON}<span id="ln-library-label">Add to Nuvio Library</span>`;

    body.appendChild(btnLibrary);
    container.appendChild(header);
    container.appendChild(body);
    return container;
  }

  function findInjectionPoint() {
    const selectors = [
      { sel: "section.watch-panel", pos: "afterend" },
      { sel: "ul.js-actions-panel", pos: "beforebegin" },
      { sel: ".film-header-lockup", pos: "afterend" },
    ];
    for (const { sel, pos } of selectors) {
      const el = document.querySelector(sel);
      if (el) return { element: el, position: pos };
    }
    return null;
  }

  async function injectButton() {
    if (document.getElementById(CONTAINER_ID)) return;
    if (!isFilmPage()) return;

    const injection = findInjectionPoint();
    if (!injection) return;

    const contentType = detectContentType();
    const container = createButtonElement();
    injection.element.insertAdjacentElement(injection.position, container);

    const btnLibrary = document.getElementById(BUTTON_ID + "-library");
    const statusEl = document.getElementById("ln-status");
    const labelEl = document.getElementById("ln-library-label");

    try {
      const imdbId = await extractImdbId(contentType);
      btnLibrary.classList.remove("ln-loading");

      if (imdbId) {
        statusEl.textContent = "Ready";
        btnLibrary.addEventListener("click", async () => {
          btnLibrary.classList.add("ln-loading");
          labelEl.textContent = "Adding...";

          const response = await chrome.runtime.sendMessage({
            action: "addToNuvio",
            item: {
              id: imdbId,
              type: contentType,
              name: getFilmTitle(),
              year: getFilmYear(),
              poster: getPosterUrl(),
              added_at: Date.now()
            }
          });

          btnLibrary.classList.remove("ln-loading");
          if (response.success) {
            btnLibrary.classList.add("ln-success");
            labelEl.textContent = "Added to Nuvio!";
          } else {
            btnLibrary.classList.add("ln-error");
            if (response.error === "unauthorized") {
              labelEl.textContent = "Login Required";
            } else {
              labelEl.textContent = response.error || "Failed to add";
            }
          }
        });
      } else {
        statusEl.textContent = "Not found";
        btnLibrary.classList.add("ln-disabled");
      }
    } catch (err) {
      statusEl.textContent = "Error";
      btnLibrary.classList.add("ln-disabled");
    }
  }

  const observer = new MutationObserver(() => {
    if (isFilmPage() && !document.getElementById(CONTAINER_ID)) {
      injectButton();
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
  injectButton();
})();
