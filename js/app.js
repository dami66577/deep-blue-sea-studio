(() => {
  "use strict";

  const DRAFT_KEY = "dbs_portfolio_draft_v2";
  const TOKEN_KEY = "dbs_github_token_v1";

  let liveData = null;
  let state = null;
  let editingGameId = null;
  let releaseFilter = "all"; // "all" | "released" | "upcoming"
  let editorLinks = [];
  // Stores pending local image uploads { [repoPath]: { base64, dataUrl } }
  const pendingUploads = new Map();

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  /* ---------- Helpers ---------- */
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    if (!url) return "";
    const trimmed = String(url).trim();
    if (/^(https?:\/\/|mailto:|\/|assets\/)/i.test(trimmed)) return trimmed;
    return "";
  }

  function slugify(str) {
    return (
      String(str || "game")
        .toLowerCase()
        .replace(/[^a-z0-9가-힣]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "game-" + Date.now()
    );
  }

  function formatToday() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}.${m}.${day}`;
  }

  function formatPeriod(openedAt, closedAt) {
    const open = String(openedAt || "").trim();
    const close = String(closedAt || "").trim();
    if (open && close) return `${open} — ${close}`;
    if (open) return `${open} — 종료`;
    if (close) return `— ${close}`;
    return "기간 미기재";
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2800);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function normalizeGame(raw) {
    const g = { ...raw };
    // Migrate legacy v1 categories ("live" -> "web-live", "dev" -> "release")
    if (g.category === "live") {
      g.category = "web-live";
    } else if (g.category === "dev") {
      g.category = "release";
      if (!g.releaseState) g.releaseState = "upcoming";
    }

    if (!["release", "web-live", "web-ended"].includes(g.category)) {
      g.category = "release";
    }

    if (g.category === "release") {
      g.releaseState = g.releaseState === "released" ? "released" : "upcoming";
      if (!g.status || g.status === "개발 중") {
        g.status = g.releaseState === "released" ? "출시" : "출시예정";
      }
    }

    // Normalize links array (migrate legacy secondaryUrl / release playUrl)
    const links = Array.isArray(g.links)
      ? g.links
          .map((item) => ({
            label: String(item?.label || "링크").trim(),
            url: String(item?.url || "").trim(),
            kind: item?.kind || "other"
          }))
          .filter((item) => item.url)
      : [];

    if (g.category === "release" && g.playUrl && !links.some((l) => l.url === g.playUrl)) {
      links.unshift({ label: "플레이하기", url: String(g.playUrl).trim(), kind: "web" });
    }
    if (g.secondaryUrl && !links.some((l) => l.url === g.secondaryUrl)) {
      links.push({
        label: String(g.secondaryLabel || "관련 링크").trim(),
        url: String(g.secondaryUrl).trim(),
        kind: "other"
      });
    }
    g.links = links;
    delete g.secondaryLabel;
    delete g.secondaryUrl;
    if (g.category === "release") delete g.playUrl;

    if (g.category === "web-ended") {
      g.concept = String(g.concept || g.subtitle || g.summary || "").trim();
      g.openedAt = String(g.openedAt || g.year || "").trim();
      g.closedAt = String(g.closedAt || "").trim();
      if (!g.status) g.status = "서비스 종료";
    }

    if (!Array.isArray(g.tags)) g.tags = [];
    if (!Array.isArray(g.highlights)) g.highlights = [];
    if (Array.isArray(g.seriesItems)) {
      g.seriesItems = g.seriesItems
        .map((item) => {
          if (typeof item === "string") return { name: item.trim(), state: "live" };
          return {
            name: String(item?.name || "").trim(),
            state: item?.state === "upcoming" ? "upcoming" : "live"
          };
        })
        .filter((item) => item.name);
    } else {
      g.seriesItems = [];
    }
    return g;
  }

  function parseSeriesInput(rawText) {
    return String(rawText || "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const isUpcoming = /\((?:시즌\s*)?예정\)$/.test(line);
        const name = line.replace(/\s*\((?:시즌\s*)?예정\)$/, "").trim();
        return { name, state: isUpcoming ? "upcoming" : "live" };
      })
      .filter((item) => item.name);
  }

  function formatSeriesInput(items) {
    if (!Array.isArray(items) || !items.length) return "";
    return items
      .map((item) => (item.state === "upcoming" ? `${item.name} (예정)` : item.name))
      .join("\n");
  }

  function renderSeriesChipsHtml(items) {
    if (!Array.isArray(items) || !items.length) return "";
    return items
      .map((item) => {
        const isUpcoming = item.state === "upcoming";
        return `<span class="series-chip ${isUpcoming ? "series-chip--upcoming" : ""}">${escapeHtml(item.name)}${
          isUpcoming ? `<span class="series-chip__note">· 예정</span>` : ""
        }</span>`;
      })
      .join("");
  }

  function hasRatingInfo(rating) {
    return Boolean(
      rating && (String(rating.grade || "").trim() || String(rating.number || "").trim() || String(rating.date || "").trim())
    );
  }

  function renderRatingInnerHtml(rating) {
    if (!hasRatingInfo(rating)) return "";
    const grade = String(rating.grade || "").trim();
    const number = String(rating.number || "").trim();
    const date = String(rating.date || "").trim();
    const detailParts = [];
    if (number) detailParts.push(`등급분류번호 ${number}`);
    if (date) detailParts.push(`분류일자 ${date}`);
    return `
      <div class="rating-strip__top">
        <span class="rating-strip__org">게임물관리위원회 등급분류</span>
        ${grade ? `<span class="rating-strip__grade">${escapeHtml(grade)}</span>` : ""}
      </div>
      ${detailParts.length ? `<div class="rating-strip__detail">${escapeHtml(detailParts.join(" · "))}</div>` : ""}
    `;
  }

  function normalizeData(data) {
    const out = clone(data || {});
    out.studio = out.studio || {};
    out.github = out.github || {
      owner: "dami66577",
      repo: "deep-blue-sea-studio",
      branch: "main",
      dataPath: "data/portfolio.json"
    };
    out.games = Array.isArray(out.games) ? out.games.map(normalizeGame) : [];
    return out;
  }

  function isDraftDirty() {
    if (!liveData || !state) return false;
    return JSON.stringify(liveData) !== JSON.stringify(state) || pendingUploads.size > 0;
  }

  function saveDraft() {
    if (isDraftDirty()) {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(state));
    } else {
      localStorage.removeItem(DRAFT_KEY);
    }
    $("#draftBanner").hidden = !isDraftDirty();
  }

  function resolveCoverSrc(cover) {
    if (!cover) return "";
    if (pendingUploads.has(cover)) {
      return pendingUploads.get(cover).dataUrl;
    }
    return cover;
  }

  function getCategoryLabel(category) {
    if (category === "release") return "정식 출시작";
    if (category === "web-live") return "운영 중인 웹게임";
    return "서비스 종료한 웹게임";
  }

  function getBadgeInfo(game) {
    if (game.category === "release") {
      const isReleased = game.releaseState === "released";
      return {
        className: isReleased ? "status-badge--released" : "status-badge--upcoming",
        text: game.status || (isReleased ? "출시" : "출시예정")
      };
    }
    if (game.category === "web-live") {
      return {
        className: "status-badge--live",
        text: game.status || "서비스 중"
      };
    }
    return {
      className: "status-badge--ended",
      text: game.status || "서비스 종료"
    };
  }

  function collectGameLinks(game) {
    const out = [];
    if (game.category === "web-live" && safeUrl(game.playUrl)) {
      out.push({ label: "플레이하기", url: safeUrl(game.playUrl), kind: "web", primary: true });
    }
    (game.links || []).forEach((link) => {
      const href = safeUrl(link.url);
      if (!href) return;
      if (out.some((item) => item.url === href)) return;
      out.push({
        label: link.label || "바로가기",
        url: href,
        kind: link.kind || "other",
        primary: out.length === 0 && game.category === "release"
      });
    });
    return out;
  }

  /* ---------- Render Portfolio ---------- */
  function renderAll() {
    if (!state) return;
    const { studio, games } = state;

    // Hero
    $("#heroHeadline").textContent = studio.headline || "깊은 상상에서 건져 올린 세계를 만듭니다.";
    $("#heroSubheadline").textContent = studio.subheadline || "";

    const releaseGames = games.filter((g) => g.category === "release");
    const releasedOnly = releaseGames.filter((g) => g.releaseState === "released");
    const upcomingOnly = releaseGames.filter((g) => g.releaseState !== "released");
    const liveWebGames = games.filter((g) => g.category === "web-live");
    const endedWebGames = games.filter((g) => g.category === "web-ended");

    $("#metricReleaseCount").textContent = String(releaseGames.length);
    $("#metricLiveWebCount").textContent = String(liveWebGames.length);
    $("#metricEndedWebCount").textContent = String(endedWebGames.length);

    // Release Filter Counts & Active State
    $("#filterCountAll").textContent = String(releaseGames.length);
    $("#filterCountReleased").textContent = String(releasedOnly.length);
    $("#filterCountUpcoming").textContent = String(upcomingOnly.length);
    $$("[data-release-filter]").forEach((btn) => {
      const active = btn.dataset.releaseFilter === releaseFilter;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    const filteredReleases =
      releaseFilter === "released"
        ? releasedOnly
        : releaseFilter === "upcoming"
          ? upcomingOnly
          : releaseGames;

    // Section 1: Releases & Upcoming
    renderGamesGrid("#releaseGamesGrid", filteredReleases, "release");
    // Section 2: Live Web Games
    renderGamesGrid("#liveWebGamesGrid", liveWebGames, "web-live");
    // Section 3: Ended Web Games Archive
    renderEndedWebGames(endedWebGames);

    // Section 4: Studio About
    $("#aboutTitle").textContent = studio.aboutTitle || "";
    $("#aboutBody").textContent = studio.aboutBody || "";
    $("#studioNameCard").textContent = studio.name || "검푸른바다";
    $("#studioEnCard").textContent = studio.englishName || "DEEP BLUE SEA STUDIO";

    const infoRows = [
      ["상호", studio.name],
      ["대표", studio.representative],
      ["사업자등록번호", studio.businessNumber],
      ["이메일", studio.email]
    ].filter(([, val]) => val && val.trim() !== "");

    $("#studioInfoList").innerHTML = infoRows
      .map(
        ([label, val]) => `
        <div class="info-list__row">
          <dt>${escapeHtml(label)}</dt>
          <dd>${
            label === "이메일"
              ? `<a href="mailto:${escapeHtml(val)}">${escapeHtml(val)}</a>`
              : escapeHtml(val)
          }</dd>
        </div>`
      )
      .join("");

    const linkButtons = [];
    if (safeUrl(studio.githubUrl)) {
      linkButtons.push(
        `<a href="${escapeHtml(safeUrl(studio.githubUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">GitHub ↗</a>`
      );
    }
    if (studio.email) {
      linkButtons.push(
        `<a href="mailto:${escapeHtml(studio.email)}" class="btn btn--secondary btn--sm">이메일 문의</a>`
      );
    }
    if (studio.extraLinkLabel && safeUrl(studio.extraLinkUrl)) {
      linkButtons.push(
        `<a href="${escapeHtml(safeUrl(studio.extraLinkUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">${escapeHtml(studio.extraLinkLabel)} ↗</a>`
      );
    }
    const linksEl = $("#studioLinks");
    linksEl.innerHTML = linkButtons.join("");
    linksEl.hidden = linkButtons.length === 0;

    // Footer
    const bizParts = [
      studio.name ? `상호: ${studio.name}` : "",
      studio.representative ? `대표: ${studio.representative}` : "",
      studio.businessNumber ? `사업자등록번호: ${studio.businessNumber}` : "",
      studio.email ? `문의: ${studio.email}` : ""
    ].filter(Boolean);
    $("#footerBusinessLine").textContent = bizParts.join("  ·  ");
    $("#footerCopyright").textContent = `© ${new Date().getFullYear()} ${studio.copyright || studio.name || "검푸른바다"}. All rights reserved.`;

    $("#draftBanner").hidden = !isDraftDirty();
  }

  function renderGamesGrid(selector, list, category) {
    const container = $(selector);
    if (!list.length) {
      let emptyText = "등록된 작품이 없습니다.";
      if (category === "release") {
        if (releaseFilter === "released") {
          emptyText = "현재 정식 출시된 작품이 아직 등록되지 않았습니다.";
        } else if (releaseFilter === "upcoming") {
          emptyText = "현재 출시예정인 작품이 없습니다.";
        } else {
          emptyText = "아직 등록된 정식 출시작이 없습니다.";
        }
      } else if (category === "web-live") {
        emptyText = "현재 운영 중인 웹게임이 없습니다.";
      }
      container.innerHTML = `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
      return;
    }

    container.innerHTML = list
      .map((game) => {
        const badge = getBadgeInfo(game);
        const coverSrc = resolveCoverSrc(game.cover);
        const dateLabel =
          game.category === "web-live" && game.openedAt
            ? `오픈 ${game.openedAt}`
            : game.year || "";
        const metaText = [game.platform, dateLabel].filter(Boolean).join(" · ");
        const links = collectGameLinks(game);
        const hasPrimaryLink = links.some((l) => l.primary);

        const coverHtml = coverSrc
          ? `<div class="game-card__cover-wrap">
               <img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(game.title)}" class="game-card__cover" loading="lazy" />
             </div>`
          : "";

        const progressHtml =
          game.category === "release" &&
          game.releaseState !== "released" &&
          typeof game.progress === "number" &&
          game.progress > 0
            ? `<div class="card-progress">
                 <div class="progress-head">
                   <span>개발 진행도</span>
                   <strong>${game.progress}%</strong>
                 </div>
                 <div class="progress-bar"><div class="progress-bar__fill" style="width:${Math.max(0, Math.min(100, game.progress))}%"></div></div>
               </div>`
            : "";

        const seriesHtml =
          Array.isArray(game.seriesItems) && game.seriesItems.length
            ? `<div class="series-box">
                 <div class="series-box__label">시리즈 · 시즌 구성</div>
                 <div class="series-chips">${renderSeriesChipsHtml(game.seriesItems)}</div>
               </div>`
            : "";

        const ratingHtml = hasRatingInfo(game.rating)
          ? `<div class="rating-strip">${renderRatingInnerHtml(game.rating)}</div>`
          : "";

        const tagsHtml =
          Array.isArray(game.tags) && game.tags.length
            ? `<div class="tag-list">${game.tags
                .map((t) => `<span class="tag">${escapeHtml(t)}</span>`)
                .join("")}</div>`
            : "";

        const actionButtons = [];
        links.forEach((link) => {
          actionButtons.push(
            `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" class="btn ${link.primary ? "btn--primary" : "btn--secondary"} btn--sm">${escapeHtml(link.label)} ↗</a>`
          );
        });
        actionButtons.push(
          `<button type="button" class="btn ${hasPrimaryLink ? "btn--secondary" : "btn--primary"} btn--sm" data-open-detail="${escapeHtml(game.id)}">자세히 보기</button>`
        );

        return `
          <article class="game-card" data-game-id="${escapeHtml(game.id)}">
            ${coverHtml}
            <div class="game-card__body">
              <div class="game-card__top">
                <span class="status-badge ${badge.className}">${escapeHtml(badge.text)}</span>
                ${metaText ? `<span class="game-card__meta">${escapeHtml(metaText)}</span>` : ""}
              </div>

              <h3 class="game-card__title">${escapeHtml(game.title)}</h3>
              ${game.subtitle ? `<p class="game-card__subtitle">${escapeHtml(game.subtitle)}</p>` : ""}
              ${game.summary ? `<p class="game-card__summary">${escapeHtml(game.summary)}</p>` : ""}

              ${progressHtml}
              ${seriesHtml}
              ${ratingHtml}
              ${tagsHtml}

              <div class="game-card__actions">
                ${actionButtons.join("")}
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderEndedWebGames(list) {
    const container = $("#endedWebGamesList");
    if (!list.length) {
      container.innerHTML = `<div class="empty-state">아직 서비스 종료된 웹게임이 없습니다.</div>`;
      return;
    }

    const rowsHtml = list
      .map((game) => {
        const concept = game.concept || game.subtitle || game.summary || "";
        const period = formatPeriod(game.openedAt, game.closedAt);
        const hasDetail = Boolean(
          game.description ||
            (game.highlights && game.highlights.length) ||
            (game.links && game.links.length) ||
            game.cover
        );

        return `
          <li class="archive-row ${hasDetail ? "archive-row--clickable" : ""}" ${
            hasDetail ? `data-open-detail="${escapeHtml(game.id)}"` : ""
          }>
            <div class="archive-row__title-wrap">
              <span class="archive-row__dot" aria-hidden="true"></span>
              <span class="archive-row__title">${escapeHtml(game.title)}</span>
            </div>
            <p class="archive-row__concept">${escapeHtml(concept)}</p>
            <div class="archive-row__right">
              <span class="archive-row__period">${escapeHtml(period)}</span>
              ${
                hasDetail
                  ? `<button type="button" class="archive-row__detail-btn" data-open-detail="${escapeHtml(game.id)}">기록</button>`
                  : ""
              }
            </div>
          </li>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="archive-card">
        <div class="archive-head" aria-hidden="true">
          <span>제목</span>
          <span>컨셉</span>
          <span class="archive-head__period">오픈일 — 종료일</span>
        </div>
        <ul class="archive-list">
          ${rowsHtml}
        </ul>
      </div>
    `;
  }

  /* ---------- Game Detail Modal ---------- */
  function openGameDetail(gameId) {
    const game = state.games.find((g) => g.id === gameId);
    if (!game) return;

    const badge = getBadgeInfo(game);
    const coverWrap = $("#gameModal .modal__cover-wrap");
    const coverSrc = resolveCoverSrc(game.cover);
    const inlineBadge = $("#modalStatusInline");

    if (coverSrc) {
      coverWrap.hidden = false;
      $("#modalCover").src = coverSrc;
      $("#modalCover").alt = game.title;
      const modalBadge = $("#modalStatus");
      modalBadge.textContent = badge.text;
      modalBadge.className = `status-badge ${badge.className}`;
      inlineBadge.hidden = true;
    } else {
      coverWrap.hidden = true;
      inlineBadge.hidden = false;
      inlineBadge.textContent = badge.text;
      inlineBadge.className = `status-badge ${badge.className}`;
    }

    $("#modalCategory").textContent = getCategoryLabel(game.category);
    $("#modalPlatform").textContent = game.platform ? `· ${game.platform}` : "";
    $("#modalYear").textContent =
      game.category !== "web-ended" && game.year ? `· ${game.year}` : "";
    $("#modalTitle").textContent = game.title;

    const subText = game.category === "web-ended" ? game.concept || game.subtitle : game.subtitle;
    $("#modalSubtitle").textContent = subText || "";
    $("#modalSubtitle").hidden = !subText;

    const periodEl = $("#modalPeriod");
    if (game.category === "web-ended" && (game.openedAt || game.closedAt)) {
      periodEl.textContent = `운영 기간 · ${formatPeriod(game.openedAt, game.closedAt)}`;
      periodEl.hidden = false;
    } else if (game.category === "web-live" && game.openedAt) {
      periodEl.textContent = `오픈일 · ${game.openedAt}`;
      periodEl.hidden = false;
    } else {
      periodEl.hidden = true;
    }

    const descText = game.description || game.summary || "";
    $("#modalDescription").textContent = descText;
    $("#modalDescription").hidden = !descText;

    const progWrap = $("#modalProgressWrap");
    if (
      game.category === "release" &&
      game.releaseState !== "released" &&
      typeof game.progress === "number" &&
      game.progress > 0
    ) {
      progWrap.hidden = false;
      $("#modalProgressText").textContent = `${game.progress}%`;
      $("#modalProgressFill").style.width = `${Math.max(0, Math.min(100, game.progress))}%`;
    } else {
      progWrap.hidden = true;
    }

    const seriesWrap = $("#modalSeriesWrap");
    if (Array.isArray(game.seriesItems) && game.seriesItems.length) {
      seriesWrap.hidden = false;
      $("#modalSeries").innerHTML = renderSeriesChipsHtml(game.seriesItems);
    } else {
      seriesWrap.hidden = true;
    }

    const hlWrap = $("#modalHighlightsWrap");
    if (Array.isArray(game.highlights) && game.highlights.length) {
      hlWrap.hidden = false;
      $("#modalHighlights").innerHTML = game.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join("");
    } else {
      hlWrap.hidden = true;
    }

    const ratingWrap = $("#modalRatingWrap");
    if (hasRatingInfo(game.rating)) {
      ratingWrap.hidden = false;
      $("#modalRating").innerHTML = renderRatingInnerHtml(game.rating);
    } else {
      ratingWrap.hidden = true;
    }

    const tagsEl = $("#modalTags");
    tagsEl.innerHTML = (game.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join("");
    tagsEl.hidden = !game.tags || game.tags.length === 0;

    const actions = [];
    const links = collectGameLinks(game);
    links.forEach((link) => {
      actions.push(
        `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" class="btn ${link.primary ? "btn--primary" : "btn--secondary"}">${escapeHtml(link.label)} ↗</a>`
      );
    });
    actions.push(`<button type="button" class="btn btn--secondary" data-close-modal="gameModal">닫기</button>`);
    $("#modalActions").innerHTML = actions.join("");

    $("#gameModal").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeModal(id) {
    $(`#${id}`).hidden = true;
    if ($("#gameModal").hidden && $("#adminModal").hidden) {
      document.body.style.overflow = "";
    }
  }

  /* ---------- Admin Drawer ---------- */
  function openAdmin(tabName = "games") {
    renderAdminGamesList();
    populateStudioForm();
    populatePublishTab();
    switchAdminTab(tabName);
    $("#adminModal").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function switchAdminTab(tabName) {
    $$(".admin-tab").forEach((btn) => {
      const active = btn.dataset.adminTab === tabName;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    $("#tabGames").hidden = tabName !== "games";
    $("#tabStudio").hidden = tabName !== "studio";
    $("#tabPublish").hidden = tabName !== "publish";
  }

  function renderAdminGamesList() {
    $("#gameForm").hidden = true;
    $("#adminGamesList").hidden = false;
    $("#addGameBtn").hidden = false;

    const listEl = $("#adminGamesList");
    if (!state.games.length) {
      listEl.innerHTML = `<div class="empty-state">등록된 게임이 없습니다. '+ 새 게임 추가'를 눌러 시작하세요.</div>`;
      return;
    }

    const groups = [
      { key: "release", title: "1. 정식 출시작 (Steam · 앱 · 웹)" },
      { key: "web-live", title: "2. 운영 중인 웹게임" },
      { key: "web-ended", title: "3. 서비스 종료한 웹게임" }
    ];

    listEl.innerHTML = groups
      .map((group) => {
        const items = state.games.filter((g) => g.category === group.key);
        const bodyHtml = items.length
          ? items
              .map((g, localIdx) => {
                let subLine = "";
                let quickBtnHtml = "";

                if (g.category === "release") {
                  const isReleased = g.releaseState === "released";
                  subLine = [g.platform, g.year].filter(Boolean).join(" · ") || "플랫폼 미입력";
                  quickBtnHtml = `<button type="button" class="quick-toggle-btn ${
                    isReleased ? "quick-toggle-btn--released" : "quick-toggle-btn--upcoming"
                  }" data-toggle-release="${escapeHtml(g.id)}" title="클릭하여 출시 / 출시예정 전환">${
                    isReleased ? "출시 ⇄ 출시예정" : "출시예정 ⇄ 출시"
                  }</button>`;
                } else if (g.category === "web-live") {
                  subLine = [g.status || "서비스 중", g.openedAt ? `오픈 ${g.openedAt}` : ""]
                    .filter(Boolean)
                    .join(" · ");
                  quickBtnHtml = `<button type="button" class="quick-toggle-btn quick-toggle-btn--end" data-toggle-web-status="${escapeHtml(g.id)}" title="서비스 종료 아카이브로 이동">종료로 이동</button>`;
                } else {
                  subLine = `${formatPeriod(g.openedAt, g.closedAt)}${g.concept ? ` · ${g.concept}` : ""}`;
                  quickBtnHtml = `<button type="button" class="quick-toggle-btn quick-toggle-btn--end" data-toggle-web-status="${escapeHtml(g.id)}" title="운영 중인 웹게임으로 복귀">운영 재개</button>`;
                }

                return `
                  <div class="admin-game-item">
                    <div class="admin-game-item__info">
                      <div class="admin-game-item__title">${escapeHtml(g.title)}</div>
                      <div class="admin-game-item__sub">${escapeHtml(subLine)}</div>
                    </div>
                    <div class="admin-game-item__controls">
                      ${quickBtnHtml}
                      <button type="button" class="icon-btn" data-move-game="${escapeHtml(g.id)}" data-dir="-1" title="위로" ${localIdx === 0 ? "disabled" : ""}>↑</button>
                      <button type="button" class="icon-btn" data-move-game="${escapeHtml(g.id)}" data-dir="1" title="아래로" ${localIdx === items.length - 1 ? "disabled" : ""}>↓</button>
                      <button type="button" class="btn btn--secondary btn--xs" data-edit-game="${escapeHtml(g.id)}">편집</button>
                    </div>
                  </div>
                `;
              })
              .join("")
          : `<div class="link-editor-empty">등록된 작품이 없습니다.</div>`;

        return `
          <div class="admin-group">
            <h4 class="admin-group__title">
              <span>${escapeHtml(group.title)}</span>
              <span>${items.length}</span>
            </h4>
            <div class="admin-group__items">${bodyHtml}</div>
          </div>
        `;
      })
      .join("");
  }

  function renderLinksEditor() {
    const container = $("#linksEditorList");
    if (!editorLinks.length) {
      container.innerHTML = `<div class="link-editor-empty">아래 버튼(+ Steam, + Google Play 등)을 눌러 스토어·플레이 링크를 추가하세요.</div>`;
      return;
    }

    container.innerHTML = editorLinks
      .map(
        (link, idx) => `
        <div class="link-editor-row" data-link-row="${idx}">
          <input type="text" data-link-field="label" value="${escapeHtml(link.label)}" placeholder="버튼 이름 (예: Steam)" />
          <input type="url" data-link-field="url" value="${escapeHtml(link.url)}" placeholder="https://..." />
          <button type="button" class="icon-btn" data-remove-link="${idx}" title="링크 삭제" aria-label="링크 삭제">✕</button>
        </div>`
      )
      .join("");
  }

  function setFormReleaseState(nextState, syncDefaultStatus = false) {
    const form = $("#gameForm");
    const val = nextState === "released" ? "released" : "upcoming";
    form.elements.releaseState.value = val;

    $$("[data-form-release-state]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.formReleaseState === val);
    });

    if (syncDefaultStatus) {
      const curStatus = form.elements.status.value.trim();
      if (!curStatus || curStatus === "출시" || curStatus === "출시예정" || curStatus === "개발 중") {
        form.elements.status.value = val === "released" ? "출시" : "출시예정";
      }
    }

    const isRelease = form.elements.category.value === "release";
    $("#progressFieldWrap").hidden = !(isRelease && val === "upcoming");
  }

  function syncGameFormVisibility() {
    const form = $("#gameForm");
    const category = form.elements.category.value;
    const isRelease = category === "release";
    const isWebLive = category === "web-live";
    const isWebEnded = category === "web-ended";

    $("#releaseStateFieldWrap").hidden = !isRelease;
    $("#conceptFieldWrap").hidden = !isWebEnded;
    $("#openedAtFieldWrap").hidden = !(isWebLive || isWebEnded);
    $("#closedAtFieldWrap").hidden = !isWebEnded;

    $("#openedAtLabel").textContent = isWebEnded ? "오픈일 *" : "오픈일 (선택)";

    $("#statusFieldWrap").hidden = isWebEnded;
    $("#yearFieldWrap").hidden = !isRelease;
    $("#platformFieldWrap").hidden = isWebEnded;
    $("#subtitleFieldWrap").hidden = isWebEnded;
    $("#summaryFieldWrap").hidden = isWebEnded;
    $("#seriesItemsFieldWrap").hidden = isWebEnded;
    $("#tagsFieldWrap").hidden = isWebEnded;
    $("#playUrlFieldWrap").hidden = !isWebLive;
    $("#highlightsFieldWrap").hidden = isWebEnded;
    $("#ratingGradeFieldWrap").hidden = isWebEnded;
    $("#ratingDateFieldWrap").hidden = isWebEnded;
    $("#ratingNumberFieldWrap").hidden = isWebEnded;
    $("#coverPathFieldWrap").hidden = isWebEnded;
    $("#coverUploadFieldWrap").hidden = isWebEnded;

    $("#linksFieldLabel").textContent = isRelease
      ? "스토어 · 플레이 링크 (Steam · 앱스토어 · 웹 등 여러 개 추가 가능)"
      : isWebLive
        ? "추가 링크 (선택 · 개발 기록 / GitHub / 공지 등)"
        : "아카이브 링크 (선택 · 회고 / 기록 페이지 등)";

    // Toggle required flags cleanly
    form.elements.concept.required = isWebEnded;
    form.elements.openedAt.required = isWebEnded;
    form.elements.closedAt.required = isWebEnded;
    form.elements.summary.required = !isWebEnded;

    $("#progressFieldWrap").hidden = !(isRelease && form.elements.releaseState.value === "upcoming");
  }

  function openGameEditor(gameId = null) {
    editingGameId = gameId;
    const form = $("#gameForm");
    const game = gameId
      ? state.games.find((g) => g.id === gameId)
      : {
          id: "",
          category: "release",
          releaseState: "upcoming",
          status: "출시예정",
          title: "",
          subtitle: "",
          concept: "",
          platform: "Steam · PC",
          year: `${new Date().getFullYear()} 예정`,
          openedAt: "",
          closedAt: "",
          progress: 0,
          tags: [],
          summary: "",
          description: "",
          highlights: [],
          cover: "",
          playUrl: "",
          links: []
        };

    $("#gameFormTitle").textContent = gameId ? "게임 편집" : "새 게임 추가";
    $("#deleteGameBtn").hidden = !gameId;

    form.elements.category.value = game.category || "release";
    form.elements.title.value = game.title || "";
    form.elements.concept.value = game.concept || "";
    form.elements.openedAt.value = game.openedAt || "";
    form.elements.closedAt.value = game.closedAt || "";
    form.elements.status.value = game.status || "";
    form.elements.subtitle.value = game.subtitle || "";
    form.elements.platform.value = game.platform || "";
    form.elements.year.value = game.year || "";
    form.elements.progress.value = typeof game.progress === "number" ? game.progress : 0;
    $("#progressOutput").textContent = form.elements.progress.value;
    form.elements.tags.value = (game.tags || []).join(", ");
    form.elements.summary.value = game.summary || "";
    form.elements.seriesItems.value = formatSeriesInput(game.seriesItems || []);
    form.elements.description.value = game.description || "";
    form.elements.highlights.value = (game.highlights || []).join("\n");
    form.elements.ratingGrade.value = (game.rating && game.rating.grade) || "";
    form.elements.ratingNumber.value = (game.rating && game.rating.number) || "";
    form.elements.ratingDate.value = (game.rating && game.rating.date) || "";
    form.elements.cover.value = game.cover || "";
    form.elements.playUrl.value = game.playUrl || "";
    $("#coverFileInput").value = "";

    editorLinks = clone(game.links || []);
    renderLinksEditor();

    setFormReleaseState(game.releaseState || "upcoming", false);
    updateCoverPreview(game.cover);
    syncGameFormVisibility();

    $("#adminGamesList").hidden = true;
    $("#addGameBtn").hidden = true;
    form.hidden = false;
  }

  function updateCoverPreview(cover) {
    const src = resolveCoverSrc(cover);
    if (src) {
      $("#coverPreviewImg").src = src;
      $("#coverPreviewWrap").hidden = false;
    } else {
      $("#coverPreviewWrap").hidden = true;
    }
  }

  function populateStudioForm() {
    const form = $("#studioForm");
    const s = state.studio || {};
    [
      "name",
      "englishName",
      "headline",
      "subheadline",
      "aboutTitle",
      "aboutBody",
      "representative",
      "businessNumber",
      "email",
      "githubUrl",
      "extraLinkLabel",
      "extraLinkUrl"
    ].forEach((key) => {
      if (form.elements[key]) form.elements[key].value = s[key] || "";
    });
  }

  function populatePublishTab() {
    const gh = state.github || {};
    $("#ghOwner").value = gh.owner || "dami66577";
    $("#ghRepo").value = gh.repo || "deep-blue-sea-studio";
    const savedToken = localStorage.getItem(TOKEN_KEY) || "";
    if (savedToken && !$("#ghToken").value) {
      $("#ghToken").value = savedToken;
      $("#ghRememberToken").checked = true;
    }
  }

  /* ---------- GitHub Direct Publish ---------- */
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    return btoa(binary);
  }

  async function githubPutFile({ owner, repo, branch, path, contentBase64, message, token }) {
    const apiBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;

    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    };

    let sha;
    const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, { headers });
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    } else if (getRes.status !== 404) {
      const err = await getRes.json().catch(() => ({}));
      throw new Error(err.message || `파일 조회 실패 (HTTP ${getRes.status})`);
    }

    const body = { message, content: contentBase64, branch };
    if (sha) body.sha = sha;

    const putRes = await fetch(apiBase, {
      method: "PUT",
      headers,
      body: JSON.stringify(body)
    });

    if (!putRes.ok) {
      const err = await putRes.json().catch(() => ({}));
      throw new Error(err.message || `저장 실패 (HTTP ${putRes.status})`);
    }
    return putRes.json();
  }

  async function handlePublishGithub() {
    const statusEl = $("#publishStatus");
    const owner = $("#ghOwner").value.trim();
    const repo = $("#ghRepo").value.trim();
    const token = $("#ghToken").value.trim();
    const branch = (state.github && state.github.branch) || "main";
    const dataPath = (state.github && state.github.dataPath) || "data/portfolio.json";

    statusEl.classList.remove("is-error");

    if (!owner || !repo || !token) {
      statusEl.textContent = "GitHub 소유자, 저장소 이름, Token을 모두 입력해주세요.";
      statusEl.classList.add("is-error");
      return;
    }

    if ($("#ghRememberToken").checked) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }

    const btn = $("#publishGithubBtn");
    btn.disabled = true;
    statusEl.textContent = "GitHub에 업로드하는 중...";

    try {
      for (const [repoPath, fileObj] of pendingUploads.entries()) {
        statusEl.textContent = `이미지 업로드 중: ${repoPath}`;
        await githubPutFile({
          owner,
          repo,
          branch,
          path: repoPath,
          contentBase64: fileObj.base64,
          message: `Add cover image ${repoPath}`,
          token
        });
      }

      state.github = { owner, repo, branch, dataPath };
      statusEl.textContent = "포트폴리오 데이터 저장 중...";
      const jsonText = JSON.stringify(state, null, 2) + "\n";
      await githubPutFile({
        owner,
        repo,
        branch,
        path: dataPath,
        contentBase64: utf8ToBase64(jsonText),
        message: "Update portfolio data via Studio Manager",
        token
      });

      pendingUploads.clear();
      liveData = clone(state);
      saveDraft();
      statusEl.textContent = "완료! GitHub에 저장되었습니다. 약 30초~1분 후 사이트에 자동 반영됩니다.";
      showToast("GitHub에 성공적으로 발행되었습니다.");
    } catch (err) {
      statusEl.textContent = `발행 실패: ${err.message}`;
      statusEl.classList.add("is-error");
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- Event Wiring ---------- */
  function bindEvents() {
    // Mobile menu
    const mobileBtn = $("#mobileMenuBtn");
    const mobileNav = $("#mobileNav");
    mobileBtn.addEventListener("click", () => {
      const open = mobileNav.hidden;
      mobileNav.hidden = !open;
      mobileBtn.setAttribute("aria-expanded", String(open));
    });
    mobileNav.addEventListener("click", (e) => {
      if (e.target.matches("a, button")) {
        mobileNav.hidden = true;
        mobileBtn.setAttribute("aria-expanded", "false");
      }
    });

    // Visitor filter tabs (전체 / 출시 / 출시예정)
    $("#releaseFilterBar").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-release-filter]");
      if (!btn) return;
      releaseFilter = btn.dataset.releaseFilter;
      renderAll();
    });

    // Open Admin from Draft Banner
    const draftOpenBtn = $("#draftOpenAdminBtn");
    if (draftOpenBtn) draftOpenBtn.addEventListener("click", () => openAdmin("games"));

    // Hidden trigger 1: Tap/click footer logo 5 times quickly
    const footerLogo = $(".footer__logo");
    if (footerLogo) {
      let tapCount = 0;
      let tapTimer = null;
      footerLogo.addEventListener("click", () => {
        tapCount += 1;
        clearTimeout(tapTimer);
        if (tapCount >= 5) {
          tapCount = 0;
          openAdmin("games");
        } else {
          tapTimer = setTimeout(() => {
            tapCount = 0;
          }, 1500);
        }
      });
    }

    // Discard draft
    $("#draftDiscardBtn").addEventListener("click", () => {
      if (!confirm("임시 수정사항을 모두 취소하고 원본으로 되돌릴까요?")) return;
      pendingUploads.clear();
      state = clone(liveData);
      saveDraft();
      renderAll();
      showToast("원본 데이터로 복원했습니다.");
    });

    // Global delegated clicks
    document.addEventListener("click", (e) => {
      const closeTarget = e.target.closest("[data-close-modal]");
      if (closeTarget) {
        closeModal(closeTarget.dataset.closeModal);
        return;
      }

      const detailBtn = e.target.closest("[data-open-detail]");
      if (detailBtn) {
        openGameDetail(detailBtn.dataset.openDetail);
        return;
      }

      // 1-click Released <-> Upcoming toggle in Admin list
      const toggleReleaseBtn = e.target.closest("[data-toggle-release]");
      if (toggleReleaseBtn) {
        const game = state.games.find((g) => g.id === toggleReleaseBtn.dataset.toggleRelease);
        if (!game) return;
        const nextState = game.releaseState === "released" ? "upcoming" : "released";
        game.releaseState = nextState;
        if (
          !game.status ||
          game.status === "출시" ||
          game.status === "출시예정" ||
          game.status === "개발 중" ||
          game.status === "비공개 테스트 중"
        ) {
          game.status = nextState === "released" ? "출시" : "출시예정";
        }
        saveDraft();
        renderAll();
        renderAdminGamesList();
        showToast(`'${game.title}' 상태를 ${nextState === "released" ? "'출시'로" : "'출시예정'으로"} 변경했습니다.`);
        return;
      }

      // 1-click Live <-> Ended toggle for Webgames in Admin list
      const toggleWebBtn = e.target.closest("[data-toggle-web-status]");
      if (toggleWebBtn) {
        const game = state.games.find((g) => g.id === toggleWebBtn.dataset.toggleWebStatus);
        if (!game) return;
        if (game.category === "web-live") {
          game.category = "web-ended";
          game.status = "서비스 종료";
          if (!game.concept) game.concept = game.subtitle || game.summary || "";
          if (!game.openedAt) game.openedAt = game.year || formatToday();
          if (!game.closedAt) game.closedAt = formatToday();
          showToast(`'${game.title}'을(를) 서비스 종료 아카이브로 이동했습니다.`);
        } else {
          game.category = "web-live";
          game.status = "서비스 중";
          if (!game.summary && game.concept) game.summary = game.concept;
          showToast(`'${game.title}'을(를) 운영 중인 웹게임으로 복귀시켰습니다.`);
        }
        saveDraft();
        renderAll();
        renderAdminGamesList();
        return;
      }

      const editBtn = e.target.closest("[data-edit-game]");
      if (editBtn) {
        openGameEditor(editBtn.dataset.editGame);
        return;
      }

      // Reorder within same category
      const moveBtn = e.target.closest("[data-move-game]");
      if (moveBtn) {
        const id = moveBtn.dataset.moveGame;
        const dir = Number(moveBtn.dataset.dir);
        const currentIdx = state.games.findIndex((g) => g.id === id);
        if (currentIdx < 0) return;
        const cat = state.games[currentIdx].category;
        const sameCatIndices = state.games
          .map((g, i) => (g.category === cat ? i : -1))
          .filter((i) => i >= 0);
        const pos = sameCatIndices.indexOf(currentIdx);
        const targetPos = pos + dir;
        if (targetPos < 0 || targetPos >= sameCatIndices.length) return;
        const targetIdx = sameCatIndices[targetPos];
        const temp = state.games[currentIdx];
        state.games[currentIdx] = state.games[targetIdx];
        state.games[targetIdx] = temp;
        saveDraft();
        renderAll();
        renderAdminGamesList();
        return;
      }

      // Form: Release state 2-button switch
      const formStateBtn = e.target.closest("[data-form-release-state]");
      if (formStateBtn) {
        setFormReleaseState(formStateBtn.dataset.formReleaseState, true);
        return;
      }

      // Form: Platform preset chips
      const platformPreset = e.target.closest("[data-platform-preset]");
      if (platformPreset) {
        $("#gameForm").elements.platform.value = platformPreset.dataset.platformPreset;
        return;
      }

      // Form: Add store/platform link preset
      const addLinkBtn = e.target.closest("[data-add-link-preset]");
      if (addLinkBtn) {
        editorLinks.push({
          label: addLinkBtn.dataset.addLinkPreset,
          url: "",
          kind: addLinkBtn.dataset.addLinkKind || "other"
        });
        renderLinksEditor();
        const rows = $$("#linksEditorList .link-editor-row");
        const lastRow = rows[rows.length - 1];
        if (lastRow) {
          const urlInput = lastRow.querySelector('[data-link-field="url"]');
          if (urlInput) urlInput.focus();
        }
        return;
      }

      // Form: Remove link row
      const removeLinkBtn = e.target.closest("[data-remove-link]");
      if (removeLinkBtn) {
        const idx = Number(removeLinkBtn.dataset.removeLink);
        editorLinks.splice(idx, 1);
        renderLinksEditor();
      }
    });

    // Sync link row edits into editorLinks
    $("#linksEditorList").addEventListener("input", (e) => {
      const row = e.target.closest("[data-link-row]");
      if (!row) return;
      const idx = Number(row.dataset.linkRow);
      const field = e.target.dataset.linkField;
      if (editorLinks[idx] && field) {
        editorLinks[idx][field] = e.target.value;
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("#gameModal").hidden) closeModal("gameModal");
        else if (!$("#adminModal").hidden) closeModal("adminModal");
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        if ($("#adminModal").hidden) openAdmin("games");
        else closeModal("adminModal");
      }
    });

    // Admin tabs
    $$(".admin-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchAdminTab(btn.dataset.adminTab));
    });

    // Add game
    $("#addGameBtn").addEventListener("click", () => openGameEditor(null));

    // Cancel game editor
    ["#cancelGameFormBtn", "#cancelGameFormBtn2"].forEach((sel) => {
      $(sel).addEventListener("click", () => renderAdminGamesList());
    });

    // Category change & progress slider
    const gameForm = $("#gameForm");
    gameForm.elements.category.addEventListener("change", (e) => {
      const cat = e.target.value;
      if (!editingGameId) {
        if (cat === "release") {
          setFormReleaseState("upcoming", false);
          gameForm.elements.status.value = "출시예정";
          if (!gameForm.elements.platform.value || gameForm.elements.platform.value === "Web") {
            gameForm.elements.platform.value = "Steam · PC";
          }
        } else if (cat === "web-live") {
          gameForm.elements.status.value = "서비스 중";
          gameForm.elements.platform.value = "Web · Mobile Web";
        } else if (cat === "web-ended") {
          gameForm.elements.status.value = "서비스 종료";
          if (!gameForm.elements.closedAt.value) {
            gameForm.elements.closedAt.value = formatToday();
          }
        }
        if (editorLinks.some((l) => !String(l.url || "").trim())) {
          editorLinks = editorLinks.filter((l) => String(l.url || "").trim());
          renderLinksEditor();
        }
      }
      syncGameFormVisibility();
    });

    gameForm.elements.progress.addEventListener("input", (e) => {
      $("#progressOutput").textContent = e.target.value;
    });

    gameForm.elements.cover.addEventListener("input", (e) => {
      updateCoverPreview(e.target.value.trim());
    });

    // Local image file upload
    $("#coverFileInput").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 4 * 1024 * 1024) {
        showToast("이미지는 4MB 이하로 선택해주세요.");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const base64 = dataUrl.split(",")[1] || "";
        const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
        const baseName = slugify(gameForm.elements.title.value || file.name.replace(/\.[^.]+$/, ""));
        const repoPath = `assets/covers/${baseName}-${Date.now().toString(36)}.${ext}`;
        pendingUploads.set(repoPath, { base64, dataUrl });
        gameForm.elements.cover.value = repoPath;
        updateCoverPreview(repoPath);
        showToast("이미지가 미리보기에 연결되었습니다.");
      };
      reader.readAsDataURL(file);
    });

    // Save Game form
    gameForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = gameForm.elements;
      const category = f.category.value;
      const cleanedLinks = editorLinks
        .map((l) => ({
          label: String(l.label || "바로가기").trim(),
          url: String(l.url || "").trim(),
          kind: l.kind || "other"
        }))
        .filter((l) => l.url);

      const base = {
        id: editingGameId || slugify(f.title.value),
        category,
        title: f.title.value.trim(),
        description: f.description.value.trim(),
        links: cleanedLinks
      };

      const ratingPayload = {
        grade: f.ratingGrade.value.trim(),
        number: f.ratingNumber.value.trim(),
        date: f.ratingDate.value.trim()
      };
      const hasRating = Boolean(ratingPayload.grade || ratingPayload.number || ratingPayload.date);

      let payload;
      if (category === "release") {
        const relState = f.releaseState.value === "released" ? "released" : "upcoming";
        payload = {
          ...base,
          releaseState: relState,
          status: f.status.value.trim() || (relState === "released" ? "출시" : "출시예정"),
          subtitle: f.subtitle.value.trim(),
          platform: f.platform.value.trim(),
          year: f.year.value.trim(),
          progress: relState === "upcoming" ? Number(f.progress.value) : 100,
          tags: f.tags.value
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          cover: f.cover.value.trim(),
          summary: f.summary.value.trim(),
          seriesItems: parseSeriesInput(f.seriesItems.value),
          highlights: f.highlights.value
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
        };
        if (hasRating) payload.rating = ratingPayload;
      } else if (category === "web-live") {
        payload = {
          ...base,
          status: f.status.value.trim() || "서비스 중",
          subtitle: f.subtitle.value.trim(),
          platform: f.platform.value.trim() || "Web",
          openedAt: f.openedAt.value.trim(),
          year: f.openedAt.value.trim().slice(0, 4) || String(new Date().getFullYear()),
          tags: f.tags.value
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          cover: f.cover.value.trim(),
          summary: f.summary.value.trim(),
          seriesItems: parseSeriesInput(f.seriesItems.value),
          highlights: f.highlights.value
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean),
          playUrl: f.playUrl.value.trim()
        };
        if (hasRating) payload.rating = ratingPayload;
      } else {
        payload = {
          ...base,
          status: "서비스 종료",
          concept: f.concept.value.trim(),
          openedAt: f.openedAt.value.trim(),
          closedAt: f.closedAt.value.trim()
        };
      }

      if (editingGameId) {
        const idx = state.games.findIndex((g) => g.id === editingGameId);
        if (idx >= 0) state.games[idx] = payload;
      } else {
        if (state.games.some((g) => g.id === payload.id)) {
          payload.id = `${payload.id}-${Date.now().toString(36)}`;
        }
        state.games.unshift(payload);
      }

      saveDraft();
      renderAll();
      renderAdminGamesList();
      showToast("미리보기에 반영되었습니다. '저장 · 발행' 탭에서 배포하세요.");
    });

    // Delete game
    $("#deleteGameBtn").addEventListener("click", () => {
      if (!editingGameId) return;
      if (!confirm("이 게임을 목록에서 삭제할까요?")) return;
      state.games = state.games.filter((g) => g.id !== editingGameId);
      saveDraft();
      renderAll();
      renderAdminGamesList();
      showToast("게임이 삭제되었습니다.");
    });

    // Save Studio form
    $("#studioForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = e.target.elements;
      [
        "name",
        "englishName",
        "headline",
        "subheadline",
        "aboutTitle",
        "aboutBody",
        "representative",
        "businessNumber",
        "email",
        "githubUrl",
        "extraLinkLabel",
        "extraLinkUrl"
      ].forEach((key) => {
        state.studio[key] = f[key].value.trim();
      });
      saveDraft();
      renderAll();
      showToast("스튜디오 정보가 미리보기에 반영되었습니다.");
    });

    // Publish / Export buttons
    $("#publishGithubBtn").addEventListener("click", handlePublishGithub);

    $("#copyJsonBtn").addEventListener("click", async () => {
      const jsonText = JSON.stringify(state, null, 2);
      try {
        await navigator.clipboard.writeText(jsonText);
        showToast("portfolio.json 내용을 클립보드에 복사했습니다.");
      } catch {
        showToast("복사에 실패했습니다. 다운로드를 이용해주세요.");
      }
    });

    $("#downloadJsonBtn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2) + "\n"], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "portfolio.json";
      a.click();
      URL.revokeObjectURL(url);
      showToast("portfolio.json을 다운로드했습니다.");
    });

    $("#resetLiveBtn").addEventListener("click", () => {
      if (!confirm("브라우저의 임시 수정사항을 초기화하고 현재 공개된 버전으로 되돌릴까요?")) return;
      pendingUploads.clear();
      state = clone(liveData);
      saveDraft();
      renderAll();
      renderAdminGamesList();
      populateStudioForm();
      showToast("원본 데이터로 초기화했습니다.");
    });
  }

  /* ---------- Init ---------- */
  async function init() {
    bindEvents();
    try {
      const res = await fetch(`data/portfolio.json?v=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load portfolio.json");
      liveData = normalizeData(await res.json());

      const draftRaw = localStorage.getItem(DRAFT_KEY);
      if (draftRaw) {
        try {
          state = normalizeData(JSON.parse(draftRaw));
        } catch {
          state = clone(liveData);
        }
      } else {
        state = clone(liveData);
      }

      renderAll();

      // Hidden trigger 2: URL ?admin or #admin
      const params = new URLSearchParams(window.location.search);
      if (params.has("admin") || window.location.hash === "#admin") {
        openAdmin("games");
      }
    } catch (err) {
      console.error(err);
      $("#releaseGamesGrid").innerHTML = `<div class="empty-state">포트폴리오 데이터를 불러오지 못했습니다.</div>`;
    }
  }

  init();
})();
