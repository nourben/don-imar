// Cartes des membres de l'équipe à imprimer : A4 paysage, 3 cartes par page.
// Chaque carte : logo sur une bande bleue, nom, QR code vers la page de suivi, identifiant et mot de passe.
// Impression dans la page même (pas de fenêtre à part : sur iPhone, une fenêtre ouverte par le site ne s'imprime pas).
// Les mots de passe ne sont jamais enregistrés : ils ne vivent que dans la page le temps de l'impression.
// Besoin de assets/qrcode.js (qrcode-generator, licence MIT).
(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CSS = `
@page{size:A4 landscape;margin:9mm}
#cartesPrint,#cartesPrint *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
#cartesPrint{font-family:Inter,system-ui,-apple-system,sans-serif;color:#16201a}
#cartesPrint .cp-page{width:279mm;height:192mm;display:grid;grid-template-columns:repeat(3,1fr);gap:7mm;break-after:page;page-break-after:always;margin:0 auto;overflow:hidden}
#cartesPrint .cp-page:last-child{break-after:auto;page-break-after:auto}
#cartesPrint .cp-carte{display:flex;border:.4mm solid #d3dbe6;border-radius:5mm;overflow:hidden;background:#fff;height:190mm}
#cartesPrint .cp-bande{width:22mm;flex:none;background:#014b94;background:linear-gradient(180deg,#014b94,#0a63b8);color:#fff;display:flex;flex-direction:column;align-items:center;padding:7mm 0;gap:6mm}
#cartesPrint .cp-lg{width:18mm;height:48mm;position:relative}
#cartesPrint .cp-lg img{position:absolute;width:48mm;height:18mm;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-90deg);object-fit:contain}
#cartesPrint .cp-v{writing-mode:vertical-rl;transform:rotate(180deg);font:700 4mm Outfit,system-ui,sans-serif;letter-spacing:.3mm;margin-top:auto;white-space:nowrap}
#cartesPrint .cp-corps{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;padding:9mm 4mm 6mm}
#cartesPrint .cp-sur{font-size:2.6mm;text-transform:uppercase;letter-spacing:.2mm;color:#5d6a62;font-weight:600;white-space:nowrap}
#cartesPrint .cp-nom{font:800 7.5mm Outfit,system-ui,sans-serif;color:#014b94;margin:1mm 0 0;white-space:nowrap}
#cartesPrint .cp-qr{width:58mm;height:58mm;padding:2.5mm;border:.4mm solid #d3dbe6;border-radius:3mm;background:#fff}
#cartesPrint .cp-qr svg{width:100%;height:100%;display:block}
#cartesPrint .cp-scan{font-size:3.1mm;color:#5d6a62;margin:-3mm 0 0}
#cartesPrint .cp-ids{width:100%;display:grid;gap:3mm}
#cartesPrint .cp-ids div{background:#eaf1fa;border-radius:3mm;padding:2.5mm 2mm;display:flex;flex-direction:column;gap:.6mm}
#cartesPrint .cp-ids span{font-size:2.6mm;text-transform:uppercase;letter-spacing:.3mm;color:#5d6a62;font-weight:600}
#cartesPrint .cp-ids b{font:700 6mm ui-monospace,Menlo,Consolas,monospace;letter-spacing:.2mm;color:#16201a;white-space:nowrap}
#cartesPrint .cp-pied{font-size:2.6mm;color:#8a958e;white-space:nowrap}
@media screen{body:not(.cartes-pdf) #cartesPrint{display:none}}
@media print{body.cartes-imp>:not(#cartesPrint){display:none!important}body.cartes-imp{background:#fff!important;margin:0!important;padding:0!important}}`;

  function qrSvg(url) { const q = qrcode(0, "M"); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }

  // HTML des pages de cartes. liste : [{ id, nom, mdp }]. opts : { url (page de suivi), logo (adresse ou data URL) }.
  function pages(liste, { url, logo }) {
    const qr = qrSvg(url);
    const carte = (l) => `<div class="cp-carte"><div class="cp-bande"><div class="cp-lg"><img src="${esc(logo)}" alt="IMAR-ONG"></div><div class="cp-v">Soirée de solidarité Gaza · 12/12/2026</div></div>
      <div class="cp-corps"><div class="cp-sur">IMAR-ONG · Équipe du gala</div><div class="cp-nom">${esc(l.nom)}</div>
      <div class="cp-qr">${qr}</div><div class="cp-scan">Scannez pour ouvrir le suivi des dons</div>
      <div class="cp-ids"><div><span>Identifiant</span><b>${esc(l.id)}</b></div><div><span>Mot de passe</span><b>${esc(l.mdp)}</b></div></div>
      <div class="cp-pied">Carte personnelle : ne la prêtez pas.</div></div></div>`;
    const out = []; for (let i = 0; i < liste.length; i += 3) out.push(`<section class="cp-page">${liste.slice(i, i + 3).map(carte).join("")}</section>`);
    return out.join("");
  }

  async function enDataUrl(src) {
    try { const bl = await (await fetch(src)).blob(); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(bl); }); }
    catch (e) { return src; }
  }

  // Monte les cartes dans la page puis lance l'impression (« Enregistrer au format PDF » pour garder un PDF).
  async function monter(liste, opts) {
    const logo = await enDataUrl(opts.logo);
    if (!document.getElementById("cartesCss")) { const st = document.createElement("style"); st.id = "cartesCss"; st.textContent = CSS; document.head.append(st); }
    let z = document.getElementById("cartesPrint");
    if (!z) { z = document.createElement("div"); z.id = "cartesPrint"; document.body.append(z); }
    z.innerHTML = pages(liste, { ...opts, logo });
    await Promise.all([...z.querySelectorAll("img")].map((im) => im.complete ? 0 : new Promise((ok) => { im.onload = im.onerror = ok; })));
    return z;
  }
  async function imprimer(liste, opts) {
    const z = await monter(liste, opts);
    document.body.classList.add("cartes-imp");
    const fin = () => { document.body.classList.remove("cartes-imp"); z.innerHTML = ""; removeEventListener("afterprint", fin); };
    addEventListener("afterprint", fin);
    setTimeout(() => window.print(), 50);
  }
  window.Cartes = { pages, monter, imprimer, CSS };
})();
