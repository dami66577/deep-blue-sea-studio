(() => {
  "use strict";

  const DRAFT_KEY = "dbs_portfolio_draft_v1";
  const TOKEN_KEY = "dbs_github_token_v1";

  let liveData = null;
  let state = null;
  let editingGameId = null;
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
    const trimmed = url.trim();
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

  /* ---------- Render Portfolio ---------- */
  function renderAll() {
    if (!state) return;
    const { studio, games } = state;

    // Hero
    $("#heroHeadline").textContent = studio.headline || "깊은 상상에서 건져 올린 세계를 만듭니다.";
    $("#heroSubheadline").textContent = studio.subheadline || "";
    const liveGames = games.filter((g) => g.category === "live");
    const devGames = games.filter((g) => g.category === "dev");

    $("#metricLiveCount").textContent = String(liveGames.length);
    $("#metricDevCount").textContent = String(devGames.length);
    $("#metricStudioEn").textContent = (studio.englishName || "DEEP BLUE SEA STUDIO")
      .replace(/\s*STUDIO$/i, "")
      .replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());

    // Grids
    renderGamesGrid("#liveGamesGrid", liveGames, "live");
    renderGamesGrid("#devGamesGrid", devGames, "dev");

    // Studio About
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
      container.innerHTML = `<div class="empty-state">${
        category === "live"
          ? "아직 등록된 웹게임이 없습니다. 상단 '관리'에서 새 게임을 추가할 수 있습니다."
          : "아직 등록된 제작 중 프로젝트가 없습니다."
      }</div>`;
      return;
    }

    container.innerHTML = list
      .map((game) => {
        const badgeClass = game.category === "live" ? "status-badge--live" : "status-badge--dev";
        const coverSrc = resolveCoverSrc(game.cover);
        const metaText = [game.platform, game.year].filter(Boolean).join(" · ");
        const playHref = safeUrl(game.playUrl);
        const secHref = safeUrl(game.secondaryUrl);

        const coverHtml = coverSrc
          ? `<div class="game-card__cover-wrap">
               <img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(game.title)}" class="game-card__cover" loading="lazy" />
             </div>`
          : "";

        const progressHtml =
          game.category === "dev" && typeof game.progress === "number"
            ? `<div class="card-progress">
                 <div class="progress-head">
                   <span>개발 진행도</span>
                   <strong>${game.progress}%</strong>
                 </div>
                 <div class="progress-bar"><div class="progress-bar__fill" style="width:${Math.max(0, Math.min(100, game.progress))}%"></div></div>
               </div>`
            : "";

        const tagsHtml =
          Array.isArray(game.tags) && game.tags.length
            ? `<div class="tag-list">${game.tags
                .map((t) => `<span class="tag">${escapeHtml(t)}</span>`)
                .join("")}</div>`
            : "";

        return `
          <article class="game-card" data-game-id="${escapeHtml(game.id)}">
            ${coverHtml}
            <div class="game-card__body">
              <div class="game-card__top">
                <span class="status-badge ${badgeClass}">${escapeHtml(game.status || (game.category === "live" ? "서비스 중" : "개발 중"))}</span>
                ${metaText ? `<span class="game-card__meta">${escapeHtml(metaText)}</span>` : ""}
              </div>

              <h3 class="game-card__title">${escapeHtml(game.title)}</h3>
              ${game.subtitle ? `<p class="game-card__subtitle">${escapeHtml(game.subtitle)}</p>` : ""}
              <p class="game-card__summary">${escapeHtml(game.summary)}</p>

              ${progressHtml}
              ${tagsHtml}

              <div class="game-card__actions">
                ${
                  playHref
                    ? `<a href="${escapeHtml(playHref)}" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">플레이하기 ↗</a>`
                    : ""
                }
                <button type="button" class="btn ${playHref ? "btn--secondary" : "btn--primary"} btn--sm" data-open-detail="${escapeHtml(game.id)}">자세히 보기</button>
                ${
                  secHref
                    ? `<a href="${escapeHtml(secHref)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">${escapeHtml(game.secondaryLabel || "링크")} ↗</a>`
                    : ""
                }
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  /* ---------- Game Detail Modal ---------- */
  function openGameDetail(gameId) {
    const game = state.games.find((g) => g.id === gameId);
    if (!game) return;

    const coverWrap = $("#gameModal .modal__cover-wrap");
    const coverSrc = resolveCoverSrc(game.cover);
    if (coverSrc) {
      coverWrap.hidden = false;
      $("#modalCover").src = coverSrc;
      $("#modalCover").alt = game.title;
      const badge = $("#modalStatus");
      badge.textContent = game.status || "";
      badge.className = `status-badge ${game.category === "live" ? "status-badge--live" : "status-badge--dev"}`;
    } else {
      coverWrap.hidden = true;
    }

    $("#modalCategory").textContent = game.category === "live" ? "서비스 중인 웹게임" : "제작 중인 게임";
    $("#modalPlatform").textContent = game.platform ? `· ${game.platform}` : "";
    $("#modalYear").textContent = game.year ? `· ${game.year}` : "";
    $("#modalTitle").textContent = game.title;
    $("#modalSubtitle").textContent = game.subtitle || "";
    $("#modalSubtitle").hidden = !game.subtitle;
    $("#modalDescription").textContent = game.description || game.summary || "";

    const progWrap = $("#modalProgressWrap");
    if (game.category === "dev" && typeof game.progress === "number") {
      progWrap.hidden = false;
      $("#modalProgressText").textContent = `${game.progress}%`;
      $("#modalProgressFill").style.width = `${Math.max(0, Math.min(100, game.progress))}%`;
    } else {
      progWrap.hidden = true;
    }

    const hlWrap = $("#modalHighlightsWrap");
    if (Array.isArray(game.highlights) && game.highlights.length) {
      hlWrap.hidden = false;
      $("#modalHighlights").innerHTML = game.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join("");
    } else {
      hlWrap.hidden = true;
    }

    $("#modalTags").innerHTML = (game.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join("");

    const actions = [];
    const playHref = safeUrl(game.playUrl);
    const secHref = safeUrl(game.secondaryUrl);
    if (playHref) {
      actions.push(`<a href="${escapeHtml(playHref)}" target="_blank" rel="noopener noreferrer" class="btn btn--primary">플레이하기 ↗</a>`);
    }
    if (secHref) {
      actions.push(`<a href="${escapeHtml(secHref)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary">${escapeHtml(game.secondaryLabel || "관련 링크")} ↗</a>`);
    }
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

    listEl.innerHTML = state.games
      .map((g, idx) => {
        const catLabel = g.category === "live" ? "웹게임" : "제작 중";
        return `
          <div class="admin-game-item">
            <div class="admin-game-item__info">
              <div class="admin-game-item__title">${escapeHtml(g.title)}</div>
              <div class="admin-game-item__sub">${catLabel} · ${escapeHtml(g.status || "")} ${g.year ? `· ${escapeHtml(g.year)}` : ""}</div>
            </div>
            <div class="admin-game-item__controls">
              <button type="button" class="icon-btn" data-move-game="${idx}" data-dir="-1" title="위로" ${idx === 0 ? "disabled" : ""}>↑</button>
              <button type="button" class="icon-btn" data-move-game="${idx}" data-dir="1" title="아래로" ${idx === state.games.length - 1 ? "disabled" : ""}>↓</button>
              <button type="button" class="btn btn--secondary btn--sm" data-edit-game="${escapeHtml(g.id)}">편집</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function openGameEditor(gameId = null) {
    editingGameId = gameId;
    const form = $("#gameForm");
    const game = gameId
      ? state.games.find((g) => g.id === gameId)
      : {
          id: "",
          category: "live",
          status: "서비스 중",
          title: "",
          subtitle: "",
          platform: "Web",
          year: String(new Date().getFullYear()),
          progress: 50,
          tags: [],
          summary: "",
          description: "",
          highlights: [],
          cover: "",
          playUrl: "",
          secondaryLabel: "",
          secondaryUrl: ""
        };

    $("#gameFormTitle").textContent = gameId ? "게임 편집" : "새 게임 추가";
    $("#deleteGameBtn").hidden = !gameId;

    form.elements.category.value = game.category || "live";
    form.elements.status.value = game.status || "";
    form.elements.title.value = game.title || "";
    form.elements.subtitle.value = game.subtitle || "";
    form.elements.platform.value = game.platform || "";
    form.elements.year.value = game.year || "";
    form.elements.progress.value = typeof game.progress === "number" ? game.progress : 50;
    $("#progressOutput").textContent = form.elements.progress.value;
    form.elements.tags.value = (game.tags || []).join(", ");
    form.elements.summary.value = game.summary || "";
    form.elements.description.value = game.description || "";
    form.elements.highlights.value = (game.highlights || []).join("\n");
    form.elements.cover.value = game.cover || "";
    form.elements.playUrl.value = game.playUrl || "";
    form.elements.secondaryLabel.value = game.secondaryLabel || "";
    form.elements.secondaryUrl.value = game.secondaryUrl || "";
    $("#coverFileInput").value = "";

    updateCoverPreview(game.cover);
    toggleProgressField(form.elements.category.value);

    $("#adminGamesList").hidden = true;
    $("#addGameBtn").hidden = true;
    form.hidden = false;
  }

  function toggleProgressField(category) {
    $("#progressFieldWrap").hidden = category !== "dev";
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
      // 1. Upload any pending local cover images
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

      // 2. Upload portfolio.json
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

    // Open Admin (only visible inside draft banner; hidden triggers below)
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

    // Global delegated clicks (modal close, open detail, admin list buttons)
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

      const editBtn = e.target.closest("[data-edit-game]");
      if (editBtn) {
        openGameEditor(editBtn.dataset.editGame);
        return;
      }

      const moveBtn = e.target.closest("[data-move-game]");
      if (moveBtn) {
        const idx = Number(moveBtn.dataset.moveGame);
        const dir = Number(moveBtn.dataset.dir);
        const target = idx + dir;
        if (target >= 0 && target < state.games.length) {
          const [item] = state.games.splice(idx, 1);
          state.games.splice(target, 0, item);
          saveDraft();
          renderAll();
          renderAdminGamesList();
        }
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
      toggleProgressField(e.target.value);
      if (!editingGameId) {
        gameForm.elements.status.value = e.target.value === "live" ? "서비스 중" : "개발 중";
      }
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
      const payload = {
        id: editingGameId || slugify(f.title.value),
        category,
        status: f.status.value.trim(),
        title: f.title.value.trim(),
        subtitle: f.subtitle.value.trim(),
        platform: f.platform.value.trim(),
        year: f.year.value.trim(),
        progress: category === "dev" ? Number(f.progress.value) : 100,
        tags: f.tags.value
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        cover: f.cover.value.trim(),
        summary: f.summary.value.trim(),
        description: f.description.value.trim(),
        highlights: f.highlights.value
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
        playUrl: f.playUrl.value.trim(),
        secondaryLabel: f.secondaryLabel.value.trim(),
        secondaryUrl: f.secondaryUrl.value.trim()
      };

      if (editingGameId) {
        const idx = state.games.findIndex((g) => g.id === editingGameId);
        if (idx >= 0) state.games[idx] = payload;
      } else {
        // Ensure unique ID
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
      liveData = await res.json();

      const draftRaw = localStorage.getItem(DRAFT_KEY);
      if (draftRaw) {
        try {
          state = JSON.parse(draftRaw);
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
      $("#liveGamesGrid").innerHTML = `<div class="empty-state">포트폴리오 데이터를 불러오지 못했습니다.</div>`;
    }
  }

  init();
})();
