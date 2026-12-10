// Barre latérale commune : liens vers les pages et indicateur de la page courante.
(() => {
  const ic = {
    don: '<path d="M12 21s-7-4.4-9.3-9A5.4 5.4 0 0 1 12 6a5.4 5.4 0 0 1 9.3 6c-2.3 4.6-9.3 9-9.3 9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    promesse: '<rect x="3" y="5" width="18" height="16" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    suivi: '<path d="M4 6h16M4 12h16M4 18h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    ecran: '<rect x="2" y="4" width="20" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 21h8M12 17v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    admin: '<circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    stats: '<path d="M3 20h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M5 16l4-5 4 3 6-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    guide: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    regie: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  };
  const PAGES = [
    { grp: "Donateurs" },
    { k: "don", href: "index.html", t: "Faire un don" },
    { k: "promesse", href: "index.html?promesse", t: "Promesse de don" },
    { grp: "Équipe" },
    { k: "suivi", href: "suivi.html", t: "Suivi des dons", lock: true },
    { k: "ecran", href: "ecran.html", t: "Grand écran", lock: false },
    { k: "regie", href: "regie.html", t: "Régie", lock: true },
    { k: "stats", href: "stats.html", t: "Statistiques", lock: true },
    { k: "admin", href: "admin.html", t: "Admin", lock: true },
    { k: "guide", href: "guide.html", t: "Guide d'utilisation", lock: true },
  ];
  const courante = document.body.dataset.page ||
    (/[?&]promesse\b/.test(location.search) ? "promesse" : "don");

  // Version publique (Cloudflare, domaine de l'asso) : la page de don s'affiche seule, sans barre latérale.
  // Idem pour le grand écran. La barre reste sur GitHub Pages (version équipe), en local, et sur les autres pages équipe.
  const equipeVisible = /(^|\.)github\.io$/.test(location.hostname) || /^(localhost|127\.0\.0\.1|)$/.test(location.hostname);
  if (!equipeVisible && ["don", "promesse", "ecran"].includes(courante)) return;

  const nav = document.createElement("nav");
  nav.className = "side"; nav.id = "side"; nav.setAttribute("aria-label", "Pages du site");
  nav.innerHTML = `<div class="brand"><img src="logo.png" alt="IMAR-ONG"><span>Soirée de solidarité Gaza</span></div>` +
    PAGES.map(p => p.grp ? `<div class="grp">${p.grp}</div>` :
      `<a href="${p.href}" class="k-${p.k}"${p.k === courante ? ' aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true">${ic[p.k]}</svg>${p.t}${p.lock ? '<span class="lock" title="Accès réservé">🔒</span>' : ""}</a>`).join("");
  const burger = document.createElement("button");
  burger.className = "burger"; burger.type = "button";
  burger.setAttribute("aria-label", "Ouvrir le menu"); burger.setAttribute("aria-controls", "side"); burger.setAttribute("aria-expanded", "false");
  burger.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const scrim = document.createElement("div"); scrim.className = "scrim";
  const toggle = (on) => { document.body.classList.toggle("side-open", on); burger.setAttribute("aria-expanded", String(on)); };
  burger.addEventListener("click", () => toggle(!document.body.classList.contains("side-open")));
  scrim.addEventListener("click", () => toggle(false));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && document.body.classList.contains("side-open")) toggle(false); });
  document.body.prepend(nav, burger, scrim);
  document.body.classList.add("has-side");
})();
