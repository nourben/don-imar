// Sélecteur de date (et d'heure) moderne, sans dépendance, utilisé par la régie et la page de promesse.
// DateHeure.monter(input, { heure: true }) : l'<input> d'origine devient caché et garde la valeur
// (« AAAA-MM-JJTHH:MM » avec l'heure, « AAAA-MM-JJ » sans). input.min (« AAAA-MM-JJ ») est respecté.
// Heure : horloge, d'abord les heures puis les minutes (on peut glisser le doigt) ; « Maintenant » donne l'heure exacte.
// Écrire input.value met l'affichage à jour ; choisir une date déclenche « input » et « change » sur l'input.
(function () {
  const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const JOURS = ["L", "M", "M", "J", "V", "S", "D"];
  const p2 = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const CSS = `
.dh-btn{width:100%;display:flex;align-items:center;gap:10px;text-align:left;font:16px Inter,system-ui,sans-serif;color:var(--ink,#16201a);background:#fff;border:1.5px solid var(--line,#e3e6e1);border-radius:12px;padding:0 14px;min-height:48px;cursor:pointer}
.dh-btn:focus-visible,.dh-btn[aria-expanded=true]{outline:3px solid color-mix(in srgb,var(--dh,#014b94) 25%,transparent);border-color:var(--dh,#014b94)}
.dh-btn svg{flex:none;color:var(--dh,#014b94)}.dh-btn .dh-v{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dh-btn .dh-ph{color:var(--mute,#5d6a62)}
.dh-pop{position:absolute;z-index:1000;background:#fff;border:1px solid var(--line,#e3e6e1);border-radius:16px;box-shadow:0 18px 50px rgba(10,30,60,.22);padding:14px;font:14px Inter,system-ui,sans-serif;color:var(--ink,#16201a);display:flex;flex-direction:column;gap:12px;animation:dhIn .14s ease-out}
@keyframes dhIn{from{opacity:0;transform:translateY(-4px) scale(.98)}to{opacity:1;transform:none}}
.dh-main{display:flex;gap:14px}
.dh-cal{width:266px}
.dh-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}
.dh-head b{font:700 16px Outfit,Inter,sans-serif;text-transform:capitalize}
.dh-nav{width:34px;height:34px;border:0;border-radius:10px;background:var(--soft,#eaf1fa);color:var(--dh,#014b94);font-size:18px;cursor:pointer}
.dh-nav:hover{background:color-mix(in srgb,var(--dh,#014b94) 15%,#fff)}
.dh-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center}
.dh-grid i{font-style:normal;font-size:12px;color:var(--mute,#5d6a62);padding:4px 0;font-weight:600}
.dh-grid button{height:36px;border:0;border-radius:10px;background:transparent;font:500 14px Inter,sans-serif;color:inherit;cursor:pointer}
.dh-grid button:hover:not(:disabled){background:var(--soft,#eaf1fa)}
.dh-grid button.auj{box-shadow:inset 0 0 0 1.5px var(--dh,#014b94);font-weight:700}
.dh-grid button.sel{background:var(--dh,#014b94);color:#fff;font-weight:700}
.dh-grid button:disabled{color:#c3c9c5;cursor:default}
.dh-grid .hors{visibility:hidden}
.dh-time{display:flex;flex-direction:column;align-items:center;gap:10px;border-left:1px solid var(--line,#e3e6e1);padding-left:14px;width:250px}
.dh-hm{display:flex;align-items:flex-start;gap:4px}
.dh-seg{display:grid;justify-items:center;gap:2px;border:2px solid transparent;border-radius:12px;background:#f1f4f8;padding:4px 12px 5px;cursor:pointer;color:var(--ink,#16201a);font:800 34px/1 Outfit,Inter,sans-serif;min-width:78px}
.dh-seg small{font:600 11px Inter,sans-serif;color:var(--mute,#5d6a62);text-transform:uppercase;letter-spacing:.06em}
.dh-seg[aria-pressed=true]{background:color-mix(in srgb,var(--dh,#014b94) 12%,#fff);border-color:var(--dh,#014b94);color:var(--dh,#014b94)}
.dh-seg[aria-pressed=true] small{color:var(--dh,#014b94)}
.dh-hm>span{font:800 34px/1 Outfit,sans-serif;color:var(--mute,#5d6a62);padding-top:4px}
.dh-dial{position:relative;width:224px;height:224px;border-radius:50%;background:#f1f4f8;touch-action:none;user-select:none;-webkit-user-select:none;cursor:pointer;flex:none}
.dh-dial svg{position:absolute;inset:0;pointer-events:none}
.dh-dial button{position:absolute;width:34px;height:34px;margin:-17px 0 0 -17px;border:0;border-radius:50%;background:transparent;font:600 14px Inter,system-ui,sans-serif;color:var(--ink,#16201a);cursor:pointer;padding:0;z-index:1}
.dh-dial button.in{font-size:12.5px;color:var(--mute,#5d6a62);width:30px;height:30px;margin:-15px 0 0 -15px}
.dh-dial button.sel{background:var(--dh,#014b94);color:#fff}
.dh-aide{font-size:12px;color:var(--mute,#5d6a62);text-align:center;min-height:16px}
.dh-foot{display:flex;gap:8px;align-items:center;border-top:1px solid var(--line,#e3e6e1);padding-top:12px}
.dh-foot .dh-res{flex:1;font-weight:600;color:var(--dh,#014b94)}
.dh-foot button{border:1.5px solid var(--line,#e3e6e1);background:#fff;border-radius:10px;min-height:38px;padding:0 14px;font:600 14px Inter,sans-serif;cursor:pointer;color:inherit}
.dh-foot .dh-ok{background:var(--dh,#014b94);border-color:var(--dh,#014b94);color:#fff}
.dh-scrim{position:fixed;inset:0;background:rgba(10,20,40,.35);z-index:999}
@media (max-width:560px){
  .dh-pop{position:fixed;left:0!important;right:0;bottom:0;top:auto!important;border-radius:20px 20px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom));max-height:92dvh;overflow-y:auto}
  .dh-main{flex-direction:column;align-items:stretch}.dh-cal{width:auto}
  .dh-time{border-left:0;padding-left:0;border-top:1px solid var(--line,#e3e6e1);padding-top:10px;width:auto}
}`;
  const ICO = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
  let ouvert = null;

  function format(v, heure) {
    if (!v) return "";
    const [d, h] = v.split("T"); const [a, m, j] = d.split("-").map(Number); if (!a) return v;
    const txt = new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long", year: "numeric" });
    return heure && h ? `${txt} · ${h.slice(0, 5)}` : txt;
  }

  function fermer() {
    if (!ouvert) return;
    ouvert.pop.remove(); ouvert.scrim?.remove(); ouvert.btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", ouvert.dehors, true); document.removeEventListener("keydown", ouvert.clavier, true);
    removeEventListener("resize", ouvert.placer); removeEventListener("scroll", ouvert.placer, true);
    const b = ouvert.btn; ouvert = null; b.focus({ preventScroll: true });
  }

  function ouvrir(input, btn, o) {
    if (ouvert) { const meme = ouvert.btn === btn; fermer(); if (meme) return; }
    const v = input.value || "", [dv, hv] = v.split("T");
    const now = new Date();
    let sel = dv ? dv : null;
    let hh = hv ? +hv.slice(0, 2) : now.getHours(), mm = hv ? +hv.slice(3, 5) : now.getMinutes(), etape = "h";
    let vue = sel ? new Date(+sel.slice(0, 4), +sel.slice(5, 7) - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
    const pop = document.createElement("div"); pop.className = "dh-pop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", o.heure ? "Choisir la date et l'heure" : "Choisir la date");
    const mobile = matchMedia("(max-width:560px)").matches;
    let scrim = null; if (mobile) { scrim = document.createElement("div"); scrim.className = "dh-scrim"; document.body.append(scrim); }
    document.body.append(pop);

    const valeur = () => sel ? (o.heure ? `${sel}T${p2(hh)}:${p2(mm)}` : sel) : "";
    const appliquer = () => { if (!sel) return; input.value = valeur(); input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true })); fermer(); };

    function rendre() {
      const min = input.min || "", auj = iso(now);
      const debut = (vue.getDay() + 6) % 7, nb = new Date(vue.getFullYear(), vue.getMonth() + 1, 0).getDate();
      let cases = JOURS.map((j) => `<i>${j}</i>`).join("") + "<span class='hors'></span>".repeat(debut);
      for (let j = 1; j <= nb; j++) {
        const d = iso(new Date(vue.getFullYear(), vue.getMonth(), j));
        cases += `<button type="button" data-d="${d}" class="${d === auj ? "auj " : ""}${d === sel ? "sel" : ""}"${min && d < min ? " disabled" : ""} aria-label="${format(d)}">${j}</button>`;
      }
      const col = (n, cur, k) => Array.from({ length: n }, (_, i) => `<button type="button" data-${k}="${i}" class="${i === cur ? "sel" : ""}">${p2(i)}</button>`).join("");
      pop.innerHTML = `<div class="dh-main"><div class="dh-cal"><div class="dh-head"><button type="button" class="dh-nav" data-n="-1" aria-label="Mois précédent">‹</button><b>${MOIS[vue.getMonth()]} ${vue.getFullYear()}</b><button type="button" class="dh-nav" data-n="1" aria-label="Mois suivant">›</button></div><div class="dh-grid">${cases}</div></div>`
        + (o.heure ? `<div class="dh-time"><div class="dh-hm"><button type="button" class="dh-seg" data-seg="h">${p2(hh)}<small>heures</small></button><span>:</span><button type="button" class="dh-seg" data-seg="m">${p2(mm)}<small>minutes</small></button></div><div class="dh-dial" role="group"></div><div class="dh-aide"></div></div>` : "")
        + `</div><div class="dh-foot"><span class="dh-res">${sel ? format(valeur(), o.heure) : "Choisissez un jour"}</span><button type="button" class="dh-now">${o.heure ? "Maintenant" : "Aujourd'hui"}</button>${o.heure ? '<button type="button" class="dh-ok">Valider</button>' : ""}</div>`;
      if (o.heure) majCadran();
    }
    // Horloge : d'abord les heures (1 à 12 à l'extérieur, 13 à 00 à l'intérieur), puis les minutes. L'élément en cours est encadré.
    const T = 224, C = T / 2, RE = 92, RI = 60;
    const pos = (i, r) => { const a = i / 12 * 2 * Math.PI; return [C + r * Math.sin(a), C - r * Math.cos(a)]; };
    function majCadran() {
      const dial = pop.querySelector(".dh-dial"); if (!dial) return;
      pop.querySelectorAll(".dh-seg").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.seg === etape)));
      const [bh, bm] = pop.querySelectorAll(".dh-seg"); bh.firstChild.nodeValue = p2(hh); bm.firstChild.nodeValue = p2(mm);
      let html = "", px, py;
      if (etape === "h") {
        for (let i = 0; i < 12; i++) { const v = i === 0 ? 12 : i, [x, y] = pos(i, RE); html += `<button type="button" data-hv="${v}" class="${hh === v ? "sel" : ""}" style="left:${x}px;top:${y}px">${v}</button>`; }
        for (let i = 0; i < 12; i++) { const v = i === 0 ? 0 : i + 12, [x, y] = pos(i, RI); html += `<button type="button" data-hv="${v}" class="in${hh === v ? " sel" : ""}" style="left:${x}px;top:${y}px">${p2(v)}</button>`; }
        [px, py] = pos(hh % 12, hh === 0 || hh > 12 ? RI : RE);
      } else {
        for (let i = 0; i < 12; i++) { const v = i * 5, [x, y] = pos(i, RE); html += `<button type="button" data-mv="${v}" class="${mm === v ? "sel" : ""}" style="left:${x}px;top:${y}px">${p2(v)}</button>`; }
        [px, py] = pos(mm / 5, RE);
      }
      dial.setAttribute("aria-label", etape === "h" ? "Choisir l'heure" : "Choisir les minutes");
      dial.innerHTML = `<svg viewBox="0 0 ${T} ${T}" width="${T}" height="${T}"><line x1="${C}" y1="${C}" x2="${px}" y2="${py}" stroke="var(--dh,#014b94)" stroke-width="2"/><circle cx="${C}" cy="${C}" r="4" fill="var(--dh,#014b94)"/><circle cx="${px}" cy="${py}" r="17" fill="var(--dh,#014b94)" opacity=".18"/></svg>` + html;
      pop.querySelector(".dh-aide").textContent = etape === "h" ? "Choisissez l'heure" : "Choisissez les minutes (appuyez sur l'heure pour la changer)";
      const res = pop.querySelector(".dh-res"); if (res && sel) res.textContent = format(valeur(), true);
    }
    const lirePoint = (e) => {
      const r = pop.querySelector(".dh-dial").getBoundingClientRect(), x = e.clientX - r.left - C, y = e.clientY - r.top - C;
      const ang = (Math.atan2(x, -y) + 2 * Math.PI) % (2 * Math.PI), dist = Math.hypot(x, y);
      if (etape === "h") { const i = Math.round(ang / (2 * Math.PI) * 12) % 12; hh = dist < (RE + RI) / 2 ? (i === 0 ? 0 : i + 12) : (i === 0 ? 12 : i); }
      else mm = Math.round(ang / (2 * Math.PI) * 60) % 60;
      if (!sel) sel = iso(now);
      majCadran();
    };
    let glisse = false;
    pop.addEventListener("pointerdown", (e) => { const d = e.target.closest(".dh-dial"); if (!d) return; e.preventDefault(); glisse = true; d.setPointerCapture?.(e.pointerId); lirePoint(e); });
    pop.addEventListener("pointermove", (e) => { if (glisse) lirePoint(e); });
    pop.addEventListener("pointerup", (e) => { if (!glisse) return; glisse = false; lirePoint(e); if (etape === "h") { etape = "m"; majCadran(); } });
    pop.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b || b.disabled) return;
      if (b.dataset.n) { vue = new Date(vue.getFullYear(), vue.getMonth() + +b.dataset.n, 1); rendre(); return; }
      if (b.dataset.d) { sel = b.dataset.d; if (!o.heure) { appliquer(); return; } rendre(); return; }
      if (b.dataset.seg) { etape = b.dataset.seg; majCadran(); return; }
      if (e.detail === 0 && b.dataset.hv != null) { hh = +b.dataset.hv; if (!sel) sel = iso(now); etape = "m"; majCadran(); pop.querySelector(".dh-dial button.sel, .dh-dial button")?.focus(); return; }
      if (e.detail === 0 && b.dataset.mv != null) { mm = +b.dataset.mv; if (!sel) sel = iso(now); majCadran(); pop.querySelector(".dh-ok")?.focus(); return; }
      if (b.classList.contains("dh-now")) { const n = new Date(); sel = iso(n); hh = n.getHours(); mm = n.getMinutes(); etape = "h"; if (input.min && sel < input.min) sel = input.min; vue = new Date(n.getFullYear(), n.getMonth(), 1); if (!o.heure) { appliquer(); return; } rendre(); return; }
      if (b.classList.contains("dh-ok")) appliquer();
    });
    const placer = () => {
      if (matchMedia("(max-width:560px)").matches) return;
      const r = btn.getBoundingClientRect(), h = pop.offsetHeight, w = pop.offsetWidth;
      const enHaut = r.bottom + h + 8 > innerHeight && r.top - h - 8 > 0;
      pop.style.top = (scrollY + (enHaut ? r.top - h - 6 : r.bottom + 6)) + "px";
      pop.style.left = (scrollX + Math.max(8, Math.min(r.left, innerWidth - w - 8))) + "px";
    };
    const dehors = (e) => { if (!pop.contains(e.target) && !btn.contains(e.target)) fermer(); };
    const clavier = (e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); fermer(); } else if (e.key === "Enter" && o.heure && sel && pop.contains(document.activeElement) && !document.activeElement.dataset.d) { e.preventDefault(); appliquer(); } };
    rendre(); placer();
    ouvert = { pop, scrim, btn, dehors, clavier, placer };
    btn.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", dehors, true); document.addEventListener("keydown", clavier, true);
    addEventListener("resize", placer); addEventListener("scroll", placer, true);
    setTimeout(() => (pop.querySelector(".dh-grid .sel") || pop.querySelector(".dh-grid .auj") || pop.querySelector(".dh-grid button:not(:disabled)"))?.focus({ preventScroll: true }), 30);
  }

  function monter(input, o = {}) {
    if (!input || input._dh) return input;
    if (!document.getElementById("dh-css")) { const s = document.createElement("style"); s.id = "dh-css"; s.textContent = CSS; document.head.prepend(s); }
    o = { heure: false, placeholder: o.heure ? "Choisir la date et l'heure" : "Choisir une date", ...o };
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "dh-btn"; btn.setAttribute("aria-haspopup", "dialog"); btn.setAttribute("aria-expanded", "false");
    if (input.id) { btn.id = input.id + "_btn"; document.querySelectorAll(`label[for="${input.id}"]`).forEach((l) => l.setAttribute("for", btn.id)); }
    input.type = "hidden"; input.after(btn);
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    const maj = () => { const v = desc.get.call(input); btn.innerHTML = ICO + (v ? `<span class="dh-v">${format(v, o.heure)}</span>` : `<span class="dh-v dh-ph">${o.placeholder}</span>`); };
    Object.defineProperty(input, "value", { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); maj(); } });
    input.focus = () => btn.focus();
    input.form?.addEventListener("reset", () => setTimeout(maj));
    btn.addEventListener("click", () => ouvrir(input, btn, o));
    input._dh = { maj, btn }; maj();
    return input;
  }
  window.DateHeure = { monter, fermer, format };
})();
