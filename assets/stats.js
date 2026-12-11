// Statistiques de fréquentation anonymes : pages vues, étapes des formulaires de don / promesse, erreurs.
// Aucune donnée personnelle : identifiants aléatoires (visiteur 13 mois, visite 30 min d'inactivité, parcours = un formulaire),
// pas d'adresse IP, aucune valeur saisie dans les champs. Lecture dans stats.html (admin, responsable, régie).
(() => {
  const C = window.CONFIG || {};
  const BASE = !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY);
  const alea = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).slice(0, 36);
  const lire = (s, k) => { try { return JSON.parse(s.getItem(k) || "null"); } catch (e) { return null; } };
  const ecrire = (s, k, v) => { try { s.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage plein ou interdit */ } };

  // Visiteur : 13 mois maximum (recommandation CNIL pour la mesure d'audience).
  let vis = lire(localStorage, "st-v");
  if (!vis || Date.now() - vis.t > 395 * 864e5) { vis = { id: alea(), t: Date.now() }; ecrire(localStorage, "st-v", vis); }
  // Visite : nouvelle après 30 minutes sans activité.
  let ses = lire(localStorage, "st-s");
  if (!ses || Date.now() - ses.d > 30 * 6e4) ses = { id: alea(), d: Date.now() };
  const toucher = () => { ses.d = Date.now(); ecrire(localStorage, "st-s", ses); };
  toucher();

  const ua = navigator.userAgent || "";
  // Robots et navigateurs pilotés (tests automatiques, aperçus de liens) : rien n'est compté.
  const robot = navigator.webdriver === true || /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python|node-fetch/i.test(ua);
  // Rechargement automatique (nouvelle version publiée) : ce n'est pas une nouvelle vue.
  let auto = false; try { auto = sessionStorage.getItem("st-auto") === "1"; sessionStorage.removeItem("st-auto"); } catch (e) { /* ignoré */ }
  const appareil = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "tablette"
    : /Mobi|iPhone|Android/i.test(ua) ? "mobile" : "ordinateur";
  const nav = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /CriOS|Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Autre";
  const os = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Autre";
  const q = new URLSearchParams(location.search);
  const PROM = q.has("promesse");
  const page = document.body?.dataset.page || (PROM ? "promesse" : "don");
  const url = (location.pathname.split("/").pop() || "index.html") + (PROM ? "?promesse" : "");
  let provenance = q.get("utm_source") || q.get("src") || "";
  if (!provenance && document.referrer) { try { const h = new URL(document.referrer).hostname; if (h !== location.hostname) provenance = h; } catch (e) { /* ignoré */ } }

  let file = [], minuterie = null, parcours = alea(), faites = new Set(), derniereEtape = null, derniereAction = null, nbErreurs = 0;
  const vues = new Map();
  function envoyer(keepalive = false) {
    clearTimeout(minuterie); minuterie = null;
    if (!file.length) return;
    const lot = file.splice(0, 25);
    if (!BASE) {   // site sans base (démo) : gardé dans ce navigateur pour que la page stats ait quelque chose à montrer
      const l = lire(localStorage, "demo-stats") || []; l.push(...lot.map((e) => ({ ...e, le: new Date().toISOString() }))); ecrire(localStorage, "demo-stats", l.slice(-3000));
    } else {
      try { fetch(C.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/rpc/suivre", { method: "POST", keepalive,
        headers: { "Content-Type": "application/json", apikey: C.SUPABASE_ANON_KEY }, body: JSON.stringify({ p: lot }) }).catch(() => {}); } catch (e) { /* jamais bloquant */ }
    }
    if (file.length) envoyer(keepalive);
  }
  function pousser(type, extra = {}) {
    if (robot) return;
    toucher();
    file.push({ type, visiteur: vis.id, session: ses.id, parcours, page, url, site: location.hostname || "local", appareil, navigateur: nav + " · " + os, provenance: provenance || null, ...extra });
    if (!minuterie) minuterie = setTimeout(envoyer, 1500);
  }
  addEventListener("pagehide", () => envoyer(true));
  document.addEventListener("visibilitychange", () => { if (document.hidden) envoyer(true); });

  // Dernière action (bouton, lien, champ) : pour comprendre ce que faisait la personne quand une erreur survient. Jamais la valeur saisie.
  const decrire = (el) => { if (!el) return null; const id = el.id ? "#" + el.id : ""; const k = el.dataset?.k ? "[" + el.dataset.k + "]" : "";
    const t = (el.getAttribute("aria-label") || el.textContent || el.name || "").replace(/\s+/g, " ").trim().slice(0, 40);
    return (el.tagName.toLowerCase() + id + k + (t && !/^(input|textarea|select)$/i.test(el.tagName) ? " « " + t + " »" : "")).slice(0, 90); };
  document.addEventListener("click", (e) => { const el = e.target.closest?.("button,a,[role=button],label,input,select,summary"); if (el) derniereAction = "clic " + decrire(el); }, true);
  document.addEventListener("focusin", (e) => { if (e.target.matches?.("input,textarea,select")) derniereAction = "saisie " + decrire(e.target); }, true);

  const deja = new Map();
  function erreur(message, detail = {}) {
    const m = String(message || "Erreur inconnue").slice(0, 300);
    const n = (deja.get(m) || 0) + 1; deja.set(m, n);
    if (n > 3 || ++nbErreurs > 15) return;   // pas d'avalanche
    pousser("erreur", { etape: detail.genre || "js", detail: { message: m, ...detail, action: derniereAction, etape: derniereEtape, en_ligne: navigator.onLine, ecran: innerWidth + "×" + innerHeight } });
  }
  addEventListener("error", (e) => {
    if (e.target && e.target !== window && e.target.tagName) {   // ressource introuvable (image, script…)
      if (e.target.closest && e.target.closest(".eveil")) return;   // vidéo « écran allumé » du grand écran : facultative, pas une erreur
      const src = (e.target.src || e.target.href || "").split("/").pop().split("?")[0];
      erreur(`Ressource non chargée : ${e.target.tagName.toLowerCase()} ${src}`, { genre: "ressource" }); return;
    }
    erreur(e.message, { genre: "js", fichier: String(e.filename || "").split("/").pop().split("?")[0], ligne: e.lineno, colonne: e.colno });
  }, true);
  addEventListener("unhandledrejection", (e) => { const r = e.reason; erreur(r && r.message ? r.message : String(r), { genre: "promesse" }); });

  window.Stats = {
    page, appareil,
    // Une étape d'un formulaire (une fois par parcours).
    etape(nom, detail) { if (faites.has(nom) && !detail) return; faites.add(nom); derniereEtape = nom; pousser("etape", { etape: nom, detail: detail || null }); },
    // Nouveau formulaire (après un don envoyé, sur la même tablette).
    nouveauParcours() { parcours = alea(); faites = new Set(); derniereEtape = null; },
    parcours() { return parcours; },
    // Retour de la page de paiement : on reprend le parcours commencé avant la redirection.
    reprendre(id) { if (id) { parcours = String(id).slice(0, 40); faites = new Set(["montant", "table", "moyen", "coordonnees", "validation", "envoye", "redirection_mollie"]); } },
    // Erreur détectée par le code (appel serveur qui échoue, réponse inattendue…).
    erreur(message, detail) { erreur(message, { genre: "app", ...(detail || {}) }); },
    // Page vue (une fois par chargement, ou à chaque vue d'une application à une page).
    // Une même page revue par le même appareil dans les 10 minutes (rechargement, retour sur l'onglet que le téléphone
    // avait déchargé, préchargement du navigateur…) ne compte qu'une fois. Comptée seulement quand elle est vraiment affichée.
    vue(nom) {
      const k = nom || url; if (vues.has(k)) return; vues.set(k, 1);
      const compter = () => {
        const recentes = lire(localStorage, "st-vues") || {}, now = Date.now();
        for (const x in recentes) if (now - recentes[x] > 10 * 6e4) delete recentes[x];
        const deja = recentes[k]; recentes[k] = now; ecrire(localStorage, "st-vues", recentes);
        if (deja) return;
        let nav = ""; try { nav = performance.getEntriesByType("navigation")[0]?.type || ""; } catch (e) { /* ignoré */ }
        pousser("vue", { ...(nom ? { url: nom } : {}), detail: { nav } });
      };
      if (document.visibilityState === "visible" && !document.prerendering) compter();
      else { const f = () => { if (document.visibilityState === "visible" && !document.prerendering) { document.removeEventListener("visibilitychange", f); document.removeEventListener("prerenderingchange", f); compter(); } };
        document.addEventListener("visibilitychange", f); document.addEventListener("prerenderingchange", f); }
    },
  };
  // Rechargement pour une nouvelle version, sans boucle : au plus 3 essais par version, espacés de 2 minutes
  // (si le serveur renvoie encore l'ancienne page, on ne recharge pas toutes les 30 s).
  window.Stats.recharger = (version) => {
    const t = lire(sessionStorage, "maj-essai") || {};
    const n = t.v === version ? t.n || 0 : 0;
    if (t.v === version && (n >= 3 || Date.now() - t.t < 120000)) return false;
    ecrire(sessionStorage, "maj-essai", { v: version, n: n + 1, t: Date.now() });
    try { sessionStorage.setItem("st-auto", "1"); } catch (e) { /* ignoré */ }
    envoyer(true); location.reload(); return true;
  };
  if (!auto) Stats.vue(); else vues.set(url, 1);
})();
