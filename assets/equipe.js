// Socle commun des pages équipe (suivi, régie, grand écran, admin) :
// connexion, rôle, données en direct (Supabase Realtime + relecture de secours),
// alerte sonore désactivable, petits utilitaires d'affichage.
// Sans configuration Supabase (assets/config.js vide), tout tourne en MODE DÉMO.
(() => {
  const C = window.CONFIG || {};
  const SANS_BASE = !C.SUPABASE_URL || !C.SUPABASE_ANON_KEY;
  // Mode démo : pas de base configurée, OU mode démo activé par l'admin (reglages.mode_demo, lu au démarrage).
  let DEMO = SANS_BASE;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const eur = (n) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(Math.round(+n || 0)) + " €";
  const heure = (t) => t ? new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "";
  const dateHeure = (t) => t ? new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const MOYENS = { carte: "Carte", cheque: "Chèque", especes: "Espèces", virement: "Virement", paypal: "PayPal" };
  const ROLES = { benevole: "Bénévole", responsable: "Responsable", regie: "Régie", admin: "Admin" };
  // Cycle de vie d'un don (voir supabase/schema.sql)
  const ETATS = { enregistre: "Enregistré", valide_benevole: "Validé bénévole", valide_final: "Validé (final)", saisie_regie: "Saisie régie", affiche: "Affiché", annule: "Supprimé", attente_paiement: "Paiement en ligne en attente", paiement_echoue: "Paiement échoué" };

  // ---------- Identifiants sans e-mail ----------
  // Un membre sans e-mail se connecte avec un identifiant : côté Supabase, c'est l'adresse interne
  // identifiant@DOMAINE_IDENTIFIANT (aucun e-mail n'y est envoyé). Même domaine que la fonction admin-compte.
  const DOMAINE_IDENTIFIANT = "equipe.gala-imar.pages.dev";
  const versEmail = (v) => { v = String(v || "").trim().toLowerCase(); return v.includes("@") ? v : `${v}@${DOMAINE_IDENTIFIANT}`; };
  const identifiant = (email) => String(email || "").endsWith("@" + DOMAINE_IDENTIFIANT) ? email.slice(0, -DOMAINE_IDENTIFIANT.length - 1) : email;

  // ---------- Toasts ----------
  function toast(msg, err = false) {
    let box = $(".toasts"); if (!box) { box = document.createElement("div"); box.className = "toasts"; box.setAttribute("aria-live", "polite"); document.body.append(box); }
    const t = document.createElement("div"); t.className = "toast" + (err ? " err" : ""); t.textContent = msg; box.append(t);
    setTimeout(() => t.remove(), err ? 6000 : 3500);
  }

  // ---------- Son ----------
  // Un son différent par page (#37). Le grand écran a le plus marqué : fanfare courte, plus forte.
  // Chaque note : [fréquence Hz, départ s, durée s, forme d'onde, volume]
  const SONS = {
    suivi: [[880, 0, 0.45, "sine", 0.35], [1320, 0.16, 0.45, "sine", 0.35]],                                   // carillon doux
    regie: [[784, 0, 0.3, "triangle", 0.5], [988, 0.12, 0.3, "triangle", 0.5], [1175, 0.24, 0.5, "triangle", 0.5]], // trois notes montantes
    ecran: [[523, 0, 0.22, "square", 0.32], [659, 0.13, 0.22, "square", 0.32], [784, 0.26, 0.22, "square", 0.32],
            [1047, 0.39, 1.1, "sawtooth", 0.38], [784, 0.39, 1.1, "triangle", 0.5], [523, 0.39, 1.1, "triangle", 0.5]],  // fanfare
    admin: [[660, 0, 0.35, "sine", 0.3]],
  };
  const Son = {
    profil: "suivi",
    actif: true,
    ctx: null,
    regler(profil) { this.profil = SONS[profil] ? profil : "suivi"; this.actif = localStorage.getItem("equipe-son-" + this.profil) !== "off"; },
    memoriser() { localStorage.setItem("equipe-son-" + this.profil, this.actif ? "on" : "off"); },
    debloquer() { try { this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)(); if (this.ctx.state === "suspended") this.ctx.resume(); } catch (e) { /* pas de son */ } },
    pret() { return this.ctx && this.ctx.state === "running"; },
    jouer() {
      if (!this.actif || !this.pret()) return;
      const t0 = this.ctx.currentTime, c = this.ctx;
      // Compresseur : le son reste fort sans saturer (utile sur les enceintes de la salle).
      const sortie = c.createDynamicsCompressor(); sortie.threshold.value = -12; sortie.ratio.value = 4; sortie.connect(c.destination);
      const filtre = c.createBiquadFilter(); filtre.type = "lowpass"; filtre.frequency.value = 4200; filtre.connect(sortie);
      SONS[this.profil].forEach(([f, d, dur, type, vol]) => {
        const o = c.createOscillator(), g = c.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(vol, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + dur);
        o.connect(g).connect(filtre); o.start(t0 + d); o.stop(t0 + d + dur + 0.05);
      });
    },
  };
  function majBoutonSon() {
    const b = $("#sonBtn"); if (!b) return;
    if (Son.actif && !Son.pret()) { b.textContent = "🔈 Activer le son"; b.classList.add("primary"); }
    else { b.textContent = Son.actif ? "🔔 Son activé" : "🔕 Son coupé"; b.classList.remove("primary"); }
    b.setAttribute("aria-pressed", String(Son.actif));
  }
  // Premier toucher n'importe où : on débloque le son. Le bouton n'est mis à jour qu'après le clic,
  // pour ne pas décaler la page sous le doigt (le clic serait perdu).
  document.addEventListener("pointerdown", () => { Son.debloquer(); setTimeout(majBoutonSon, 400); }, { once: true });

  // ---------- Panneau de détail ----------
  // Drawer.garde : fonction posée par la page (après ouvrir) qui renvoie true s'il y a des modifications non enregistrées.
  // Fermer par ×, Échap ou clic à côté demande alors confirmation. Drawer.fermer() ferme toujours (après un enregistrement).
  const Drawer = {
    garde: null,
    ouvrir(titre, corpsHtml, piedHtml) {
      let d = $("#drawer");
      if (!d) {
        document.body.insertAdjacentHTML("beforeend", `<div class="dscrim" id="dscrim"></div><aside class="drawer" id="drawer" role="dialog" aria-modal="true" aria-labelledby="dTitle"><header><h2 id="dTitle"></h2><button class="x" type="button" aria-label="Fermer" id="dClose">×</button></header><div class="body" id="dBody"></div><footer id="dFoot"></footer></aside>`);
        d = $("#drawer"); $("#dClose").onclick = () => Drawer.quitter(); $("#dscrim").onclick = () => Drawer.quitter();
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && d.classList.contains("on")) Drawer.quitter(); });
      }
      this.garde = null;
      $("#dTitle").textContent = titre; $("#dBody").innerHTML = corpsHtml; $("#dFoot").innerHTML = piedHtml || "";
      d.classList.add("on"); $("#dscrim").classList.add("on"); setTimeout(() => $("#dClose").focus(), 50);
    },
    quitter() {
      let modifie = false; try { modifie = !!this.garde?.(); } catch (e) { modifie = false; }
      if (!modifie) { this.fermer(); return; }
      const pied = $("#dFoot"); if (pied.querySelector(".cf.quitter")) return;
      const avant = [...pied.childNodes];
      pied.innerHTML = `<div class="cf quitter"><b>Quitter sans enregistrer ?</b><span>Vos modifications seront perdues.</span><div class="bt"><button class="btn rouge" id="qOui" type="button">Quitter sans enregistrer</button><button class="btn" id="qNon" type="button">Continuer la modification</button></div></div>`;
      $("#qNon").onclick = () => { pied.replaceChildren(...avant); };
      $("#qOui").onclick = () => this.fermer();
      setTimeout(() => $("#qNon")?.focus(), 30);
    },
    fermer() { this.garde = null; window.DateHeure?.fermer(); fermerChoix(); $("#drawer")?.classList.remove("on"); $("#dscrim")?.classList.remove("on"); Drawer.onFermer?.(); },
    ouvert() { return $("#drawer")?.classList.contains("on"); },
  };

  // ---------- Moyen de paiement : bouton « Sélectionner » + mini-fenêtre d'icônes ----------
  const ICONES_MOYENS = {
    carte: ["#014b94", '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10.5h18M7 15h3"/>'],
    especes: ["#1d7a46", '<rect x="2.5" y="6.5" width="19" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>'],
    cheque: ["#6d45c2", '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 14.5c1.5-2 2.5 1 4-1s2 1 3.5 0M15.5 10h3M15.5 13h3"/>'],
    virement: ["#c46a00", '<path d="M3 10 12 4.5 21 10M5 10v7.5M9.7 10v7.5M14.3 10v7.5M19 10v7.5M3 20h18"/>'],
    paypal: ["#003087", '<path d="M8 20 10.2 5h5.3c2.7 0 4.2 1.6 3.7 4-.5 2.6-2.5 4-5.2 4h-2.6L10.6 20z" stroke-linejoin="round"/>'],
  };
  const iconeMoyen = (k, t = 34) => { const [c, p] = ICONES_MOYENS[k] || ["#5d6a62", '<circle cx="12" cy="12" r="7"/>'];
    return `<span class="mico" style="--mc:${c};width:${t}px;height:${t}px"><svg viewBox="0 0 24 24" width="${Math.round(t * .62)}" height="${Math.round(t * .62)}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true">${p}</svg></span>`; };
  let choixOuvert = null;
  function fermerChoix() { if (!choixOuvert) return; const c = choixOuvert; choixOuvert = null; c.pop.remove(); c.btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", c.dehors, true); document.removeEventListener("keydown", c.clavier, true); removeEventListener("scroll", c.placer, true); removeEventListener("resize", c.placer); }
  // Bouton qui ouvre une mini-fenêtre sous lui (moyen de paiement, table). input : <input type="hidden"> qui garde la valeur ;
  // écrire input.value met le bouton à jour. contenu(v) : HTML de la mini-fenêtre, chaque choix = bouton [data-val].
  function selecteur(input, { classe, affichage, contenu, label }) {
    if (!input || input._choix) return input;
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "mbtn"; btn.setAttribute("aria-haspopup", "dialog"); btn.setAttribute("aria-expanded", "false");
    if (input.id) { btn.id = input.id + "_btn"; document.querySelectorAll(`label[for="${input.id}"]`).forEach((l) => l.setAttribute("for", btn.id)); }
    input.after(btn);
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    const maj = () => { const v = desc.get.call(input); btn.classList.toggle("vide", !v); btn.innerHTML = affichage(v); };
    Object.defineProperty(input, "value", { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); maj(); } });
    btn.onclick = () => {
      if (choixOuvert) { const meme = choixOuvert.btn === btn; fermerChoix(); if (meme) return; }
      const pop = document.createElement("div"); pop.className = "mpop " + classe; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", label);
      pop.innerHTML = contenu(input.value); document.body.append(pop);
      const placer = () => { const r = btn.getBoundingClientRect(), h = pop.offsetHeight, w = pop.offsetWidth;
        const enHaut = r.bottom + h + 8 > innerHeight && r.top - h - 8 > 0;
        pop.style.top = (scrollY + (enHaut ? r.top - h - 6 : r.bottom + 6)) + "px"; pop.style.left = (scrollX + Math.max(8, Math.min(r.left, innerWidth - w - 8))) + "px"; };
      const dehors = (e) => { if (!pop.contains(e.target) && !btn.contains(e.target)) fermerChoix(); };
      const clavier = (e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); fermerChoix(); btn.focus(); } };
      pop.onclick = (e) => { const b = e.target.closest("button[data-val]"); if (!b) return; input.value = b.dataset.val;
        input.dispatchEvent(new Event("change", { bubbles: true })); fermerChoix(); btn.focus(); };
      choixOuvert = { pop, btn, dehors, clavier, placer }; placer(); btn.setAttribute("aria-expanded", "true");
      document.addEventListener("pointerdown", dehors, true); document.addEventListener("keydown", clavier, true); addEventListener("scroll", placer, true); addEventListener("resize", placer);
      setTimeout(() => (pop.querySelector(".sel") || pop.querySelector("button"))?.focus({ preventScroll: true }), 30);
    };
    input._choix = { maj, btn }; maj(); return input;
  }
  // Moyen de paiement : bouton « Sélectionner » + icônes en couleur.
  const choixMoyen = (input, { libelleVide = "Sélectionner" } = {}) => selecteur(input, { classe: "moyens", label: "Moyen de paiement",
    affichage: (v) => v && MOYENS[v] ? `${iconeMoyen(v, 30)}<b>${MOYENS[v]}</b><small>Changer</small>` : `<span class="mplus">＋</span><b>${libelleVide}</b>`,
    contenu: (v) => `<div class="mgrid">${Object.keys(MOYENS).map((k) => `<button type="button" data-val="${k}" class="${k === v ? "sel" : ""}">${iconeMoyen(k, 40)}<span>${MOYENS[k]}</span></button>`).join("")}</div>${v ? '<button type="button" class="mclear" data-val="">Retirer le moyen de paiement</button>' : ""}` });
  // Table : même grille de numéros que sur la page de don (nombre de tables réglé dans l'admin).
  const choixTable = (input) => selecteur(input, { classe: "tables", label: "Numéro de table",
    affichage: (v) => v ? `<span class="tnum">${esc(v)}</span><b>${esc(Equipe.libTable(v))}</b><small>Changer</small>` : `<span class="mplus">＋</span><b>Choisir la table</b>`,
    contenu: (v) => { const n = Math.max(+Equipe.reglages?.nb_tables || 15, +v || 0);
      return `<div class="tpop-t">Numéro de table</div><div class="tgrid2">${Array.from({ length: n }, (_, i) => `<button type="button" data-val="${i + 1}" class="${String(i + 1) === String(v) ? "sel" : ""}"${Equipe.nomTable(i + 1) ? ` title="${esc(Equipe.libTable(i + 1))}"` : ""}>${i + 1}${Equipe.nomTable(i + 1) ? `<small>${esc(Equipe.nomTable(i + 1))}</small>` : ""}</button>`).join("")}</div>${v ? '<button type="button" class="mclear" data-val="">Sans table</button>' : ""}`; } });
  // Sélecteur à deux choix (Don / Promesse) : boutons [data-v] dans un .bascule ; input caché = valeur.
  function bascule(conteneur, input) {
    const maj = () => conteneur.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === input.value)));
    conteneur.onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b || b.dataset.v === input.value) return; input.value = b.dataset.v; maj(); input.dispatchEvent(new Event("change", { bubbles: true })); };
    input.form?.addEventListener("reset", () => setTimeout(maj));
    maj(); return maj;
  }
  const htmlBascule = (id, v = "don") => `<input type="hidden" id="${id}" name="nature" data-k="nature" value="${v}"><div class="bascule" role="radiogroup" aria-label="Don ou promesse" data-pour="${id}">`
    + `<button type="button" role="radio" data-v="don" class="b-don"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>Don</button>`
    + `<button type="button" role="radio" data-v="promesse" class="b-prom"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4M9 15l2 2 4-4"/></svg>Promesse</button></div>`;

  // ---------- Icône corbeille + fenêtre de confirmation ----------
  const iconeCorbeille = (t = 20) => `<svg viewBox="0 0 24 24" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6M18.5 6l-.8 13.1a2 2 0 0 1-2 1.9H8.3a2 2 0 0 1-2-1.9L5.5 6M10 11v6M14 11v6"/></svg>`;
  // confirmer({ titre, texte (HTML), oui, non }) → Promise<boolean>. Échap, clic à côté ou « Annuler » = non.
  function confirmer({ titre, texte = "", oui = "Confirmer", non = "Annuler" }) {
    return new Promise((resolve) => {
      const ov = document.createElement("div"); ov.className = "cfov";
      ov.innerHTML = `<div class="cfbox" role="alertdialog" aria-modal="true" aria-labelledby="cfT" aria-describedby="cfX"><div class="ic">${iconeCorbeille(28)}</div><h3 id="cfT"></h3><p class="tx" id="cfX">${texte}</p>
        <div class="bt"><button class="btn" type="button" data-r="0"></button><button class="btn rouge" type="button" data-r="1"></button></div></div>`;
      ov.querySelector("#cfT").textContent = titre; ov.querySelector('[data-r="0"]').textContent = non; ov.querySelector('[data-r="1"]').textContent = oui;
      const avant = document.activeElement;
      const fin = (r) => { document.removeEventListener("keydown", clavier, true); ov.remove(); avant?.focus?.({ preventScroll: true }); resolve(r); };
      // Capture : Échap ferme seulement cette fenêtre (pas la fenêtre de détail derrière). Tab reste dans la fenêtre.
      const clavier = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); fin(false); }
        else if (e.key === "Tab") { const b = [...ov.querySelectorAll("button")], i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus(); } };
      document.addEventListener("keydown", clavier, true);
      ov.addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (b) fin(b.dataset.r === "1"); else if (e.target === ov) fin(false); });
      document.body.append(ov); setTimeout(() => ov.querySelector('[data-r="0"]').focus(), 30);
    });
  }

  // ---------- Mode démo : base en mémoire qui imite les fonctions SQL ----------
  function baseDemo() {
    const prenoms = ["Amina", "Yassine", "Sophie", "Karim", "Léa", "Omar", "Inès", "Thomas", "Nadia", "Samir", "Fatou", "Hugo"];
    const noms = ["Benali", "Martin", "Haddad", "Diallo", "Bernard", "Cherif", "Petit", "Mansour", "Robert", "Kaci"];
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    let id = 0; const now = Date.now();
    const db = { dons: [], reglages: { objectif_eur: 250000, mode_promesses: false, nb_tables: 15, son_ecran: true, seuil_alerte_cb: 1000, paiement_en_ligne: false, paiement_mode: "test", gala_demarre: false, gala_demarre_le: null, paillettes: true, noms_tables: { 1: "Les Oliviers", 5: "Jasmin", 9: "Famille Haddad" }, projets: ["Eau", "Tente", "Transport", "Éducation", "Nourriture"] }, historique: [] };
    const fabrique = (minutesAvant, extra = {}) => {
      const nature = Math.random() < 0.18 ? "promesse" : "don";
      const moyen = nature === "promesse" ? "virement" : pick(["especes", "especes", "cheque", "cheque", "carte", "virement"]);
      const d = { id: ++id, reference: (nature === "promesse" ? "PRO-" : "DON-") + Math.random().toString(36).slice(2, 8).toUpperCase(), cree_le: new Date(now - minutesAvant * 60000).toISOString(),
        nature, canal: "site", type_donateur: "perso", montant_eur: pick([20, 50, 50, 100, 100, 150, 200, 300, 500, 1000, 2500, 5000]), moyen,
        paiement_en_ligne: false, table_num: 1 + Math.floor(Math.random() * 15), prenom: pick(prenoms), nom: pick(noms), telephone: "06 " + Math.floor(10000000 + Math.random() * 89999999).toString().replace(/(\d{2})(?=\d)/g, "$1 "),
        email: "donateur" + id + "@exemple.fr", recu_fiscal: Math.random() < 0.6, statut: "enregistre", date_promesse: nature === "promesse" ? "2026-12-20" : null, ...extra };
      return d;
    };
    const t = (m) => new Date(now - m * 60000).toISOString();
    for (let i = 0; i < 22; i++) db.dons.push(fabrique(90 - i * 4,
      i < 8 ? { statut: i % 2 === 0 ? "affiche" : "valide_final", benevole_le: t(70 - i * 5), benevole_par: "Bénévole démo", valide_le: t(60 - i * 5), valide_par: "Resp. démo", affiche_le: i % 2 === 0 ? t(55 - i * 5) : null }
      : i < 12 ? { statut: "valide_benevole", benevole_le: t(40 - i), benevole_par: "Bénévole démo" } : {}));
    db.dons.forEach((d) => { if (d.nature === "promesse" && d.statut === "affiche") d.statut = "valide_final"; });
    // Quelques projets choisis et messages pour le micro (démo)
    const micros = ["Une invocation pour mon père, malade.", "Saluer la famille Haddad, table 9, qui fête ses 20 ans de mariage.", "Une douaa pour les enfants de Gaza."];
    db.dons.forEach((d, i) => { if (i % 3 === 1) d.projet = db.reglages.projets[i % 5]; if ([2, 9, 14, 17].includes(i)) d.micro = micros[i % 3]; });
    [[1500, 5, "F-031"], [300, 9, ""]].forEach(([m, tb, fo]) => db.dons.push({ id: ++id, reference: "MAN-" + Math.random().toString(36).slice(2, 8).toUpperCase(), cree_le: t(20), nature: "don", canal: "manuel",
      montant_eur: m, moyen: "cheque", table_num: tb, numero_formulaire: fo || null, statut: "saisie_regie", commentaire: "Enveloppe remise à la régie" }));
    const histo = (don_id, action, apres) => db.historique.push({ id: db.historique.length + 1, le: new Date().toISOString(), don_id, qui: "Démo (" + ROLES[Equipe.role] + ")", action, apres });
    const exiger = (roles) => { if (Equipe.role !== "admin" && !roles.includes(Equipe.role)) throw new Error("Accès refusé pour le rôle " + ROLES[Equipe.role]); };
    db.archives = [];
    db.affectations = [{ table_num: 2, user_id: "demo-1" }, { table_num: 5, user_id: "demo-1" }, { table_num: 9, user_id: "demo-2" }];
    db.comptes = [["ben@exemple.fr", "Ben", "admin"], ["samia@exemple.fr", "Samia", "benevole"], ["karim@exemple.fr", "Karim", "responsable"], ["regie@exemple.fr", "Régie", "regie"], ["nouveau@exemple.fr", null, null]]
      .map(([email, nom, role], i) => ({ user_id: "demo-" + i, email, nom, role, cree_le: new Date(now - (5 - i) * 864e5).toISOString(), derniere_connexion: role ? new Date(now - i * 36e5).toISOString() : null }));
    const rpc = {
      modifier_don({ p_id, p }) { exiger(["benevole", "responsable", "regie"]); const d = db.dons.find((x) => x.id === p_id);
        if (!["enregistre", "valide_benevole"].includes(d.statut)) throw new Error("Don déjà validé en final : modification impossible");
        const map = { montant: "montant_eur", table: "table_num", recu: "recu_fiscal" };
        for (const [k, v] of Object.entries(p)) d[map[k] || k] = k === "montant" ? +v : k === "table" ? (v === "" ? null : +v) : v;
        d.modifie_le = new Date().toISOString(); histo(p_id, "modification", p); },
      valider_benevole({ p_id }) { exiger(["benevole", "responsable", "regie"]); const d = db.dons.find((x) => x.id === p_id); if (d.statut !== "enregistre") throw new Error("Don déjà traité");
        Object.assign(d, { statut: "valide_benevole", benevole_le: new Date().toISOString(), benevole_par: "Démo (" + ROLES[Equipe.role] + ")" }); histo(p_id, "validation_benevole"); },
      valider_final({ p_id }) { exiger(["responsable", "regie"]); const d = db.dons.find((x) => x.id === p_id); if (d.statut !== "valide_benevole") throw new Error("Le don doit d'abord être validé par un bénévole");
        Object.assign(d, { statut: "valide_final", valide_le: new Date().toISOString(), valide_par: "Démo (" + ROLES[Equipe.role] + ")" }); histo(p_id, "validation_finale"); },
      modifier_annonce({ p_id, p }) { exiger(["benevole", "responsable", "regie"]); const d = db.dons.find((x) => x.id === p_id); if (!d) throw new Error("Don introuvable");
        if (["annule", "paiement_echoue"].includes(d.statut)) throw new Error("Don supprimé : modification impossible");
        const avant = { micro: d.micro || null, projet: d.projet || null };
        if ("micro" in p) d.micro = String(p.micro || "").trim().slice(0, 500) || null;
        if ("projet" in p) d.projet = (db.reglages.projets || []).includes(p.projet) ? p.projet : null;
        d.modifie_le = new Date().toISOString(); db.historique.push({ id: db.historique.length + 1, le: d.modifie_le, don_id: p_id, qui: "Démo (" + ROLES[Equipe.role] + ")", action: "modification_annonce", avant, apres: { micro: d.micro || null, projet: d.projet || null } }); },
      annuler_don({ p_id, p_motif }) { exiger(["responsable", "regie"]); const m = String(p_motif || "").trim().slice(0, 300); if (!m) throw new Error("Indiquez le motif de la suppression"); const d = db.dons.find((x) => x.id === p_id); if (!["enregistre", "valide_benevole", "valide_final", "saisie_regie", "affiche"].includes(d.statut)) throw new Error("Don introuvable ou déjà supprimé"); Object.assign(d, { statut: "annule", affiche_le: null, annule_le: new Date().toISOString(), annule_par: "Démo (" + ROLES[Equipe.role] + ")", motif_annulation: m }); histo(p_id, "suppression", { motif: m }); },
      afficher_camembert({ p_id, p_oui }) { exiger(["regie", "responsable"]); const d = db.dons.find((x) => x.id === p_id);
        if (p_oui) { if (d.statut === "affiche") return; if (!["valide_final", "saisie_regie"].includes(d.statut)) throw new Error("Seuls les dons et promesses validés en final ou saisis par la régie peuvent être affichés"); Object.assign(d, { statut: "affiche", affiche_le: new Date().toISOString() }); }
        else { if (d.statut !== "affiche") return; Object.assign(d, { statut: d.canal === "manuel" ? "saisie_regie" : "valide_final", affiche_le: null }); }
        histo(p_id, "camembert", { affiche: p_oui }); },
      regler({ p }) { exiger(["regie", "responsable"]);
        if (p.noms_tables) p = { ...p, noms_tables: Object.fromEntries(Object.entries(p.noms_tables).map(([k, v]) => [k, String(v).trim().slice(0, 40)]).filter(([k, v]) => /^[1-9][0-9]{0,2}$/.test(k) && v)) };
        Object.assign(db.reglages, p);
        if ("nb_tables" in p) db.affectations = (db.affectations || []).filter((a) => a.table_num <= +p.nb_tables); histo(null, "reglages", p); },
      admin_affecter({ p_table, p_user_id }) { if (Equipe.role !== "admin") throw new Error("Accès refusé"); if (!(p_table >= 1 && p_table <= db.reglages.nb_tables)) throw new Error("Numéro de table invalide");
        db.affectations = (db.affectations || []).filter((a) => a.table_num !== p_table); if (p_user_id) db.affectations.push({ table_num: p_table, user_id: p_user_id }); histo(null, "affectation_table", { p_table, p_user_id }); },
      admin_mode_demo({ p_oui }) { if (Equipe.role !== "admin") throw new Error("Accès refusé"); if (p_oui && db.reglages.gala_demarre) throw new Error("Verrouillé : mode de sécurité du gala actif"); db.reglages.mode_demo = p_oui; },
      admin_paiement({ p }) { if (Equipe.role !== "admin") throw new Error("Accès refusé");
        if ("mode" in p && !["test", "live"].includes(p.mode)) throw new Error("Mode de paiement invalide");
        if (p.mode === "test" && db.reglages.gala_demarre) throw new Error("Verrouillé : mode de sécurité du gala actif, le paiement est forcément en mode réel");
        if ("actif" in p) db.reglages.paiement_en_ligne = !!p.actif; if ("mode" in p) db.reglages.paiement_mode = p.mode; histo(null, "paiement", p); },
      admin_gala({ p_oui, p_confirmation }) { if (Equipe.role !== "admin") throw new Error("Accès refusé");
        if (p_oui) { if (p_confirmation !== "ACTIVER LE MODE SECURITE") throw new Error("Phrase de confirmation incorrecte"); if (db.reglages.gala_demarre) return;
          Object.assign(db.reglages, { gala_demarre: true, gala_demarre_le: new Date().toISOString(), paiement_mode: "live", mode_demo: false }); }
        else { if (p_confirmation !== "ARRETER LE MODE SECURITE") throw new Error("Phrase de confirmation incorrecte"); Object.assign(db.reglages, { gala_demarre: false, gala_demarre_le: null }); }
        histo(null, "gala", { demarre: p_oui }); },
      modifier_saisie_regie({ p_id, p }) { exiger(["regie", "responsable"]); const d = db.dons.find((x) => x.id === p_id);
        if (!d || d.canal !== "manuel") throw new Error("Seules les saisies manuelles de la régie sont modifiables ici");
        if (d.statut === "annule") throw new Error("Don supprimé : modification impossible");
        if ("montant" in p && !(+p.montant >= 1)) throw new Error("Montant invalide");
        if ("nature" in p && !["don", "promesse"].includes(p.nature)) throw new Error("Type invalide");
        const map = { montant: "montant_eur", table: "table_num", le: "cree_le" };
        for (const [k, v] of Object.entries(p)) { if (k === "le" && !v) continue; d[map[k] || k] = k === "montant" ? +v : k === "table" ? (v === "" ? null : +v) : (v === "" ? null : v); }
        if (p.nature === "promesse" && d.statut === "affiche") d.statut = "saisie_regie";
        if (d.nature !== "promesse") d.date_promesse = null;
        d.modifie_le = new Date().toISOString(); histo(p_id, "modification_saisie_regie", p); },
      saisie_manuelle({ p }) { exiger(["regie", "responsable"]); if (!p.montant) throw new Error("Montant obligatoire"); const prom = p.nature === "promesse";
        const d = { id: ++id, reference: (prom ? "PRO-" : "MAN-") + Math.random().toString(36).slice(2, 8).toUpperCase(), cree_le: p.le || new Date().toISOString(), nature: prom ? "promesse" : "don", canal: "manuel",
          montant_eur: +p.montant, moyen: p.moyen || null, table_num: p.table ? +p.table : null, numero_formulaire: p.numero_formulaire || null, prenom: p.prenom || null, nom: p.nom || null, email: p.email || null, telephone: p.telephone || null,
          adresse: p.adresse || null, commentaire: p.commentaire || null, statut: "saisie_regie", date_promesse: p.date_promesse || null,
          projet: (db.reglages.projets || []).includes(p.projet) ? p.projet : null, micro: String(p.micro || "").trim().slice(0, 500) || null };
        db.dons.push(d); histo(d.id, "saisie_manuelle", p); return d.reference; },
      reinitialiser_dons({ p_confirmation }) { if (Equipe.role !== "admin") throw new Error("Accès refusé"); if (db.reglages.gala_demarre) throw new Error("Remise à zéro verrouillée : mode de sécurité du gala actif"); if (p_confirmation !== "REMETTRE A ZERO") throw new Error("Phrase de confirmation incorrecte");
        const res = { lot: "demo-" + Date.now(), dons: db.dons.length, paiements: 0, emails: 0, historique: db.historique.length };
        db.archives.push({ lot: res.lot, le: new Date().toISOString(), par: "Démo (Admin)", dons: db.dons.length });
        db.dons.length = 0; db.historique.length = 0; db.reglages.mode_promesses = false; histo(null, "remise_a_zero", res); return res; },
      admin_comptes() { if (Equipe.role !== "admin") throw new Error("Accès refusé"); return db.comptes.map((c) => ({ ...c })); },
      admin_definir_role({ p_user_id, p_nom, p_role }) { if (Equipe.role !== "admin") throw new Error("Accès refusé"); const c = db.comptes.find((x) => x.user_id === p_user_id);
        if (p_role && !String(p_nom || "").trim()) throw new Error("Nom obligatoire"); Object.assign(c, { nom: p_role ? p_nom.trim() : null, role: p_role || null }); histo(null, "compte", { p_user_id, p_nom, p_role }); },
      archives_resume() { if (Equipe.role !== "admin") throw new Error("Accès refusé"); return db.archives.slice().reverse(); },
      camembert() { const r = db.reglages; const sel = db.dons.filter((d) => d.statut !== "annule" && ((d.nature === "don" && d.statut === "affiche") || (d.nature === "promesse" && d.statut === "affiche" && r.mode_promesses)));
        const s = (n) => sel.filter((d) => d.nature === n);
        return { objectif: r.objectif_eur, mode_promesses: r.mode_promesses, son_ecran: r.son_ecran !== false, paillettes: r.paillettes !== false, dons_total: s("don").reduce((a, d) => a + d.montant_eur, 0), dons_nb: s("don").length,
          promesses_total: s("promesse").reduce((a, d) => a + d.montant_eur, 0), promesses_nb: s("promesse").length, tranches: sel.map((d) => ({ montant: d.montant_eur, nature: d.nature })) }; },
    };
    // Base démo partagée entre les onglets de ce navigateur (régie → grand écran, etc.).
    const CLE = "demo-db";
    const caler = () => { id = Math.max(0, ...db.dons.map((d) => d.id)); };
    const charger = () => {
      try { const v = JSON.parse(localStorage.getItem(CLE) || "null");
        if (v && Date.now() - v.t < 12 * 3600e3) { Object.keys(db).forEach((k) => { if (k in v.db) db[k] = v.db[k]; }); caler(); return true; } } catch (e) { /* ignorée */ }
      return false;
    };
    const sauver = () => { try { localStorage.setItem(CLE, JSON.stringify({ t: Date.now(), db })); } catch (e) { /* plein */ } };
    if (!charger()) sauver();
    return { db, rpc, fabrique, charger, sauver };
  }

  // ---------- Équipe ----------
  const Equipe = {
    DEMO, esc, eur, heure, dateHeure, MOYENS, ROLES, ETATS, toast, Drawer, Son, versEmail, identifiant, choixMoyen, choixTable, iconeMoyen, bascule, htmlBascule, iconeCorbeille, confirmer,
    sb: null, role: null, nom: null, dons: [], reglages: {}, affectations: [],
    // Tables attribuées au compte connecté (affectation des tables, page admin).
    // Tables : le numéro est toujours affiché, le nom (facultatif, réglé dans l'admin) s'ajoute à côté.
    nomTable(n) { return n == null ? "" : String(this.reglages?.noms_tables?.[n] || ""); },
    libTable(n) { if (n == null || n === "") return "—"; const nm = this.nomTable(n); return `Table ${n}${nm ? " · " + nm : ""}`; },
    htmlTable(n) { if (n == null || n === "" || n === "∅") return "Sans table"; const nm = this.nomTable(n); return `<span class="tlib">Table ${esc(n)}${nm ? `<span class="tnom"> · ${esc(nm)}</span>` : ""}</span>`; },
    // ---------- Projet et message pour le micro ----------
    projets() { return Array.isArray(this.reglages?.projets) ? this.reglages.projets : []; },
    htmlProjet(d) { return d && d.projet ? `<span class="tag projet" title="Projet soutenu">📌 ${esc(d.projet)}</span>` : ""; },
    // Icône vive : le donateur veut une invocation / un message au micro. Un appui ouvre le détail (data-mic).
    htmlMicro(d) { return d && d.micro ? `<span class="mic" role="button" tabindex="0" data-mic="${d.id}" title="Message pour le micro : appuyez pour lire" aria-label="Message pour le micro">🎤</span>` : ""; },
    async ouvrirMicro(id, { retour } = {}) {
      const d = this.dons.find((x) => x.id === id); if (!d) return;
      const h = (await this.historique(id)).filter((x) => x.action === "modification_annonce");
      const nom = [d.prenom, d.nom].filter(Boolean).join(" ") || d.raison_sociale || "Donateur";
      const lecture = ["annule", "paiement_echoue"].includes(d.statut);
      const corps = `<div class="micbox"><div class="micqui"><b>${esc(nom)}</b> · ${esc(this.libTable(d.table_num))} · ${eur(d.montant_eur)}${d.projet ? ` · 📌 ${esc(d.projet)}` : ""}</div>
        <div class="mictxt">${d.micro ? esc(d.micro).replace(/\n/g, "<br>") : '<span class="muted">Aucun message pour le micro.</span>'}</div></div>
        ${lecture ? '<p class="muted" style="font-size:13px">Don supprimé : le message ne peut plus être modifié.</p>' : `<details class="micedit"${d.micro ? "" : " open"}><summary>${d.micro ? "Modifier le message ou le projet" : "Ajouter un message ou un projet"}</summary>
        <form id="micF" style="display:grid;gap:10px;margin-top:10px">
          <div><label class="f" for="micT">Message pour le micro / invocation</label><textarea id="micT" maxlength="500" rows="4">${esc(d.micro || "")}</textarea></div>
          <div><label class="f" for="micP">Projet soutenu</label><select id="micP"><option value="">Aucun projet précis</option>${[...new Set([...this.projets(), ...(d.projet ? [d.projet] : [])])].map((p) => `<option${p === d.projet ? " selected" : ""}>${esc(p)}</option>`).join("")}</select></div>
          <button class="btn primary" type="submit">Enregistrer</button><span class="muted" style="font-size:12px">Chaque modification est gardée dans l'historique ci-dessous.</span></form></details>`}
        <div class="histo"><b>Modifications</b>${h.map((x) => `<div>${dateHeure(x.le)} · ${esc(x.qui)}${x.avant ? ` · avant : « ${esc(x.avant.micro || "—")} »${x.avant.projet !== x.apres?.projet ? ` (projet ${esc(x.avant.projet || "aucun")} → ${esc(x.apres?.projet || "aucun")})` : ""}` : ""}</div>`).join("") || "<div>Aucune modification.</div>"}</div>`;
      Drawer.ouvrir("🎤 Message pour le micro", corps, retour ? `<button class="btn" id="micRetour" type="button">‹ Retour à la fiche</button>` : "");
      if (retour) $("#micRetour").onclick = retour;
      const f = $("#micF"); if (!f) return;
      Drawer.garde = () => ($("#micT").value.trim() !== (d.micro || "")) || ($("#micP").value !== (d.projet || ""));
      f.onsubmit = async (e) => { e.preventDefault(); const p = {};
        if ($("#micT").value.trim() !== (d.micro || "")) p.micro = $("#micT").value.trim();
        if ($("#micP").value !== (d.projet || "")) p.projet = $("#micP").value;
        if (!Object.keys(p).length) { toast("Aucune modification"); return; }
        if (!(await this.rpc("modifier_annonce", { p_id: id, p })).error) { toast("Message enregistré ✓"); this.ouvrirMicro(id, { retour }); } };
    },
    // Supprimer un don (motif obligatoire) : utilisé par la régie. Le don passe dans « Supprimés » (suivi).
    supprimerDon(id) {
      const d = this.dons.find((x) => x.id === id); if (!d) return;
      const nom = [d.prenom, d.nom].filter(Boolean).join(" ") || d.raison_sociale || "—";
      Drawer.ouvrir(`Supprimer · ${d.reference}`, `<p style="margin-top:0"><b>${eur(d.montant_eur)}</b> · ${esc(nom)} · ${esc(this.libTable(d.table_num))}${d.statut === "affiche" ? "<br><span class=\"muted\">Ce don est affiché sur le grand écran : il en sera retiré.</span>" : ""}</p>
        <label class="f" for="supM">Pourquoi supprimer ce don ? (obligatoire)</label><input id="supM" maxlength="300" placeholder="ex. doublon, erreur de saisie, donateur parti">
        <p class="muted" style="font-size:13px">Le don reste visible dans « Supprimés » (page de suivi), avec votre nom, l'heure et le motif.</p>`,
        `<button class="btn danger" id="supOk" type="button">Supprimer le don</button><button class="btn" id="supNon" type="button">Annuler</button>`);
      $("#supNon").onclick = () => Drawer.fermer();
      $("#supOk").onclick = async () => { const m = $("#supM").value.trim(); if (!m) { $("#supM").focus(); toast("Indiquez le motif de la suppression", true); return; }
        if (!(await this.confirmerSuppression(d, m))) return;
        const ok = $("#supOk"); ok.disabled = true;
        if (!(await this.rpc("annuler_don", { p_id: id, p_motif: m })).error) { toast(d.nature === "promesse" ? "Promesse supprimée" : "Don supprimé"); Drawer.fermer(); } else ok.disabled = false; };
      $("#supM").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("#supOk").click(); } };
      setTimeout(() => $("#supM")?.focus(), 80);
    },
    // Fenêtre « Supprimer ce don ? » (régie et suivi), après la saisie du motif.
    confirmerSuppression(d, motif) {
      const prom = d.nature === "promesse", nom = [d.prenom, d.nom].filter(Boolean).join(" ") || d.raison_sociale || "";
      return confirmer({ titre: prom ? "Supprimer cette promesse ?" : "Supprimer ce don ?", oui: "Oui, supprimer", non: "Annuler",
        texte: `<b>${eur(d.montant_eur)}</b>${nom ? " · " + esc(nom) : ""}${d.table_num ? " · " + esc(this.libTable(d.table_num)) : ""}<br>Motif : « ${esc(motif)} »<br><br>`
          + `${prom ? "Elle sera retirée" : "Il sera retiré"} des totaux${d.statut === "affiche" ? " et du grand écran" : ""} et restera visible dans « Supprimés » (page de suivi).` });
    },
    mesTables() { return this.affectations.filter((a) => a.user_id === this._uid).map((a) => a.table_num).sort((x, y) => x - y); }, connu: new Set(), _demo: null,
    async rpc(nom, args = {}) {
      try {
        if (DEMO) { this._demo.charger(); const r = this._demo.rpc[nom](args); this._demo.sauver(); await this.recharger(); return { data: r }; }
        const { data, error } = await this.sb.rpc(nom, args);
        if (error) throw error;
        await this.recharger();
        return { data };
      } catch (e) { toast(e.message || "Erreur", true); window.Stats?.erreur(`${nom} : ${e.message || "Erreur"}`, { genre: "serveur" }); return { error: e }; }
    },
    async historique(donId) {
      if (DEMO) return this._demo.db.historique.filter((h) => h.don_id === donId).slice().reverse();
      const { data } = await this.sb.from("historique").select("*").eq("don_id", donId).order("le", { ascending: false });
      return data || [];
    },
    async camembert() {
      if (DEMO) return this._demo.rpc.camembert();
      const { data, error } = await this.sb.rpc("camembert"); if (error) throw error; return data;
    },
    statut(etat) {
      const p = $("#livePill"); if (!p) return;
      const t = { live: ["live", "En direct"], off: ["off", "Reconnexion…"], demo: ["demo", "Mode démo"] }[etat];
      p.className = "pill " + t[0]; p.innerHTML = "<i></i>" + t[1];
    },
    async recharger() {
      let dons, reglages;
      let affectations = [];
      if (DEMO) { dons = this._demo.db.dons.map((d) => ({ ...d })); reglages = { ...this._demo.db.reglages }; affectations = (this._demo.db.affectations || []).map((a) => ({ ...a }));
        this._uid = ((this._demo.db.comptes || []).find((c) => c.role === this.role) || {}).user_id || null; }   // démo : le compte fictif du rôle choisi
      else if (this.anonyme) {
        // Page publique sans compte : aucune donnée personnelle, seulement les réglages utiles à l'affichage.
        const { data: k, error } = await this.sb.rpc("camembert");
        if (error || !k) { this.statut("off"); return; }
        dons = []; reglages = { objectif_eur: k.objectif, mode_promesses: k.mode_promesses, son_ecran: k.son_ecran !== false, paillettes: k.paillettes !== false };
      }
      else {
        const [a, b, c] = await Promise.all([this.sb.from("dons").select("*").order("cree_le"), this.sb.from("reglages").select("*").single(), this.sb.from("affectations").select("table_num, user_id")]);
        if (a.error || b.error) { this.statut("off"); return; }
        dons = a.data; reglages = b.data; affectations = c.error ? [] : c.data;   // table absente tant que le schéma n'est pas relancé
      }
      this.affectations = affectations;
      // Un paiement en ligne en attente n'est pas encore un don : il ne « sonne » qu'une fois payé (ou passé au terminal).
      // Paiement en ligne échoué / abandonné / expiré : le don n'est pas enregistré, mais il reste visible dans « Supprimés »
      // avec le motif écrit par la base (Ben 12/12). Côté écran, il est traité comme un don supprimé.
      dons = (dons || []).map((d) => d.statut === "paiement_echoue" ? { ...d, statut: "annule", echec_paiement: true, annule_par: d.annule_par || "Paiement en ligne (Mollie)",
        annule_le: d.annule_le || d.modifie_le || d.cree_le, motif_annulation: d.motif_annulation || "Échec du paiement en ligne Mollie. Aucun débit, don non enregistré." } : d);
      const reels = dons.filter((d) => d.statut !== "attente_paiement" && !d.echec_paiement), premier = !this._vu; this._vu = true;
      const nouveaux = premier ? [] : reels.filter((d) => !this.connu.has(d.id));
      reels.forEach((d) => this.connu.add(d.id));
      this.dons = dons; this.reglages = reglages;
      this._rendu?.({ nouveaux });
      if (nouveaux.length && this._alerte !== false) {
        Son.jouer();
        nouveaux.forEach((d) => toast(`${d.nature === "promesse" ? "Nouvelle promesse" : "Nouveau don"} : ${eur(d.montant_eur)}${d.table_num ? " · " + this.libTable(d.table_num) : ""}`));
      }
    },
    // Regroupe les événements rapprochés (plusieurs dons dans la même seconde) en une seule relecture.
    planifier() { clearTimeout(this._t); this._t = setTimeout(() => this.recharger(), 250); },
    barreHtml(titre) {
      return `<div class="bar"><h1>${esc(titre)}</h1><span class="pill" id="livePill"><i></i>Connexion…</span>` +
        (DEMO ? (SANS_BASE ? "" : `<span class="pill demo" title="Activé depuis la page admin">Démo : données fictives</span>`) + `<label class="pill demo">Rôle démo <select id="demoRole" style="min-height:0;height:auto;padding:2px 6px;width:auto;border:0;background:transparent;font:inherit;color:inherit;-webkit-appearance:menulist;appearance:auto">${Object.entries(ROLES).filter(([k]) => this._roles.includes(k) || k === "admin").map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>`
              : "") +   // hors démo : pas de rappel du rôle (le compte est en bas de la barre latérale)
        (this._rafraichir ? `<button class="btn icone" type="button" id="refreshBtn" title="Rafraîchir" aria-label="Rafraîchir les données"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : "") +
        `<button class="btn" type="button" id="sonBtn" aria-pressed="true"></button>` +
        `</div>`;   // déconnexion : en bas de la barre latérale
    },
    brancherBarre() {
      majBoutonSon();
      const rb = $("#refreshBtn");
      if (rb) rb.onclick = async () => { rb.classList.add("tourne"); rb.disabled = true;
        try { if (DEMO) this._demo.charger(); await this.recharger(); toast("Données à jour"); } finally { setTimeout(() => { rb.classList.remove("tourne"); rb.disabled = false; }, 500); } };
      $("#sonBtn").onclick = () => { if (Son.actif && !Son.pret()) { Son.debloquer(); setTimeout(() => Son.jouer(), 60); } else { Son.actif = !Son.actif; Son.memoriser(); Son.debloquer(); if (Son.actif) setTimeout(() => Son.jouer(), 60); } majBoutonSon(); };
      if (DEMO) { const s = $("#demoRole"); s.value = this.role; s.onchange = () => { this.role = s.value; localStorage.setItem("demo-role", s.value); window.Nav?.maj(this.role, false); this._rendu?.({ nouveaux: [], role: true }); }; }
    },
    async connexion(racine) {
      return new Promise((resolve) => {
        racine.innerHTML = `<div class="card login"><h1>Espace équipe</h1><p class="muted">Connectez-vous avec le compte qui vous a été remis.</p>
          <form id="loginF"><div><label class="f" for="lmail">E-mail ou identifiant</label><input id="lmail" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>
          <div><label class="f" for="lpass">Mot de passe</label><input id="lpass" type="password" autocomplete="current-password" required></div>
          <div class="err" id="lerr" aria-live="polite"></div><button class="btn primary" type="submit">Se connecter</button></form></div>`;
        $("#loginF").onsubmit = async (e) => {
          e.preventDefault(); $("#lerr").textContent = "";
          const { error } = await this.sb.auth.signInWithPassword({ email: versEmail($("#lmail").value), password: $("#lpass").value });
          if (error) { $("#lerr").textContent = "Identifiant ou mot de passe incorrect."; return; }
          resolve();
        };
      });
    },
    // Point d'entrée d'une page équipe.
    // son : profil sonore de la page (suivi, regie, ecran, admin). L'admin a accès à toutes les pages.
    // vraieBase : la page ignore le mode démo de l'admin (page admin, pour pouvoir le couper).
    // Mise à jour automatique : release.sh écrit version.json à chaque publication. Toutes les 30 s (et au retour sur l'onglet),
    // la page relit ce fichier ; si la version a changé, elle se recharge dès qu'on n'est pas en train de saisir
    // (aucune fenêtre ouverte, aucun champ en cours de frappe, aucun formulaire rempli).
    surveillerVersion() {
      if (!/^https?:$/.test(location.protocol) || this._vTimer) return;
      let initiale = null, enAttente = false;
      const occupe = () => Drawer.ouvert() || document.activeElement?.matches?.("input, textarea, select")
        || [...document.querySelectorAll("form input:not([type=checkbox]):not([type=hidden]):not([readonly]), form textarea")].some((el) => el.value && el.value !== el.defaultValue && el.offsetParent);
      const verifier = async () => {
        try { const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" }); if (!r.ok) return; const v = (await r.json()).version;
          if (!initiale) { initiale = v; return; }
          if (v && v !== initiale) enAttente = v;
        } catch (e) { return; }
        if (enAttente && !occupe()) { if (window.Stats?.recharger) window.Stats.recharger(enAttente); else location.reload(); }
      };
      verifier(); this._vTimer = setInterval(verifier, 30000);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) verifier(); });
    },
    // Alerte « paiement en ligne en panne » : 3 échecs ou plus en 10 minutes (Mollie injoignable, clé invalide…).
    // Encadré fermable (croix) ; il revient si de nouveaux échecs arrivent après la fermeture.
    surveillerPaiement(el) {
      if (!el) return; this._alerteEl = el;
      const verifier = async () => {
        const box = this._alerteEl; if (!box || !document.body.contains(box)) return;
        let k = null;
        try {
          if (DEMO) { const l = JSON.parse(localStorage.getItem("demo-stats") || "[]").filter((e) => e.type === "erreur" && e.detail?.genre === "paiement" && Date.now() - new Date(e.le) < 10 * 6e4);
            k = { nb: l.length, dernier: l.length ? l[l.length - 1].le : null }; }
          else if (this.sb) { const { data, error } = await this.sb.rpc("alerte_paiement"); if (!error) k = data; }
        } catch (e) { /* réessai à la minute suivante */ }
        const fermee = localStorage.getItem("alerte-paiement-fermee") || "";
        if (!k || k.nb < 3 || !k.dernier || k.dernier <= fermee) { box.innerHTML = ""; return; }
        box.innerHTML = `<div class="alerte-pay" role="alert"><button type="button" class="x" aria-label="Fermer l'alerte">×</button>
          <b>⚠️ Paiement en ligne en panne</b><p>${k.nb} échecs du paiement en ligne ces 10 dernières minutes (dernier à ${heure(k.dernier)}). Les donateurs ne peuvent pas payer en ligne : le site leur propose le terminal d'un bénévole ou un autre moyen de paiement.
          ${this.role === "admin" ? `Vérifiez Mollie (clés, compte) ou coupez le paiement en ligne dans <a href="admin.html#r_paiement">l'admin</a>.` : "Prévenez l'administrateur : il peut vérifier Mollie ou couper le paiement en ligne."}</p></div>`;
        box.querySelector(".x").onclick = () => { localStorage.setItem("alerte-paiement-fermee", k.dernier); box.innerHTML = ""; };
      };
      verifier(); clearInterval(this._apTimer); this._apTimer = setInterval(verifier, 60000);
    },
    // Filet de sécurité du paiement en ligne : si une notification Mollie s'est perdue, les pages suivi et régie
    // demandent toutes les minutes à la fonction « rapprocher » de relire les paiements en attente (un seul appareil le fait vraiment).
    rattrapagePaiements() {
      if (SANS_BASE || DEMO || this._rTimer) return;   // les pages appelantes ne lancent rien tant que personne n'est connecté ; « rapprocher » ne fait rien s'il n'y a pas de paiement en attente
      const appeler = async () => {
        try { const jeton = (await this.sb.auth.getSession()).data.session?.access_token; if (!jeton) return;
          await fetch(C.SUPABASE_URL.replace(/\/$/, "") + "/functions/v1/rapprocher", { method: "POST",
            headers: { "Content-Type": "application/json", apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + jeton }, body: "{}" });
        } catch (e) { /* réessai à la minute suivante */ }
      };
      setTimeout(appeler, 5000); this._rTimer = setInterval(appeler, 60000);
    },
    // publique : page lisible sans connexion (grand écran) ; sans compte, seuls les chiffres agrégés sont lus (fonction camembert).
    async demarrer({ titre, roles, racine, rendu, son = "suivi", alerte = true, vraieBase = false, rafraichir = false, publique = false }) {
      this._rendu = rendu; this._rafraichir = rafraichir; this._roles = roles; this._alerte = alerte; Son.regler(son);
      if (!SANS_BASE) {
        this.sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
        if (!vraieBase) { try { const { data } = await this.sb.rpc("mode_demo"); DEMO = data === true; } catch (e) { DEMO = false; } }
      }
      this.DEMO = DEMO;
      const permis = (r) => r === "admin" || roles.includes(r);
      if (DEMO) {
        this._demo = baseDemo();
        const memo = localStorage.getItem("demo-role");
        this.role = permis(memo) ? memo : roles.filter((r) => r !== "admin").pop() || "admin";
        this.nom = "Démo";
      } else {
        let { data: { session } } = await this.sb.auth.getSession();
        if (!session && !publique) { await this.connexion(racine); session = (await this.sb.auth.getSession()).data.session; }
        // Nom du profil : filtrer sur son propre compte (la régie et l'admin peuvent lire tous les profils).
        const [{ data: role }, { data: prof }] = session || !publique ? await Promise.all([this.sb.rpc("mon_role"), this.sb.from("profils").select("nom").eq("user_id", session?.user?.id || "00000000-0000-0000-0000-000000000000").maybeSingle()]) : [{ data: null }, { data: null }];
        this.role = role; this.nom = prof?.nom || "";
        const user = (await this.sb.auth.getSession()).data.session?.user;
        this._uid = user?.id || null;
        // Nom affiché à côté de « Déconnexion » : nom du profil, sinon identifiant, sinon e-mail.
        const mail = user?.email || "";
        this.compte = this.nom || (mail.endsWith("@" + DOMAINE_IDENTIFIANT) ? mail.slice(0, -DOMAINE_IDENTIFIANT.length - 1) : mail);
        if (publique && (!role || !permis(role))) { this.anonyme = true; this.role = null; }
        else if (!role || !permis(role)) {
          racine.innerHTML = `<div class="card login"><h1>Accès refusé</h1><p class="muted">Votre compte n'a pas accès à cette page (${esc(ROLES[role] || "aucun rôle")}). Demandez à la régie.</p><button class="btn" id="lo2">Changer de compte</button></div>`;
          $("#lo2").onclick = async () => { await this.sb.auth.signOut(); location.reload(); };
          window.Nav?.maj(role, true, this.compte);
          return false;
        }
      }
      // Barre latérale : Statistiques selon le rôle, Déconnexion si connecté.
      if (DEMO) window.Nav?.maj(this.role, false);
      else { try { if (this.anonyme) { localStorage.removeItem("equipe-role"); localStorage.removeItem("equipe-compte"); } else { localStorage.setItem("equipe-role", this.role); localStorage.setItem("equipe-compte", this.compte || ""); } } catch (e) { /* ignoré */ } window.Nav?.maj(this.anonyme ? null : this.role, !!this._uid, this.compte); }
      this.surveillerVersion();
      if (son === "suivi" || son === "regie") this.rattrapagePaiements();
      racine.innerHTML = this.barreHtml(titre) + `<div id="contenu"></div>`;
      this.brancherBarre();
      await this.recharger();
      if (DEMO) {
        this.statut("demo");
        // Un don fictif toutes les 25 s (un seul onglet le crée), et mise à jour quand un autre onglet modifie la base démo.
        setInterval(() => { this._demo.charger(); const t = +localStorage.getItem("demo-gen") || 0;
          if (Date.now() - t > 24000) { localStorage.setItem("demo-gen", Date.now()); this._demo.db.dons.push(this._demo.fabrique(0)); this._demo.sauver(); }
          this.recharger(); }, 25000);
        addEventListener("storage", (e) => { if (e.key === "demo-db") { this._demo.charger(); this.recharger(); } });
      } else {
        this.sb.channel("equipe")
          .on("postgres_changes", { event: "*", schema: "public", table: "dons" }, () => this.planifier())
          .on("postgres_changes", { event: "*", schema: "public", table: "reglages" }, () => this.planifier())
          .on("postgres_changes", { event: "*", schema: "public", table: "affectations" }, () => this.planifier())
          .subscribe((s) => { this.statut(s === "SUBSCRIBED" ? "live" : "off"); if (s === "SUBSCRIBED") this.recharger(); });
        setInterval(() => this.recharger(), (C.RELECTURE_SECONDES || 30) * 1000);
        addEventListener("online", () => this.recharger());
        document.addEventListener("visibilitychange", () => { if (!document.hidden) this.recharger(); });
      }
      return true;
    },
  };
  window.Equipe = Equipe;
  // Icône 🎤 (data-mic) : ouvre le message pour le micro, avant le clic de la ligne qui la contient.
  const ouvrirMic = (e) => { const m = e.target.closest?.("[data-mic]"); if (!m) return false; e.preventDefault(); e.stopPropagation(); Equipe.ouvrirMicro(+m.dataset.mic); return true; };
  document.addEventListener("click", ouvrirMic, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") ouvrirMic(e); }, true);
})();
