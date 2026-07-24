/* CAVS SDKs site — shared behaviour. No dependencies. */
(function () {
  "use strict";

  /* ---- theme toggle (default = system; explicit choice persisted) ---- */
  var root = document.documentElement;
  function metaTheme() {
    var m = document.querySelector('meta[name="theme-color"]');
    if (!m) { m = document.createElement("meta"); m.name = "theme-color"; document.head.appendChild(m); }
    return m;
  }
  function currentIsLight() {
    var t = root.getAttribute("data-theme");
    if (t) return t === "light";
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
  }
  function syncMeta() {
    metaTheme().content = currentIsLight() ? "#F6F8FC" : "#0A0E1A";
  }
  syncMeta();
  var toggle = document.getElementById("themeToggle");
  if (toggle) {
    toggle.addEventListener("click", function () {
      var next = currentIsLight() ? "dark" : "light";
      root.setAttribute("data-theme", next);
      try { localStorage.setItem("cavs-theme", next); } catch (e) {}
      syncMeta();
      toggle.setAttribute("aria-pressed", next === "dark" ? "true" : "false");
    });
  }
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: light)");
    var onOS = function () { if (!root.getAttribute("data-theme")) syncMeta(); };
    if (mq.addEventListener) mq.addEventListener("change", onOS);
    else if (mq.addListener) mq.addListener(onOS);
  }

  /* ---- active nav tab (based on current filename) ---- */
  (function () {
    var here = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    if (here === "") here = "index.html";
    document.querySelectorAll(".nav-links a.nav-page").forEach(function (a) {
      var href = (a.getAttribute("href") || "").toLowerCase();
      var isActive = href === here || (here === "index.html" && href === "index.html");
      if (isActive) { a.classList.add("active"); a.setAttribute("aria-current", "page"); }
      else { a.classList.remove("active"); a.removeAttribute("aria-current"); }
    });
  })();

  /* ---- nav shadow on scroll ---- */
  var nav = document.getElementById("nav");
  if (nav) {
    var onScroll = function () { nav.classList.toggle("scrolled", window.scrollY > 20); };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* ---- mobile menu ---- */
  var burger = document.getElementById("burger");
  var navLinks = document.getElementById("navLinks");
  if (burger && navLinks) {
    burger.addEventListener("click", function () {
      var open = navLinks.classList.toggle("open");
      burger.setAttribute("aria-expanded", open ? "true" : "false");
    });
    navLinks.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", function () {
        navLinks.classList.remove("open");
        burger.setAttribute("aria-expanded", "false");
      });
    });
  }

  /* ---- FAQ accordion ---- */
  document.querySelectorAll(".faq-q").forEach(function (q) {
    q.setAttribute("aria-expanded", "false");
    q.addEventListener("click", function () {
      var item = q.parentElement;
      var wasOpen = item.classList.contains("open");
      document.querySelectorAll(".faq-item").forEach(function (i) {
        i.classList.remove("open");
        var b = i.querySelector(".faq-q");
        if (b) b.setAttribute("aria-expanded", "false");
      });
      if (!wasOpen) { item.classList.add("open"); q.setAttribute("aria-expanded", "true"); }
    });
  });

  /* ---- copy buttons (data-copy holds the text) ---- */
  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var text = btn.getAttribute("data-copy");
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(text).then(function () {
        var prev = btn.textContent;
        btn.textContent = "copied ✓";
        setTimeout(function () { btn.textContent = prev; }, 1600);
      }).catch(function () {});
    });
  });

  /* ---- scroll reveal ---- */
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    document.querySelectorAll(".reveal").forEach(function (el) { io.observe(el); });
  } else {
    document.querySelectorAll(".reveal").forEach(function (el) { el.classList.add("in"); });
  }
})();
