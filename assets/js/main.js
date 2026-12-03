(() => {
  "use strict";

  const EASE_OUT_EXPO = "cubic-bezier(0.22, 1, 0.36, 1)"; // Exact Y = [0.22, 1, 0.36, 1] from module 391186

  // Compute exact damped harmonic oscillator spring curve matching Framer Motion:
  // type: "spring", stiffness: 210, damping: 13, mass: 1
  function buildSpringEasing(stiffness = 210, damping = 13, mass = 1, samples = 48) {
    const w0 = Math.sqrt(stiffness / mass);
    const zeta = damping / (2 * Math.sqrt(stiffness * mass));
    const wd = w0 * Math.sqrt(Math.max(0.0001, 1 - zeta * zeta));
    const durationSec = 0.95;
    const pts = [];
    for (let i = 0; i <= samples; i++) {
      const t = (i / samples) * durationSec;
      let val;
      if (i === 0) {
        val = 0;
      } else if (i === samples) {
        val = 1;
      } else {
        const decay = Math.exp(-zeta * w0 * t);
        val = 1 - decay * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
      }
      pts.push(val.toFixed(4));
    }
    return {
      durationMs: Math.round(durationSec * 1000),
      easing: `linear(${pts.join(",")})`,
    };
  }

  const SPRING_PIN = buildSpringEasing(210, 13, 1);

  // Track active IntersectionObservers so SPA navigation cleans them up cleanly
  let activeObservers = [];
  function cleanupObservers() {
    activeObservers.forEach((io) => io.disconnect());
    activeObservers = [];
  }

  // 0. Exact continuous Float animations (i.n) + subtle page transition
  function injectMotionStyles() {
    if (document.getElementById("ca-motion-styles")) return;
    const style = document.createElement("style");
    style.id = "ca-motion-styles";
    style.textContent = `
      @keyframes ca-float-left {
        0%, 100% { transform: translateY(0px) rotate(-4deg); }
        50% { transform: translateY(-8px) rotate(4deg); }
      }
      @keyframes ca-float-right {
        0%, 100% { transform: translateY(0px) rotate(-4deg); }
        50% { transform: translateY(-7px) rotate(4deg); }
      }
      .ca-float {
        will-change: transform;
        animation: ca-float-left 5s ease-in-out infinite;
      }
      .ca-float:nth-child(2) {
        animation: ca-float-right 6s ease-in-out 0.4s infinite;
      }
      @media (prefers-reduced-motion: reduce) {
        .ca-float, .ca-float:nth-child(2) { animation: none !important; }
      }
    `;
    document.head.appendChild(style);
  }

  // 1. Exact Framer Motion animation replay engine (i.Q, i.o, i.p, i.b)
  function initMotionPrimitives(isSoftNav = false) {
    cleanupObservers();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!("IntersectionObserver" in window)) return;

    const hasSplash = !isSoftNav && Boolean(document.querySelector(".ca-splash"));
    const splashDelayMs = hasSplash ? 1720 : 20;
    const vh = window.innerHeight || 900;

    const allAnimated = Array.from(document.querySelectorAll("[data-ca-init]"));
    const letterGroups = new Map();
    const siblingIndexMap = new WeakMap();

    allAnimated.forEach((el) => {
      const initStr = el.getAttribute("data-ca-init") || "";
      if (el.tagName === "SPAN" && /translateY\(0\.[57]em\)/.test(initStr)) {
        const group =
          el.closest("h1, h2, h3, h4, p, [data-pf-block]") ||
          el.parentElement?.parentElement ||
          el.parentElement;
        if (!letterGroups.has(group)) letterGroups.set(group, []);
        letterGroups.get(group).push(el);
      } else {
        const parent = el.parentElement;
        if (parent) {
          const peers = Array.from(parent.children).filter((c) => c.hasAttribute("data-ca-init"));
          const idx = peers.indexOf(el);
          if (idx > 0) siblingIndexMap.set(el, idx);
        }
      }
    });

    function classifySpec(el, isHero) {
      const initStr = el.getAttribute("data-ca-init") || "";
      const restTransform = el.style.transform || "none";
      const tm = initStr.match(/transform\s*:\s*([^;]+)/);
      const initTransform = tm ? tm[1].trim() : "none";
      const peerIdx = siblingIndexMap.get(el) || 0;

      if (/rotate\(/.test(initTransform)) {
        const isStickyDrop = /translateY\(-(?:90|140)px\)/.test(initTransform);
        const baseDelay = isHero ? (isStickyDrop ? 280 : 140) : 50;
        return {
          kind: "spring",
          initTransform,
          restTransform,
          duration: SPRING_PIN.durationMs,
          easing: SPRING_PIN.easing,
          delay: (isHero ? splashDelayMs : 0) + baseDelay + peerIdx * 85,
        };
      }

      if (/scale\(/.test(initTransform)) {
        const isHeroBox = /scale\(0\.55\)/.test(initTransform);
        const baseDelay = isHero ? (isHeroBox ? 30 : 140) : 70;
        return {
          kind: "pop",
          initTransform,
          restTransform,
          duration: 500,
          easing: EASE_OUT_EXPO,
          delay: (isHero ? splashDelayMs : 0) + baseDelay + (peerIdx % 6) * 60,
        };
      }

      return {
        kind: "fadeUp",
        initTransform,
        restTransform,
        duration: 650,
        easing: EASE_OUT_EXPO,
        delay: (isHero ? splashDelayMs : 0) + peerIdx * 75,
      };
    }

    function playElement(el, spec) {
      if (el.dataset.caPlayed) return;
      el.dataset.caPlayed = "1";
      el.style.opacity = "";
      el.animate(
        [
          { opacity: 0, transform: spec.initTransform },
          { opacity: 1, transform: spec.restTransform },
        ],
        {
          duration: spec.duration,
          delay: spec.delay,
          easing: spec.easing,
          fill: "backwards",
        }
      );
    }

    const handledLetters = new Set();
    letterGroups.forEach((letters, group) => {
      letters.forEach((l) => handledLetters.add(l));
      const rect = group.getBoundingClientRect();
      const isHero = rect.top < vh * 0.95;
      const staggerMs = isHero ? 45 : 40;
      const baseDelay = isHero ? splashDelayMs + 60 : 30;

      const triggerLetters = () => {
        letters.forEach((span, idx) => {
          const initStr = span.getAttribute("data-ca-init") || "";
          const tm = initStr.match(/transform\s*:\s*([^;]+)/);
          const initTransform = tm ? tm[1].trim() : "translateY(0.5em)";
          playElement(span, {
            initTransform,
            restTransform: "translateY(0)",
            duration: 500,
            easing: EASE_OUT_EXPO,
            delay: baseDelay + idx * staggerMs,
          });
        });
      };

      if (isHero) {
        triggerLetters();
      } else {
        letters.forEach((span) => (span.style.opacity = "0"));
        const io = new IntersectionObserver(
          (entries) => {
            if (!entries.some((e) => e.isIntersecting)) return;
            io.disconnect();
            triggerLetters();
          },
          { threshold: 0.1, rootMargin: "0px 0px -20px 0px" }
        );
        io.observe(group);
        activeObservers.push(io);
      }
    });

    const belowFold = [];
    allAnimated.forEach((el) => {
      if (handledLetters.has(el)) return;
      const rect = el.getBoundingClientRect();
      const isHero = rect.top < vh * 0.95;
      const spec = classifySpec(el, isHero);

      if (isHero) {
        playElement(el, spec);
      } else {
        el.style.opacity = "0";
        belowFold.push({ el, spec });
      }
    });

    if (belowFold.length) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const item = belowFold.find((x) => x.el === entry.target);
            if (item) playElement(item.el, item.spec);
            io.unobserve(entry.target);
          });
        },
        { threshold: 0.15, rootMargin: "0px 0px -30px 0px" }
      );
      belowFold.forEach((item) => io.observe(item.el));
      activeObservers.push(io);
    }
  }

  // 2. Cursor-tracking invert lenses (Hero .group/name, Subpage headers, Case Study banners)
  function initCursorLens() {
    const lenses = document.querySelectorAll("[class*='backdrop-filter:invert']");
    lenses.forEach((lens) => {
      const container = lens.parentElement;
      if (!container || container.dataset.caLensBound) return;
      container.dataset.caLensBound = "1";
      let rafId = 0;
      container.addEventListener("mousemove", (e) => {
        const rect = container.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const clientX = e.clientX;
        const clientY = e.clientY;
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          let x = ((clientX - rect.left) / rect.width) * 100;
          let y = ((clientY - rect.top) / rect.height) * 100;
          x = Math.min(97, Math.max(3, x));
          y = Math.min(97, Math.max(3, y));
          lens.style.left = `${x}%`;
          lens.style.top = `${y}%`;
        });
      });
    });
  }

  // 3. Mobile menu drawer toggle
  function initMobileMenu() {
    const header = document.querySelector("header");
    if (!header) return;
    const toggleBtn = header.querySelector('button[aria-label="Toggle menu"]');
    if (!toggleBtn || toggleBtn.dataset.caMenuBound) return;
    toggleBtn.dataset.caMenuBound = "1";

    let mobileNav = null;
    const hamburgerPath = "M3 6h18M3 12h18M3 18h18";
    const closePath = "M6 6l12 12M18 6 6 18";

    function buildMobileNav() {
      const nav = document.createElement("nav");
      nav.className =
        "absolute inset-x-0 top-full z-50 flex flex-col border-b-2 border-[var(--ca-ink)] bg-[var(--ca-surface)] p-2 md:hidden";
      const desktopLinks = header.querySelectorAll("nav a");
      desktopLinks.forEach((a) => {
        const clone = a.cloneNode(true);
        clone.className =
          "ca-mono flex items-center gap-3 px-4 py-3 text-sm font-bold uppercase tracking-widest text-[var(--ca-ink)] hover:bg-[var(--ca-yellow)]";
        clone.addEventListener("click", () => setOpen(false));
        nav.appendChild(clone);
      });
      const cta = header.querySelector('a[href*="contact"]');
      if (cta && !Array.from(desktopLinks).includes(cta)) {
        const clone = cta.cloneNode(true);
        clone.className =
          "ca-mono mt-1 flex items-center justify-center border-2 border-[var(--ca-ink)] bg-[var(--ca-yellow)] px-4 py-3 text-sm font-bold uppercase tracking-widest text-[var(--ca-ink)]";
        clone.addEventListener("click", () => setOpen(false));
        nav.appendChild(clone);
      }
      return nav;
    }

    function setOpen(open) {
      toggleBtn.setAttribute("aria-expanded", String(open));
      const pathEl = toggleBtn.querySelector("svg path");
      if (pathEl) pathEl.setAttribute("d", open ? closePath : hamburgerPath);

      if (open) {
        if (!mobileNav) mobileNav = buildMobileNav();
        header.appendChild(mobileNav);
      } else if (mobileNav && mobileNav.parentNode) {
        mobileNav.parentNode.removeChild(mobileNav);
      }
    }

    toggleBtn.addEventListener("click", () => {
      const isOpen = toggleBtn.getAttribute("aria-expanded") === "true";
      setOpen(!isOpen);
    });
  }

  // 4. About page section jump tabs (Main bio -> #bio, Story -> #story, Work -> #work)
  function initAboutJumpTabs() {
    const labelToId = {
      "main bio": "bio",
      bio: "bio",
      story: "story",
      work: "work",
      contact: "contact",
    };
    const buttons = document.querySelectorAll("button");
    buttons.forEach((btn) => {
      if (btn.dataset.caJumpBound) return;
      const txt = (btn.textContent || "").trim().toLowerCase();
      const targetId = labelToId[txt];
      if (!targetId) return;
      const targetEl = document.getElementById(targetId);
      if (!targetEl) return;
      btn.dataset.caJumpBound = "1";
      btn.addEventListener("click", () => {
        targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  // 5. Playground page interactive zoom (+ / -) and draggable polaroid cards
  function initPlaygroundCanvas() {
    const zoomInBtn = document.querySelector('button[aria-label="Zoom in"]');
    const zoomOutBtn = document.querySelector('button[aria-label="Zoom out"]');
    if (!zoomInBtn && !zoomOutBtn) return;
    if (zoomInBtn && zoomInBtn.dataset.caZoomBound) return;
    if (zoomInBtn) zoomInBtn.dataset.caZoomBound = "1";

    const canvas = document.querySelector(
      '[style*="transformOrigin"], [style*="transform-origin"], [style*="scale(1)"]'
    );
    let scale = 1;
    const minScale = 0.55;
    const maxScale = 1.75;
    const step = 0.15;

    function applyScale() {
      if (!canvas) return;
      canvas.style.transform = `scale(${scale.toFixed(2)})`;
    }

    if (zoomInBtn) {
      zoomInBtn.addEventListener("click", () => {
        scale = Math.min(maxScale, scale + step);
        applyScale();
      });
    }
    if (zoomOutBtn) {
      zoomOutBtn.addEventListener("click", () => {
        scale = Math.max(minScale, scale - step);
        applyScale();
      });
    }

    const draggables = document.querySelectorAll(".cursor-grab");
    let topZ = 30;
    draggables.forEach((card) => {
      if (card.dataset.caDragBound) return;
      card.dataset.caDragBound = "1";
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let offsetX = 0;
      let offsetY = 0;

      card.addEventListener("pointerdown", (e) => {
        dragging = true;
        topZ += 1;
        card.style.zIndex = String(topZ);
        startX = e.clientX;
        startY = e.clientY;
        offsetX = parseFloat(card.dataset.dragX || "0");
        offsetY = parseFloat(card.dataset.dragY || "0");
        card.setPointerCapture(e.pointerId);
      });

      card.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = (e.clientX - startX) / scale;
        const dy = (e.clientY - startY) / scale;
        const nx = offsetX + dx;
        const ny = offsetY + dy;
        card.dataset.dragX = String(nx);
        card.dataset.dragY = String(ny);
        card.style.translate = `${nx}px ${ny}px`;
      });

      const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        try {
          card.releasePointerCapture(e.pointerId);
        } catch (_) {}
      };
      card.addEventListener("pointerup", endDrag);
      card.addEventListener("pointercancel", endDrag);
    });
  }

  // 6. Multi-step Contact form (Step 1: message -> Step 2: name + email -> Success)
  function initContactForm() {
    const msgInput = document.getElementById("ca-contact-message");
    if (!msgInput) return;
    const form = msgInput.closest("form");
    if (!form || form.dataset.caFormBound) return;
    form.dataset.caFormBound = "1";

    const grid = form.querySelector(".grid");
    if (!grid || grid.children.length < 2) return;

    const step1 = grid.children[0];
    const step2 = grid.children[1];
    const nextBtn = step1.querySelector('button[type="button"]');
    const backBtn = step2.querySelector('button[type="button"]');
    const nameInput = document.getElementById("ca-contact-name");
    const emailInput = document.getElementById("ca-contact-email");

    function showError(container, text) {
      clearError(container);
      const p = document.createElement("p");
      p.className = "ca-form-err mt-1.5 text-xs font-semibold text-[var(--ca-magenta)]";
      p.textContent = text;
      container.appendChild(p);
    }

    function clearError(container) {
      const existing = container.querySelector(".ca-form-err");
      if (existing) existing.remove();
    }

    function goToStep(step) {
      if (step === 1) {
        step1.classList.remove("invisible");
        step1.removeAttribute("inert");
        step2.classList.add("invisible");
        step2.setAttribute("inert", "");
        msgInput.focus();
      } else {
        step2.classList.remove("invisible");
        step2.removeAttribute("inert");
        step1.classList.add("invisible");
        step1.setAttribute("inert", "");
        if (nameInput) nameInput.focus();
      }
    }

    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        clearError(step1);
        if (!msgInput.value.trim()) {
          showError(step1, "Please write a short message first.");
          msgInput.focus();
          return;
        }
        goToStep(2);
      });
    }

    if (backBtn) {
      backBtn.addEventListener("click", () => goToStep(1));
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!msgInput.value.trim()) {
        goToStep(1);
        showError(step1, "Please write a short message first.");
        return;
      }
      const nameVal = nameInput ? nameInput.value.trim() : "";
      const emailVal = emailInput ? emailInput.value.trim() : "";
      if (nameInput) clearError(nameInput.parentElement);
      if (emailInput) clearError(emailInput.parentElement);

      let valid = true;
      if (!nameVal && nameInput) {
        showError(nameInput.parentElement, "Please enter your name.");
        valid = false;
      }
      if ((!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) && emailInput) {
        showError(emailInput.parentElement, "Please enter a valid email address.");
        valid = false;
      }
      if (!valid) return;

      form.innerHTML = `
        <div class="flex flex-col items-center gap-3 py-8 text-center">
          <span class="flex h-12 w-12 items-center justify-center border-2 border-[var(--ca-ink)] bg-[var(--ca-yellow)]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" class="h-6 w-6 text-[var(--ca-ink)]" aria-hidden="true">
              <path d="m5 13 4 4L19 7"></path>
            </svg>
          </span>
          <h4 class="text-xl font-bold text-[var(--ca-ink)]">Message received!</h4>
          <p class="max-w-xs text-sm text-[var(--ca-ink)]/70">Thanks, ${nameVal.replace(/[<>&"]/g, "")}! I'll get back to you soon.</p>
        </div>
      `;
    });
  }

  function initPageFeatures(isSoftNav = false) {
    initMotionPrimitives(isSoftNav);
    initCursorLens();
    initMobileMenu();
    initAboutJumpTabs();
    initPlaygroundCanvas();
    initContactForm();
  }

  // 7. Next.js-style SPA Soft-Navigation Router + Hover Prefetch
  // Keeps <head>, CSS stylesheets, and loaded @font-face instances alive in memory:
  // -> 0ms blank screen, 0% FOUT (font flicker), no splash replay on subpage switches!
  function initSpaRouter() {
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;

    const pageCache = new Map();
    let navToken = 0;

    function isInternalPageLink(anchor) {
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return false;
      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) {
        return false;
      }
      let url;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return false;
      }
      if (url.origin !== window.location.origin) return false;
      if (url.pathname === window.location.pathname && url.hash) return false;
      return true;
    }

    function normalizeRelativeUrls(rootEl, baseUrl) {
      rootEl.querySelectorAll("a[href]").forEach((a) => {
        const raw = a.getAttribute("href");
        if (!raw || raw.startsWith("#") || raw.startsWith("mailto:") || raw.startsWith("tel:") || /^https?:\/\//i.test(raw)) return;
        try {
          a.setAttribute("href", new URL(raw, baseUrl).pathname + new URL(raw, baseUrl).hash);
        } catch {}
      });
      rootEl.querySelectorAll("img[src]").forEach((img) => {
        const raw = img.getAttribute("src");
        if (!raw || raw.startsWith("data:") || /^https?:\/\//i.test(raw)) return;
        try {
          img.setAttribute("src", new URL(raw, baseUrl).pathname);
        } catch {}
      });
    }

    async function fetchPageHtml(urlStr) {
      if (pageCache.has(urlStr)) return pageCache.get(urlStr);
      const promise = fetch(urlStr, { credentials: "same-origin" })
        .then((res) => (res.ok ? res.text() : null))
        .catch(() => null);
      pageCache.set(urlStr, promise);
      return promise;
    }

    async function navigateTo(urlStr, pushState = true) {
      const targetUrl = new URL(urlStr, window.location.href);
      if (targetUrl.href === window.location.href && pushState) return;

      const myToken = ++navToken;
      const html = await fetchPageHtml(targetUrl.href);
      if (!html || myToken !== navToken) {
        if (!html) window.location.href = targetUrl.href;
        return;
      }

      const parser = new DOMParser();
      const nextDoc = parser.parseFromString(html, "text/html");
      const nextRoot = nextDoc.querySelector(".t-creative-artsy");
      const curRoot = document.querySelector(".t-creative-artsy");
      if (!nextRoot || !curRoot) {
        window.location.href = targetUrl.href;
        return;
      }

      // Never replay the intro splash screen during internal SPA navigation
      nextRoot.querySelectorAll(".ca-splash").forEach((el) => el.remove());

      // Resolve all relative links and image paths against the target page's directory
      normalizeRelativeUrls(nextRoot, targetUrl.href);

      // Update title and URL BEFORE initializing features
      if (nextDoc.title) document.title = nextDoc.title;
      if (pushState) {
        history.pushState({ spa: true }, "", targetUrl.pathname + targetUrl.search + targetUrl.hash);
      }

      // Swap only the inner content of .t-creative-artsy (keeping <head>, CSS, and fonts 100% mounted!)
      curRoot.innerHTML = nextRoot.innerHTML;

      // Scroll to top (or hash anchor if present)
      if (targetUrl.hash) {
        const anchorTarget = document.querySelector(targetUrl.hash);
        if (anchorTarget) anchorTarget.scrollIntoView();
        else window.scrollTo(0, 0);
      } else {
        window.scrollTo(0, 0);
      }

      // Re-bind all interactive features & entrance animations for the new page
      initPageFeatures(true);

      // Prefetch links visible in the new header
      prefetchNavLinks();
    }

    function prefetchNavLinks() {
      document.querySelectorAll("header a[href]").forEach((a) => {
        if (isInternalPageLink(a)) {
          const u = new URL(a.href, window.location.href).href;
          fetchPageHtml(u);
        }
      });
    }

    // Intercept clicks on internal links
    document.addEventListener("click", (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = e.target.closest("a[href]");
      if (!isInternalPageLink(anchor)) return;
      e.preventDefault();
      navigateTo(anchor.href, true);
    });

    // Prefetch any internal link on hover/focus (just like Next.js <Link>)
    document.addEventListener("pointerenter", (e) => {
      const anchor = e.target.closest && e.target.closest("a[href]");
      if (anchor && isInternalPageLink(anchor)) {
        fetchPageHtml(new URL(anchor.href, window.location.href).href);
      }
    }, true);

    // Support browser Back / Forward buttons
    window.addEventListener("popstate", () => {
      navigateTo(window.location.href, false);
    });

    // Normalize <head> link hrefs to root-absolute paths once so pushState to subdirs never 404s icons/CSS
    document.head.querySelectorAll("link[href]").forEach((lnk) => {
      const raw = lnk.getAttribute("href");
      if (!raw || raw.startsWith("/") || /^https?:\/\//i.test(raw)) return;
      try {
        lnk.setAttribute("href", new URL(raw, window.location.href).pathname);
      } catch {}
    });

    // Cache current page & warm up navbar links immediately after initial load
    pageCache.set(window.location.href, Promise.resolve(document.documentElement.outerHTML));
    if ("requestIdleCallback" in window) {
      requestIdleCallback(prefetchNavLinks);
    } else {
      setTimeout(prefetchNavLinks, 300);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    injectMotionStyles();
    initPageFeatures(false);
    initSpaRouter();
  });
})();
