(function(){
"use strict";
var CFG = window.SANTA_CONFIG || {};
var BUDGET = "10 à 15 €";
var YEAR = new Date().getFullYear();
var app = document.getElementById("app");
var stopScreen = null;               /* nettoyage de l'écran en cours (minuteries) */
var burst = function(){};            /* pluie dorée, branchée plus bas si les animations sont permises */

/* ---------- utilitaires DOM : tout le texte passe par textContent ---------- */
function el(tag, attrs, kids){
  var n = document.createElement(tag);
  if (attrs) for (var k in attrs){
    if (k === "text") n.textContent = attrs[k];
    else if (k === "on") for (var e in attrs.on) n.addEventListener(e, attrs.on[e]);
    else if (attrs[k] === true) n.setAttribute(k, "");
    else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]);
  }
  (kids || []).forEach(function(c){ if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
  return n;
}
function show(nodes){
  if (stopScreen){ stopScreen(); stopScreen = null; }
  app.replaceChildren.apply(app, nodes.filter(Boolean));
  window.scrollTo(0, 0);
}
function head(eyebrow, plain, accent, lead, centered){
  return el("header", { class: "head" + (centered ? " center" : "") }, [
    el("p", { class: "eyebrow", text: eyebrow }),
    el("h1", {}, [plain, el("em", { text: accent })]),
    lead ? el("p", { class: "lead", text: lead }) : null
  ]);
}
function topbar(kids){ return el("nav", { class: "top" }, kids); }
function loginLink(){ return topbar([el("a", { class: "mini", href: "#connexion", text: "Connexion" })]); }
function budgetPill(){ return el("p", { class: "budget" }, ["Budget par cadeau ", el("b", { text: BUDGET })]); }
var store = {
  get: function(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
  set: function(k, v){ try { localStorage.setItem(k, v); } catch(e){} },
  del: function(k){ try { localStorage.removeItem(k); } catch(e){} },
  json: function(k, fallback){ try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? fallback : v; } catch(e){ return fallback; } }
};

/* ---------- serveur ---------- */
function rpc(fn, args){
  var ctl = new AbortController();
  var timer = setTimeout(function(){ ctl.abort(); }, 15000);
  return fetch(CFG.url.replace(/\/+$/, "") + "/rest/v1/rpc/" + fn, {
    method: "POST", signal: ctl.signal,
    headers: { "Content-Type": "application/json", "apikey": CFG.key, "Authorization": "Bearer " + CFG.key },
    body: JSON.stringify(args || {})
  }).then(function(r){
    clearTimeout(timer);
    return r.text().then(function(t){
      var body = null; try { body = t ? JSON.parse(t) : null; } catch(e){}
      if (!r.ok) throw new Error(r.status === 404 ? "not_ready" : (body && body.message) || "server");
      return body;
    });
  }, function(){ clearTimeout(timer); throw new Error("network"); });
}
var MESSAGES = {
  network: "Pas de connexion. Vérifie ton réseau et réessaie.",
  server: "Le serveur n'a pas répondu correctement. Réessaie dans un instant.",
  not_ready: "Le site est en cours d'installation. Reviens dans un instant.",
  forbidden: "Ta session a expiré. Reconnecte-toi.",
  bad_password: "Mot de passe incorrect.",
  locked: "Trop d'essais ratés. La connexion est bloquée pendant 15 minutes.",
  no_admin: "Aucun compte administrateur n'existe encore.",
  admin_exists: "Un compte administrateur existe déjà. Connecte-toi avec son mot de passe.",
  weak_password: "Le mot de passe doit faire entre 8 et 72 caractères.",
  all_opened: "Tout le monde a déjà tiré : impossible d'ajouter quelqu'un sans refaire tout le tirage.",
  bad_name: "Le prénom doit faire entre 1 et 30 caractères.",
  duplicate_names: "Ce prénom est déjà dans la liste. Ajoute une initiale pour différencier deux personnes.",
  bad_names: "Il faut au moins 3 prénoms, de 30 caractères au plus.",
  too_many: "La liste est limitée à 40 personnes.",
  already_drawn: "Le tirage est déjà lancé. Annule-le pour modifier la liste.",
  not_drawn: "Le tirage n'est pas encore lancé.",
  unknown_name: "Ce prénom n'est pas dans la liste. Vérifie l'orthographe, ou demande à la personne qui organise comment elle t'a inscrit.",
  not_found: "Ce prénom n'est plus dans la liste. Demande à la personne qui organise.",
  already_opened: "Cette enveloppe a déjà été ouverte sur un autre appareil.",
  device_used: "Ce téléphone a déjà servi à tirer au sort pour quelqu'un d'autre. Chacun tire depuis son propre téléphone."
};
function say(err){ return MESSAGES[typeof err === "string" ? err : err && err.message] || MESSAGES.server; }

function randomKey(){
  var a = new Uint8Array(24), s = "";
  crypto.getRandomValues(a);
  for (var i = 0; i < a.length; i++) s += ("0" + a[i].toString(16)).slice(-2);
  return s;
}
function deviceKey(){
  var k = store.get("santa.device");
  if (!k){ k = randomKey(); store.set("santa.device", k); }
  return k;
}
/* "de Hugo", mais "d'Élodie" */
function de(name){ return (/^[aeiouyhàâäéèêëîïôöùûü]/i.test(name) ? "d'" : "de ") + name; }
function siteUrl(){ return location.origin + location.pathname; }
function go(hash){ if (location.hash === hash || (!hash && !location.hash)) route(); else location.hash = hash; }
var dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/* ---------- petits plaisirs (affichage seulement, rien n'est envoyé au serveur) ---------- */
function countdownPill(){
  var now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var days = Math.round((new Date(YEAR, 11, 24) - today) / 86400000);
  var label = days > 1 ? ["Le 24 décembre, c'est dans ", el("b", { text: days + " jours" })]
    : days === 1 ? ["Le 24 décembre, ", el("b", { text: "c'est demain" })]
    : days === 0 ? [el("b", { text: "C'est ce soir !" })]
    : [el("b", { text: "Joyeux Noël !" })];
  return el("p", { class: "budget" }, label);
}
var toastTimer = 0;
function toast(text){
  var t = document.getElementById("toast");
  if (!t){ t = el("div", { id: "toast", class: "toast", role: "status", "aria-live": "polite" }); document.body.appendChild(t); }
  t.textContent = text;
  t.classList.remove("on"); void t.offsetWidth; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(function(){ t.classList.remove("on"); }, 3200);
}
/* De temps en temps, le traîneau du Père Noël traverse le haut de l'écran. Qui l'attrape ? */
(function sleigh(){
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var SVG = '<svg viewBox="0 0 150 44" width="132" height="39" aria-hidden="true" fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">'
    + '<g stroke-width="2.4" fill="none"><path d="M6 36c4 4 10 4 40 4h6"/><path d="M14 30v8M40 30v8"/><path d="M52 24h20M94 22h14"/>'
    + '<path d="M78 30l-3 10M88 30l3 10M114 28l-3 10M124 28l3 10"/><path d="M96 8l-4-6M96 8l3-6M132 6l-4-6M132 6l3-6"/></g>'
    + '<path stroke="none" d="M8 18h8l4 8h24l4-10h6v10c0 4-3 6-7 6H16c-5 0-8-4-8-8z"/>'
    + '<circle stroke="none" cx="30" cy="12" r="5"/><path stroke="none" d="M25 10l5-9 7 7z"/><rect stroke="none" x="24" y="16" width="12" height="10" rx="3"/>'
    + '<ellipse stroke="none" cx="83" cy="24" rx="11" ry="6"/><path stroke="none" d="M90 22l6-12 5 3-4 11z"/>'
    + '<ellipse stroke="none" cx="119" cy="22" rx="11" ry="6"/><path stroke="none" d="M126 20l6-12 5 3-4 11z"/>'
    + '<circle stroke="none" fill="#c2362b" cx="138" cy="11" r="2.4"/></svg>';
  function fly(){
    if (document.hidden || document.querySelector(".intro, .stage") || document.querySelector(".sleigh")) return;
    var b = document.createElement("button");
    b.type = "button"; b.className = "sleigh"; b.setAttribute("aria-label", "Attraper le traîneau du Père Noël");
    b.innerHTML = SVG;                                   /* dessin fixe écrit ci-dessus, aucune donnée extérieure */
    b.style.top = (4 + Math.random() * 26) + "px";
    b.addEventListener("animationend", function(){ b.remove(); });
    b.addEventListener("click", function(){
      var r = b.getBoundingClientRect(), n = (parseInt(store.get("santa.sleigh"), 10) || 0) + 1;
      store.set("santa.sleigh", String(n));
      burst(r.left + r.width / 2, r.top + r.height / 2);
      toast(n === 1 ? "Ho ho ho ! Tu as attrapé le Père Noël 🎅" : "Ho ho ho ! Attrapé " + n + " fois 🎅");
      try { if (navigator.vibrate) navigator.vibrate(60); } catch(e){}
      b.remove();
    });
    document.body.appendChild(b);
  }
  setTimeout(function loop(){ fly(); setTimeout(loop, 28000 + Math.random() * 30000); }, 14000);
})();

/* =====================================================================
   INVITÉS
   ===================================================================== */

/* ---------- 0. l'ouverture : les portes s'écartent sur l'affiche de bienvenue ---------- */
function intro(){
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var d = 1.5;                                                 /* début de l'affiche, après l'ouverture des portes */
  function at(node, delay){ node.style.animationDelay = delay + "s"; return node; }
  function letters(word, start, cls){
    return el("span", { class: "intro-word" + (cls ? " " + cls : "") }, Array.from(word).map(function(ch, i){
      return at(el("span", { text: ch }), start + i * 0.055);
    }));
  }
  var overlay = el("div", { class: "intro" + (reduce ? " still" : ""), role: "dialog", "aria-label": "Bienvenue au Secret Santa " + YEAR });
  function enter(){
    if (overlay.classList.contains("leaving")) return;
    try { sessionStorage.setItem("santa.intro", "1"); } catch(e){}
    overlay.classList.add("leaving");
    document.body.classList.remove("staged");
    setTimeout(function(){ overlay.remove(); }, reduce ? 0 : 800);
  }
  overlay.append(
    el("div", { class: "intro-poster" }, [
      at(el("p", { class: "intro-kicker", text: "Bienvenue au" }), d),
      el("h1", { class: "intro-title", "aria-label": "Secret Santa " + YEAR }, [
        letters("Secret", d + 0.25), letters("Santa", d + 0.6, "gold")
      ]),
      at(el("div", { class: "intro-year", "aria-hidden": "true", text: String(YEAR) }), d + 1.0),
      el("dl", { class: "intro-facts" }, [
        at(el("div", {}, [el("dt", { text: "Budget cadeau" }), el("dd", { text: BUDGET })]), d + 1.7),
        at(el("div", {}, [el("dt", { text: "Rendez-vous" }), el("dd", { text: "le 24 décembre" })]), d + 2.1)
      ]),
      at(el("p", { class: "intro-tease" }, ["…et découvre enfin qui t'a tiré ", el("span", { class: "emoji", text: "👀" })]), d + 2.8),
      at(el("button", { class: "btn btn-primary btn-wide btn-draw intro-go", type: "button", text: "Entrer", on: { click: enter } }), d + 3.6)
    ]),
    el("div", { class: "door door-l", "aria-hidden": "true" }),
    el("div", { class: "door door-r", "aria-hidden": "true" }),
    el("div", { class: "intro-seal", "aria-hidden": "true", text: String(YEAR) }),
    el("button", { class: "mini intro-skip", type: "button", text: "Passer", on: { click: enter } })
  );
  document.body.appendChild(overlay);
  document.body.classList.add("staged");
}

function homeScreen(){
  show([loginLink(), head("Secret Santa · Noël " + YEAR, "Un instant", "…", "")]);
  rpc("santa_status").then(function(st){
    if (!st.drawn) return waitingScreen();
    return rpc("santa_list").then(function(people){
      var me = store.json("santa.me", null);
      var mine = me && people.filter(function(p){ return p.id === me.id && p.opened; })[0];
      if (!mine) store.del("santa.me");
      pickScreen(people, mine ? mine.id : null);
    });
  }).catch(function(err){
    show([loginLink(), head("Secret Santa", "Oups, ", "ça coince", say(err)),
      el("button", { class: "btn btn-primary", type: "button", text: "Réessayer", on: { click: homeScreen } })]);
  });
}

function waitingScreen(){
  show([
    loginLink(),
    el("header", { class: "head rise" }, [
      el("p", { class: "eyebrow", text: "Secret Santa · Noël " + YEAR }),
      el("h1", {}, ["Encore un peu ", el("em", { text: "de patience" })]),
      el("p", { class: "lead", text: "Le tirage au sort n'est pas encore lancé. Reviens un peu plus tard." }),
      budgetPill(), countdownPill()
    ])
  ]);
}

/* ---------- 1. choisir son prénom, confirmer juste en dessous, tirer ---------- */
function pickScreen(people, mineId){
  var selected = null, running = false, teases = 0;
  var TEASES = ["Un seul tirage par personne !", "Bien essayé 👀", "Le Père Noël te surveille…",
    "Encore un essai et c'est du charbon sous le sapin.", "Ça y est, tu es sur la liste des pas sages 📜"];
  function tease(btn){
    toast(TEASES[Math.min(teases, TEASES.length - 1)]); teases++;
    btn.classList.remove("shake"); void btn.offsetWidth; btn.classList.add("shake");
    try { if (navigator.vibrate) navigator.vibrate(30); } catch(e){}
  }
  var confirmBox = el("section", { class: "panel confirm-panel", hidden: true, "aria-live": "polite" });
  var buttons = {};

  function select(p){
    selected = p;
    people.forEach(function(q){ buttons[q.id].classList.toggle("sel", q.id === p.id); });
    list.classList.add("has-sel");
    var isMine = p.id === mineId, taken = p.opened && !isMine;
    var error = el("div", { class: "notice", role: "alert", hidden: true });
    confirmBox.hidden = false;
    confirmBox.classList.remove("pop"); void confirmBox.offsetWidth; confirmBox.classList.add("pop");

    if (taken){
      confirmBox.replaceChildren(
        el("h2", { text: p.name + " a déjà tiré" }),
        el("p", { class: "hint", text: "Si c'est toi, reprends le téléphone avec lequel tu as tiré. Si ce n'était pas toi, préviens la personne qui organise." }));
    } else {
      var box = el("input", { type: "checkbox", id: "cestmoi" });
      var btn = el("button", { class: "btn btn-primary btn-wide btn-draw", type: "button", id: "tirer", text: isMine ? "Revoir mon tirage" : "Tirer au sort", disabled: !isMine });
      box.addEventListener("change", function(){ btn.disabled = !box.checked; });
      btn.addEventListener("click", function(){
        if (running || btn.disabled) return;
        running = true; error.hidden = true;
        var result = rpc("santa_open", { p_person: p.id, p_device: deviceKey() });
        result.then(function(){ store.set("santa.me", JSON.stringify({ id: p.id, name: p.name })); }, function(){});
        lottery({
          names: people.map(function(q){ return q.name; }).filter(function(n){ return n !== p.name; }),
          me: p.name, result: result,
          onClose: homeScreen,
          onError: function(err){
            running = false;
            if (err.message === "not_found" || err.message === "not_drawn"){ store.del("santa.me"); return homeScreen(); }
            if (err.message === "already_opened"){ store.del("santa.me"); return homeScreen(); }
            error.hidden = false; error.textContent = say(err);
          }
        });
      });
      confirmBox.replaceChildren.apply(confirmBox, [
        isMine ? el("h2", {}, ["Rebonjour ", el("em", { text: p.name })]) : el("h2", {}, ["Tu es bien ", el("em", { text: p.name + " ?" })]),
        isMine ? null : el("label", { class: "check", for: "cestmoi" }, [box, el("span", { text: "Oui, c'est bien moi" })]),
        btn, error
      ].filter(Boolean));
    }
    setTimeout(function(){ confirmBox.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, 60);
  }

  var list = el("ul", { class: "pick" }, people.map(function(p, i){
    var isMine = p.id === mineId, taken = p.opened && !isMine, locked = !!mineId && !isMine;
    var b = el("button", { class: "tag" + (taken || locked ? " taken" : ""), type: "button", "aria-disabled": locked ? "true" : null, on: { click: function(){
      if (locked) return tease(b);                                   /* cet appareil a déjà tiré pour quelqu'un d'autre */
      if (taken && selected && selected.id === p.id){ teases = Math.max(teases, 1); return tease(b); }   /* on insiste sur un prénom déjà pris */
      select(p);
    } } }, [
      el("span", { text: p.name }),
      taken ? el("small", { text: "a déjà tiré" }) : isMine ? el("small", { text: "c'est toi" }) : null
    ]);
    buttons[p.id] = b;
    var li = el("li", { class: "pop" }, [b]);
    li.style.animationDelay = Math.min(i * 0.05, 0.8) + "s";
    return li;
  }));

  show([
    loginLink(),
    el("header", { class: "head rise" }, [
      el("p", { class: "eyebrow", text: "Secret Santa · Noël " + YEAR }),
      el("h1", {}, ["Qui ", el("em", { text: "es-tu ?" })]),
      el("p", { class: "lead", text: "Tape sur ton prénom et découvre la personne à qui tu devras faire un cadeau." }),
      countdownPill()
    ]),
    list, confirmBox
  ]);
  var mine = people.filter(function(p){ return p.id === mineId; })[0];
  if (mine) select(mine);
}

/* ---------- 2. le tirage : grande machine de loto, le Père Noël hésite, la boule garde son secret jusqu'au bout ---------- */
function lottery(opts){
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var caption = el("p", { class: "stage-cap", text: "Les boules se mélangent…" });
  var cv = el("canvas", { "aria-hidden": "true" });
  var panel = el("div", { class: "stage-panel", hidden: true });
  var overlay = el("div", { class: "stage", role: "dialog", "aria-label": "Tirage au sort" }, [cv, caption, panel]);
  document.body.appendChild(overlay);
  document.body.classList.add("staged");

  var x = cv.getContext("2d"), dpr, W, H, cx, cy, R, bigR, bigY;
  function size(){
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = overlay.clientWidth; H = overlay.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    R = Math.min(W * 0.47, H * 0.3, 260);
    cx = W / 2; cy = Math.max(H * 0.44, R * 1.12 + 78);
    bigR = Math.min(W * 0.36, H * 0.2, 170); bigY = Math.max(H * 0.34, bigR + 90);
  }
  size(); window.addEventListener("resize", size);
  function buzz(p){ try { if (navigator.vibrate) navigator.vibrate(p); } catch(e){} }

  /* les boules : une par prénom (22 au plus), complétées par des étoiles s'il y a peu de monde */
  var COLORS = ["#c2362b", "#d9b46a", "#2f7a5f", "#8f231c", "#3f6fa0", "#b5562a"];
  var names = opts.names.slice().sort(function(){ return Math.random() - .5; }).slice(0, 22);
  while (names.length < 10) names.push("★");
  var rn = names.length <= 10 ? 0.2 : names.length <= 16 ? 0.165 : 0.142;      /* rayon, le globe valant 1 */
  var balls = names.map(function(n, i){
    var a = Math.random() * 6.28, d = Math.random() * (1 - rn);
    return { name: n, col: COLORS[i % COLORS.length], x: Math.cos(a) * d, y: Math.abs(Math.sin(a)) * d * 0.9, vx: (Math.random() - .5) * 3, vy: 0, rot: Math.random() * 6.28 };
  });
  var chosen = null, to = null, failed = null, ready = false;
  opts.result.then(function(res){ to = res.to; ready = true; }, function(err){ failed = err; });

  var phase = "mix", pt = 0, t = 0, power = 1, sparks = [], closed = false, raf = 0, panelShown = false;
  var grabFrom = { x: 0, y: 0 }, tossFrom = { x: 0, y: 0 }, spin = Math.random() < .5 ? -1 : 1;

  function ease(u){ return u < .5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; }
  function out(u){ return 1 - Math.pow(1 - u, 3); }
  function bounce(u){
    var n = 7.5625, d = 2.75;
    if (u < 1 / d) return n * u * u;
    if (u < 2 / d) return n * (u -= 1.5 / d) * u + .75;
    if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + .9375;
    return n * (u -= 2.625 / d) * u + .984375;
  }
  function clamp01(u){ return u < 0 ? 0 : u > 1 ? 1 : u; }
  function setPhase(p, text){ phase = p; pt = 0; if (text != null) caption.textContent = text; }

  function step(dt){
    balls.forEach(function(b){
      if (b === chosen) return;
      b.vy += 4.6 * dt;
      if (power > 0){
        var d = Math.hypot(b.x, b.y - 0.8);
        if (d < 0.8){ b.vy -= power * 27 * (1 - d / 0.8) * (0.5 + Math.random()) * dt; b.vx += (Math.random() - .5) * power * 9 * dt; }
        b.vx += -b.y * power * 2.6 * dt; b.vy += b.x * power * 2.6 * dt;
      }
      b.vx *= 1 - 0.35 * dt; b.vy *= 1 - 0.35 * dt;
      var sp = Math.hypot(b.vx, b.vy); if (sp > 7){ b.vx *= 7 / sp; b.vy *= 7 / sp; }
      b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vx / rn * dt * 0.6;
      var dist = Math.hypot(b.x, b.y), lim = 1 - rn;
      if (dist > lim){
        var nx = b.x / dist, ny = b.y / dist; b.x = nx * lim; b.y = ny * lim;
        var vn = b.vx * nx + b.vy * ny;
        if (vn > 0){ b.vx -= 1.8 * vn * nx; b.vy -= 1.8 * vn * ny; }
      }
    });
    for (var i = 0; i < balls.length; i++) for (var j = i + 1; j < balls.length; j++){
      var a = balls[i], b = balls[j];
      if (a === chosen || b === chosen) continue;
      var dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, min = 2 * rn;
      if (d2 >= min * min || d2 === 0) continue;
      var d = Math.sqrt(d2), nx = dx / d, ny = dy / d, push = (min - d) / 2;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      var rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0){ var imp = -0.95 * rel; a.vx -= imp * nx; a.vy -= imp * ny; b.vx += imp * nx; b.vy += imp * ny; }
    }
  }

  function fitFont(text, px, max){
    x.font = "600 " + px + "px Fraunces, Georgia, serif";
    var w = x.measureText(text).width;
    if (w > max) x.font = "600 " + (px * max / w) + "px Fraunces, Georgia, serif";
  }
  function shade(hex, f){
    var n = parseInt(hex.slice(1), 16);
    return "rgb(" + Math.round((n >> 16) * f) + "," + Math.round(((n >> 8) & 255) * f) + "," + Math.round((n & 255) * f) + ")";
  }
  /* boule brillante : dégradé, médaillon ivoire, reflet, ombre portée ; sx aplatit la boule pour la faire pivoter */
  function drawBall(px, py, rad, b, rot, label, sx){
    x.save(); x.translate(px, py); x.scale(sx == null ? 1 : sx, 1);
    var g = x.createRadialGradient(-rad * .35, -rad * .42, rad * .05, 0, 0, rad * 1.02);
    g.addColorStop(0, shade(b.col, 1.35)); g.addColorStop(.45, b.col); g.addColorStop(1, shade(b.col, .42));
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, rad, 0, 6.2832); x.fill();
    x.save(); x.rotate(rot);
    x.fillStyle = "#f6efe0"; x.beginPath(); x.arc(0, 0, rad * .68, 0, 6.2832); x.fill();
    x.strokeStyle = "rgba(27,38,34,.22)"; x.lineWidth = Math.max(1, rad * .035); x.stroke();
    x.textAlign = "center"; x.textBaseline = "middle";
    var text = label != null ? label : b.name;
    if (text === "?"){ x.fillStyle = "#b08a40"; fitFont("?", rad * .95, rad); }
    else {
      x.fillStyle = "#1b2622";
      if (text.length > 11 && rad < 60) text = text.slice(0, 10) + "…";
      fitFont(text, rad * (text === "★" ? .7 : .44), rad * 1.16);
    }
    x.fillText(text, 0, rad * .03);
    x.restore();
    x.fillStyle = "rgba(255,255,255,.38)";
    x.beginPath(); x.ellipse(-rad * .56, -rad * .64, rad * .13, rad * .06, -.75, 0, 6.2832); x.fill();
    x.restore();
  }
  function roundRect(px, py, w, h, rad){
    x.beginPath(); x.moveTo(px + rad, py); x.arcTo(px + w, py, px + w, py + h, rad); x.arcTo(px + w, py + h, px, py + h, rad);
    x.arcTo(px, py + h, px, py, rad); x.arcTo(px, py, px + w, py, rad); x.closePath();
  }
  /* la moufle du Père Noël : manche rouge, revers en fourrure, moufle verte */
  function drawHand(px, py, s, squeeze){
    x.save();
    x.fillStyle = "#c2362b"; x.fillRect(px - s * .52, -20, s * 1.04, py - s * 1.35 + 20);
    x.fillStyle = "rgba(0,0,0,.14)"; x.fillRect(px + s * .2, -20, s * .32, py - s * 1.35 + 20);
    x.fillStyle = "#f4ecdc"; roundRect(px - s * .7, py - s * 1.55, s * 1.4, s * .58, s * .28); x.fill();
    x.fillStyle = "#3aa07a";
    x.beginPath(); x.ellipse(px, py - s * .42, s * (.66 - squeeze * .05), s * .74, 0, 0, 6.2832); x.fill();
    x.beginPath(); x.ellipse(px + s * (.66 - squeeze * .08), py - s * .38, s * .24, s * .42, .45, 0, 6.2832); x.fill();
    x.fillStyle = "rgba(255,255,255,.16)";
    x.beginPath(); x.ellipse(px - s * .2, py - s * .65, s * .22, s * .32, -.3, 0, 6.2832); x.fill();
    x.restore();
  }
  function drawMachine(){
    /* faisceau de projecteur */
    var beam = x.createRadialGradient(cx, cy - R * .2, R * .2, cx, cy, R * 2.2);
    beam.addColorStop(0, "rgba(255,236,190,.13)"); beam.addColorStop(1, "rgba(255,236,190,0)");
    x.fillStyle = beam; x.fillRect(0, 0, W, H);
    /* ombre au sol, socle */
    x.fillStyle = "rgba(0,0,0,.35)"; x.beginPath(); x.ellipse(cx, cy + R * 1.46, R * .95, R * .09, 0, 0, 6.2832); x.fill();
    var sg = x.createLinearGradient(cx - R * .7, 0, cx + R * .7, 0);
    sg.addColorStop(0, "#6f1a15"); sg.addColorStop(.5, "#b5332a"); sg.addColorStop(1, "#6f1a15");
    x.fillStyle = sg;
    x.beginPath(); x.moveTo(cx - R * .42, cy + R * .93); x.lineTo(cx + R * .42, cy + R * .93); x.lineTo(cx + R * .66, cy + R * 1.36); x.lineTo(cx - R * .66, cy + R * 1.36); x.closePath(); x.fill();
    x.fillStyle = "#c2362b"; roundRect(cx - R * .78, cy + R * 1.33, R * 1.56, R * .13, R * .065); x.fill();
    var gg = x.createLinearGradient(0, cy + R * .9, 0, cy + R);
    gg.addColorStop(0, "#f0d49a"); gg.addColorStop(1, "#a9853f");
    x.fillStyle = gg; roundRect(cx - R * .47, cy + R * .9, R * .94, R * .09, R * .045); x.fill();
    x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#f0d49a";
    x.font = "600 " + Math.max(10, R * .085) + "px Figtree, system-ui, sans-serif";
    x.fillText("N O Ë L   " + YEAR, cx, cy + R * 1.16);
    /* intérieur du globe */
    var g = x.createRadialGradient(cx - R * .3, cy - R * .4, R * .1, cx, cy, R);
    g.addColorStop(0, "rgba(255,255,255,.16)"); g.addColorStop(.7, "rgba(255,255,255,.04)"); g.addColorStop(1, "rgba(0,0,0,.18)");
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, R, 0, 6.2832); x.fill();
  }
  function drawGlass(){
    x.lineCap = "round";
    x.lineWidth = Math.max(3, R * .024);
    var rim = x.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    rim.addColorStop(0, "#f0d49a"); rim.addColorStop(.5, "#b08a40"); rim.addColorStop(1, "#e3c27c");
    x.strokeStyle = rim;
    x.beginPath(); x.arc(cx, cy, R, -Math.PI / 2 + .3, Math.PI * 1.5 - .3); x.stroke();
    [-1, 1].forEach(function(sgn){
      x.beginPath(); x.moveTo(cx + sgn * Math.sin(.3) * R, cy - Math.cos(.3) * R); x.lineTo(cx + sgn * Math.sin(.3) * R * 1.05, cy - R * 1.12); x.stroke();
    });
    x.strokeStyle = "rgba(255,255,255,.4)"; x.lineWidth = Math.max(2, R * .035);
    x.beginPath(); x.arc(cx, cy, R * .86, Math.PI * 1.08, Math.PI * 1.36); x.stroke();
    x.lineWidth = Math.max(2, R * .02);
    x.beginPath(); x.arc(cx, cy, R * .86, Math.PI * 1.4, Math.PI * 1.44); x.stroke();
    x.strokeStyle = "rgba(255,255,255,.14)";
    x.beginPath(); x.arc(cx, cy, R * .8, Math.PI * .1, Math.PI * .3); x.stroke();
  }
  function confetti(px, py){
    var cols = ["#d9b46a", "#f0d49a", "#f4ecdc", "#c2362b", "#2f7a5f"];
    for (var i = 0; i < 170; i++){
      var a = Math.random() * 6.2832, s = 180 + Math.random() * 620;
      sparks.push({ x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 220, w: 4 + Math.random() * 7, h: 2 + Math.random() * 4,
        rot: Math.random() * 6.28, vr: (Math.random() - .5) * 14, life: 0, max: 2 + Math.random() * 1.8, col: cols[i % cols.length] });
    }
  }

  function showPanel(){
    caption.hidden = true;
    panel.replaceChildren(
      el("p", { class: "stage-kicker", text: opts.me + ", tu offres un cadeau à" }),
      el("h2", { class: "stage-name", text: to }),
      el("p", { class: "budget" }, ["Budget ", el("b", { text: BUDGET })]),
      el("p", { class: "hint", text: "Chut… garde le secret jusqu'au 24 décembre." }),
      el("button", { class: "btn btn-primary btn-wide", type: "button", text: "C'est noté", on: { click: close } })
    );
    panel.hidden = false;
  }
  function close(){
    if (closed) return; closed = true;
    cancelAnimationFrame(raf); window.removeEventListener("resize", size);
    overlay.remove(); document.body.classList.remove("staged");
    if (failed) opts.onError(failed); else opts.onClose();
  }

  var SUSPENSE = 3.2, last = performance.now();
  function frame(now){
    var dt = Math.min(50, now - last) / 1000; last = now; t += dt; pt += dt;
    if (failed) return close();

    /* --- enchaînement --- */
    if (phase === "mix" && ready && t > 3.6) setPhase("approach", "Le Père Noël hésite…");
    else if (phase === "approach" && pt > 2.1){
      chosen = balls.filter(function(b){ return b.name === to; })[0] || balls.filter(function(b){ return b.name !== "★"; })[0] || balls[0];
      chosen.name = to; grabFrom.x = chosen.x; grabFrom.y = chosen.y;
      setPhase("grab", "Il en attrape une !"); buzz(40);
    }
    else if (phase === "grab" && pt > 1.2) setPhase("lift");
    else if (phase === "lift" && pt > 0.8){ tossFrom.x = cx + chosen.x * R; tossFrom.y = cy + chosen.y * R; setPhase("toss", ""); }
    else if (phase === "toss" && pt > 1.7){ setPhase("suspense", "Tu offres un cadeau à…"); buzz([50, 420, 50, 340, 50, 270, 50, 210, 50, 160, 50, 120, 50, 90, 50]); }
    else if (phase === "suspense" && pt > SUSPENSE) setPhase("flip", "");
    else if (phase === "flip" && pt > 0.55){ setPhase("reveal"); confetti(cx, bigY); buzz(220); }

    power = phase === "mix" ? 1 : phase === "approach" ? 1 - .45 * clamp01(pt / 1.2) : phase === "grab" ? .55 - .3 * clamp01(pt / .8) : phase === "lift" ? .25 : 0;
    step(dt / 2); step(dt / 2);

    /* --- dessin --- */
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, W, H);
    var r = rn * R, hoverY = cy - R * 1.22, handY = -260, squeeze = 0;
    var shake = phase === "mix" ? Math.sin(t * 40) * 1.5 : phase === "approach" ? Math.sin(t * 40) * .7 : 0;
    x.save(); x.translate(shake, 0);
    drawMachine();
    balls.forEach(function(b){ if (b !== chosen) drawBall(cx + b.x * R, cy + b.y * R, r, b, b.rot); });

    if (phase === "approach"){
      /* la moufle descend, plonge, se ravise, replonge */
      handY = -260 + (hoverY + 260) * out(clamp01(pt / .7));
      if (pt > .8) handY += Math.max(0, Math.sin((pt - .8) / 1.3 * Math.PI * 2)) * R * .34;
    } else if (phase === "grab"){
      var u = ease(clamp01(pt / .8));
      chosen.x = grabFrom.x * (1 - u); chosen.y = grabFrom.y + (-1 + rn * 1.05 - grabFrom.y) * u; chosen.rot *= 1 - u;
      handY = hoverY + (cy + (-1 + rn * .7) * R - hoverY) * out(clamp01(pt / .75));
      squeeze = clamp01((pt - .8) / .3);
    } else if (phase === "lift"){
      chosen.x = 0; chosen.y = (-1 + rn * 1.05) - rn * 3.3 * ease(clamp01(pt / .75));
      handY = cy + (chosen.y - rn * .35) * R; squeeze = 1;
    }
    if (phase === "grab" || phase === "lift") drawBall(cx + chosen.x * R, cy + chosen.y * R, r, chosen, 0, pt > .5 || phase === "lift" ? "?" : null);
    drawGlass();
    x.restore();
    if (phase === "approach" || phase === "grab" || phase === "lift") drawHand(cx, handY, r * 1.25, squeeze);

    if (phase === "toss" || phase === "suspense" || phase === "flip" || phase === "reveal"){
      var k = phase === "toss" ? clamp01(pt / 1.6) : 1;
      var dark = .8 * out(k);
      if (phase === "suspense") dark = .8 + .12 * clamp01(pt / SUSPENSE);
      x.fillStyle = "rgba(6,18,14," + dark + ")"; x.fillRect(0, 0, W, H);

      var bx = cx, by = bigY, br = bigR, rot = 0, label = "?", sx = 1;
      if (phase === "toss"){
        bx = tossFrom.x + (cx - tossFrom.x) * k + Math.sin(k * Math.PI) * W * .22 * spin;
        by = tossFrom.y - Math.sin(Math.min(1, k * 2.2) * Math.PI) * R * .25 + (bigY - tossFrom.y) * bounce(k);
        br = r + (bigR - r) * out(k);
        rot = (1 - out(k)) * 12.566 * spin;
        var hk = clamp01(pt / .5);
        drawHand(cx, tossFrom.y - rn * .35 * R - hk * (tossFrom.y + 300), r * 1.25, 1 - hk);
      } else if (phase === "suspense"){
        /* battement de cœur qui s'accélère, anneau de lumière qui se remplit */
        var q = pt / SUSPENSE, beat = Math.pow(Math.max(0, Math.sin(6.2832 * pt * (1.1 + pt * .55))), 6);
        br = bigR * (1 + .07 * beat); rot = Math.sin(pt * 9) * .05 * (1 + q * 2);
        var halo = x.createRadialGradient(cx, bigY, bigR * .8, cx, bigY, bigR * (1.7 + beat * .3));
        halo.addColorStop(0, "rgba(217,180,106," + (.2 + .35 * q) + ")"); halo.addColorStop(1, "rgba(217,180,106,0)");
        x.fillStyle = halo; x.fillRect(0, 0, W, H);
        x.lineCap = "round"; x.lineWidth = Math.max(5, bigR * .05);
        x.strokeStyle = "rgba(244,236,220,.12)"; x.beginPath(); x.arc(cx, bigY, bigR * 1.24, 0, 6.2832); x.stroke();
        x.strokeStyle = "#d9b46a"; x.beginPath(); x.arc(cx, bigY, bigR * 1.24, -Math.PI / 2, -Math.PI / 2 + 6.2832 * q); x.stroke();
      } else if (phase === "flip"){
        var f = clamp01(pt / .5); sx = Math.max(.02, Math.abs(Math.cos(f * Math.PI))); label = f < .5 ? "?" : null;
        br = bigR * (1 + .12 * Math.sin(f * Math.PI));
      } else {
        label = null; by = bigY + Math.sin(t * 1.6) * 4; br = bigR * (1 + .06 * Math.max(0, 1 - pt / .35));
        x.save(); x.translate(cx, bigY); x.rotate(t * .25);
        var a0 = Math.min(1, pt / .5);
        for (var i = 0; i < 14; i++){
          x.rotate(6.2832 / 14);
          var grad = x.createLinearGradient(0, 0, 0, -bigR * 2.8);
          grad.addColorStop(0, "rgba(217,180,106," + (.36 * a0) + ")"); grad.addColorStop(1, "rgba(217,180,106,0)");
          x.fillStyle = grad; x.beginPath(); x.moveTo(-bigR * .16, 0); x.lineTo(bigR * .16, 0); x.lineTo(bigR * .52, -bigR * 2.8); x.lineTo(-bigR * .52, -bigR * 2.8); x.closePath(); x.fill();
        }
        x.restore();
      }
      x.save(); x.shadowColor = "rgba(0,0,0,.5)"; x.shadowBlur = br * .4; x.shadowOffsetY = br * .12;
      drawBall(bx, by, br, chosen, rot, label, sx); x.restore();
      if (phase === "reveal" && pt < .4){ x.fillStyle = "rgba(255,244,214," + (.85 * (1 - pt / .4)) + ")"; x.fillRect(0, 0, W, H); }
    }
    sparks = sparks.filter(function(p){
      p.life += dt; if (p.life > p.max) return false;
      p.vy += 700 * dt; p.vx *= 1 - 1.3 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      x.globalAlpha = Math.max(0, 1 - p.life / p.max); x.fillStyle = p.col;
      x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 1.7)) + 1); x.restore();
      return true;
    });
    x.globalAlpha = 1;
    if (phase === "reveal" && pt > .5 && !panelShown){ panelShown = true; showPanel(); }
    raf = requestAnimationFrame(frame);
  }

  if (reduce){
    caption.textContent = "Tirage en cours…";
    opts.result.then(function(res){ to = res.to; cv.hidden = true; overlay.classList.add("still"); showPanel(); }, function(err){ failed = err; close(); });
  } else raf = requestAnimationFrame(frame);
}

/* =====================================================================
   ADMINISTRATEUR
   ===================================================================== */

function loginScreen(){
  var token = store.get("santa.token");
  if (token) return adminScreen(token);
  show([topbar([el("a", { class: "mini", href: "#", text: "← Retour au site", on: { click: function(e){ e.preventDefault(); go(""); } } })]),
    head("Accès administrateur", "Un instant", "…", "")]);
  rpc("santa_status").then(function(st){ passwordScreen(!st.has_admin); },
    function(err){ show([head("Accès administrateur", "Oups, ", "ça coince", say(err)),
      el("button", { class: "btn btn-primary", type: "button", text: "Réessayer", on: { click: loginScreen } })]); });
}

function passwordScreen(creating){
  var busy = false;
  var pw = el("input", { type: "password", id: "motdepasse", autocomplete: creating ? "new-password" : "current-password", maxlength: "72", placeholder: creating ? "8 caractères au moins" : "Ton mot de passe" });
  var pw2 = creating ? el("input", { type: "password", id: "motdepasse2", autocomplete: "new-password", maxlength: "72", placeholder: "Le même, une seconde fois" }) : null;
  var error = el("p", { class: "error", role: "alert" });
  var btn = el("button", { class: "btn btn-primary btn-wide", type: "submit", text: creating ? "Créer mon accès" : "Se connecter" });
  function fail(code){ busy = false; btn.disabled = false; error.textContent = say(code); pw.focus(); }
  function submit(e){
    e.preventDefault();
    if (busy) return;
    error.textContent = "";
    if (creating && pw.value.length < 8) return fail("weak_password");
    if (creating && pw.value !== pw2.value){ error.textContent = "Les deux mots de passe ne sont pas identiques."; return; }
    if (!pw.value) return;
    busy = true; btn.disabled = true;
    rpc(creating ? "santa_admin_setup" : "santa_admin_login", { p_password: pw.value }).then(function(res){
      if (!res || !res.ok){
        if (res && res.error === "no_admin") return passwordScreen(true);
        return fail(res && res.error);
      }
      store.set("santa.token", res.token);
      adminScreen(res.token);
    }, function(err){
      if (err.message === "admin_exists") return passwordScreen(false);
      fail(err);
    });
  }
  show([
    topbar([el("a", { class: "mini", href: "#", text: "← Retour au site", on: { click: function(e){ e.preventDefault(); go(""); } } })]),
    head("Accès administrateur", creating ? "Crée ton " : "Connexion ", creating ? "mot de passe" : "organisateur",
      creating
        ? "Personne n'a encore de compte ici. Le mot de passe que tu choisis maintenant sera le seul à pouvoir gérer la liste et lancer le tirage."
        : "Réservé à la personne qui organise le Secret Santa."),
    el("form", { class: "panel", on: { submit: submit } }, [
      el("label", { class: "lbl", for: "motdepasse", text: "Mot de passe" }), pw,
      creating ? el("label", { class: "lbl", for: "motdepasse2", text: "Confirme le mot de passe" }) : null, pw2,
      error, btn
    ])
  ]);
  pw.focus();
}

function adminScreen(token){
  var state = null, busy = false, alive = true, asking = null, danger = null, confirming = false, editing = null, editValue = null, adding = false, addValue = "";
  var body = el("div", { class: "stack" });
  var error = el("p", { class: "error", role: "alert" });
  var input = el("input", { type: "text", id: "prenom", placeholder: "Un prénom", autocomplete: "off", autocapitalize: "words", maxlength: "30", enterkeyhint: "done" });

  function expired(){
    store.del("santa.token"); alive = false; passwordScreen(false);
  }
  function call(fn, args, pick){
    if (busy) return Promise.resolve();
    busy = true; error.textContent = ""; render();
    args = args || {}; args.p_token = token;
    return rpc(fn, args).then(function(res){
      busy = false; if (!alive) return;
      var wasDrawn = state && state.drawn;
      state = pick ? pick(res) : res; asking = null; danger = null; confirming = false; editing = null; editValue = null; adding = false; addValue = ""; render();
      if (state && wasDrawn !== state.drawn) window.scrollTo(0, 0);
      return res;
    }, function(err){
      busy = false; if (!alive) return;
      if (err.message === "forbidden") return expired();
      error.textContent = say(err); render();
    });
  }
  function refresh(){
    return rpc("santa_admin_state", { p_token: token }).then(function(res){
      if (!alive || busy) return;
      state = res; render();
    }, function(err){
      if (!alive) return;
      if (err.message === "forbidden") return expired();
      if (!state){ error.textContent = say(err); }
    });
  }
  function addNames(){
    var parts = input.value.split(/[,;\n]+/).map(function(s){ return s.trim().replace(/\s+/g, " ").slice(0, 30); }).filter(Boolean);
    if (!parts.length) return Promise.resolve();
    input.value = "";
    return call("santa_admin_add", { p_names: parts }, function(res){ return res.state; }).then(function(res){
      if (res && res.skipped && res.skipped.length){
        error.textContent = res.skipped.join(", ") + " : déjà dans la liste. Ajoute une initiale pour différencier deux personnes (ex. « Marie D. »).";
      }
      input.focus();
    });
  }

  /* corriger un prénom : seul le nom affiché change, jamais le tirage */
  function editBlock(p){
    var inp = el("input", { type: "text", id: "renommer", maxlength: "30", autocapitalize: "words", autocomplete: "off" });
    inp.value = editValue == null ? p.name : editValue;
    inp.addEventListener("input", function(){ editValue = inp.value; });
    function cancel(){ editing = null; editValue = null; error.textContent = ""; render(); }
    function save(e){
      e.preventDefault();
      var v = inp.value.trim().replace(/\s+/g, " ");
      if (!v || v === p.name) return cancel();
      call("santa_admin_rename", { p_person: p.id, p_name: v });
    }
    setTimeout(function(){ if (document.activeElement !== inp){ inp.focus(); } }, 0);
    return el("form", { class: "ask", on: { submit: save } }, [
      el("label", { class: "lbl", for: "renommer", text: "Nouveau prénom pour " + p.name }),
      inp,
      el("p", { class: "hint", text: "Seul le prénom affiché change. Le tirage et les enveloppes déjà ouvertes ne bougent pas." }),
      el("div", { class: "row" }, [
        el("button", { class: "btn btn-primary", type: "submit", disabled: busy, text: "Enregistrer" }),
        el("button", { class: "btn btn-ghost", type: "button", text: "Annuler", on: { click: cancel } })
      ])
    ]);
  }
  /* ajouter un oublié dans un tirage déjà lancé */
  function addBlock(){
    var left = state.people.filter(function(p){ return !p.opened_at; }).length;
    var inp = el("input", { type: "text", id: "oublie", maxlength: "30", autocapitalize: "words", autocomplete: "off", placeholder: "Son prénom" });
    inp.value = addValue;
    inp.addEventListener("input", function(){ addValue = inp.value; });
    function cancel(){ adding = false; addValue = ""; error.textContent = ""; render(); }
    function save(e){
      e.preventDefault();
      var v = inp.value.trim().replace(/\s+/g, " ");
      if (!v) return;
      call("santa_admin_insert", { p_name: v });
    }
    setTimeout(function(){ if (document.activeElement !== inp) inp.focus(); }, 0);
    return el("form", { class: "panel confirm-panel", on: { submit: save } }, [
      el("h2", { text: "Ajouter une personne oubliée" }),
      el("p", { class: "hint", text: left
        ? "Ceux qui ont déjà tiré gardent exactement le même tirage. Une des " + left + " personnes qui n'ont pas encore tiré, choisie au hasard, offrira à la nouvelle personne, et celle-ci reprend son ancien tirage."
        : "Tout le monde a déjà tiré : il n'est plus possible d'ajouter quelqu'un sans refaire tout le tirage." }),
      left ? el("label", { class: "lbl", for: "oublie", text: "Prénom à ajouter" }) : null,
      left ? inp : null,
      error.textContent ? el("p", { class: "error", text: error.textContent }) : null,
      el("div", { class: "row" }, [
        left ? el("button", { class: "btn btn-primary", type: "submit", disabled: busy, text: "Ajouter au tirage" }) : null,
        el("button", { class: "btn btn-ghost", type: "button", text: left ? "Annuler" : "Fermer", on: { click: cancel } })
      ])
    ]);
  }
  function startEdit(p){ editing = p.id; editValue = null; asking = null; error.textContent = ""; render(); }

  function renderDraft(){
    var people = state.people, n = people.length;
    var list = n ? el("ul", { class: "tags", id: "liste" }, people.map(function(p){
      return el("li", { class: "tag" }, [
        el("span", { text: p.name }),
        el("button", { class: "x", type: "button", "aria-label": "Renommer " + p.name, text: "✎", on: { click: function(){ startEdit(p); } } }),
        el("button", { class: "x", type: "button", "aria-label": "Retirer " + p.name, text: "×", disabled: busy, on: { click: function(){ call("santa_admin_remove", { p_person: p.id }); } } })
      ]);
    })) : el("p", { class: "empty", text: "La liste est vide. Ajoute le premier prénom, puis les autres, un par un." });
    var launch = confirming
      ? el("div", { class: "confirm" }, [
          el("h2", { text: "La liste est complète ?" }),
          el("p", { class: "hint", text: n + " personnes : " + people.map(function(p){ return p.name; }).join(", ") + ". Dès que le tirage est lancé, chacun peut venir ouvrir son enveloppe." }),
          el("div", { class: "row" }, [
            el("button", { class: "btn btn-primary", type: "button", id: "confirmer", disabled: busy, text: busy ? "Tirage en cours…" : "Oui, lancer le tirage", on: { click: function(){ call("santa_admin_draw"); } } }),
            el("button", { class: "btn btn-ghost", type: "button", text: "Modifier la liste", on: { click: function(){ confirming = false; render(); } } })
          ])
        ])
      : el("button", { class: "btn btn-primary btn-wide", type: "button", id: "lancer", text: "Lancer le tirage", disabled: n < 3 || busy, on: { click: function(){
          var p = input.value.trim() ? addNames() : Promise.resolve();
          p.then(function(){ if (state.people.length >= 3){ confirming = true; render(); } });
        } } });
    return [
      head("Accès administrateur", "La liste ", "des invités", "Inscris tout le monde, puis lance le tirage. Personne ne voit le résultat, toi non plus."),
      el("section", { class: "panel" }, [
        el("label", { class: "lbl", for: "prenom", text: "Qui participe ?" }),
        el("form", { class: "row", on: { submit: function(e){ e.preventDefault(); addNames(); } } }, [
          input, el("button", { class: "btn btn-ghost", type: "submit", text: "Ajouter", disabled: busy })
        ]),
        error, list,
        editing && people.filter(function(p){ return p.id === editing; })[0] ? editBlock(people.filter(function(p){ return p.id === editing; })[0]) : null,
        el("p", { class: "hint", text: n < 3 ? "Il faut au moins 3 personnes." + (n ? " Encore " + (3 - n) + "." : "") : n + " personnes dans la liste." }),
        launch
      ])
    ];
  }

  function renderDrawn(){
    var people = state.people;
    var done = people.filter(function(p){ return p.opened_at; }).length;
    var msg = "Le Secret Santa de la famille est lancé ! Va sur le site, entre ton prénom et découvre à qui tu offres un cadeau (budget " + BUDGET + ") :";
    var copy = el("button", { class: "btn btn-primary", type: "button", text: "Copier l'adresse du site" });
    copy.addEventListener("click", function(){
      var ok = function(){ copy.textContent = "Copié"; setTimeout(function(){ copy.textContent = "Copier l'adresse du site"; }, 2000); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(siteUrl()).then(ok, function(){});
    });
    var bar = el("div", { class: "bar" }, [el("i")]);
    bar.firstChild.style.width = (people.length ? done / people.length * 100 : 0) + "%";
    var rows = el("ul", { class: "status" }, people.map(function(p){
      var opened = !!p.opened_at;
      var li = el("li", { class: opened ? "is-open" : "" }, [
        el("div", { class: "line" }, [
          el("span", { class: "dot", "aria-hidden": "true" }),
          el("span", { class: "who-name", text: p.name }),
          el("span", { class: "when", text: opened ? "Ouverte le " + dateFmt.format(new Date(p.opened_at)) : "Pas encore ouverte" }),
          el("span", { class: "row-actions" }, [
            editing !== p.id ? el("button", { class: "mini", type: "button", text: "Renommer", on: { click: function(){ startEdit(p); } } }) : null,
            opened && asking !== p.id ? el("button", { class: "mini", type: "button", text: "Débloquer", on: { click: function(){ editing = null; asking = p.id; render(); } } }) : null
          ])
        ])
      ]);
      if (editing === p.id) li.appendChild(editBlock(p));
      if (asking === p.id){
        li.appendChild(el("div", { class: "ask" }, [
          el("p", { class: "hint", text: "À faire si " + p.name + " a changé de téléphone, ou si quelqu'un a ouvert l'enveloppe à sa place. " + p.name + " pourra alors l'ouvrir depuis son appareil. Le tirage ne change pas." }),
          el("div", { class: "row" }, [
            el("button", { class: "btn btn-primary", type: "button", disabled: busy, text: "Débloquer l'enveloppe", on: { click: function(){ call("santa_admin_unlock", { p_person: p.id }); } } }),
            el("button", { class: "btn btn-ghost", type: "button", text: "Annuler", on: { click: function(){ asking = null; render(); } } })
          ])
        ]));
      }
      return li;
    }));
    var dangerBox = null;
    if (danger === "redraw") dangerBox = el("div", { class: "confirm" }, [
      el("h2", { text: "Refaire tout le tirage ?" }),
      el("p", { class: "hint", text: "Tout le monde reçoit une nouvelle personne et devra rouvrir son enveloppe. À faire si quelqu'un a vu une enveloppe qui n'était pas la sienne." }),
      el("div", { class: "row" }, [
        el("button", { class: "btn btn-primary", type: "button", disabled: busy, text: "Refaire le tirage", on: { click: function(){ call("santa_admin_draw"); } } }),
        el("button", { class: "btn btn-ghost", type: "button", text: "Annuler", on: { click: function(){ danger = null; render(); } } })
      ])]);
    if (danger === "reset") dangerBox = el("div", { class: "confirm" }, [
      el("h2", { text: "Annuler le tirage ?" }),
      el("p", { class: "hint", text: "Le tirage actuel est effacé et la liste redevient modifiable (ajouter ou retirer quelqu'un). Il faudra relancer un tirage, et tout le monde devra rouvrir son enveloppe." }),
      el("div", { class: "row" }, [
        el("button", { class: "btn btn-primary", type: "button", disabled: busy, text: "Annuler le tirage", on: { click: function(){ call("santa_admin_reset"); } } }),
        el("button", { class: "btn btn-ghost", type: "button", text: "Garder le tirage", on: { click: function(){ danger = null; render(); } } })
      ])]);
    return [
      head("Accès administrateur", "Le tirage ", "est lancé", "Dis à la famille d'aller sur le site et d'entrer son prénom. Tu suis ici qui a ouvert son enveloppe, jamais qui offre à qui."),
      el("section", { class: "panel" }, [
        el("h2", { text: "À envoyer à la famille" }),
        el("div", { class: "linkbox", id: "lien", text: siteUrl() }),
        el("div", { class: "actions" }, [
          copy,
          el("a", { class: "btn btn-ghost", href: "https://wa.me/?text=" + encodeURIComponent(msg + " " + siteUrl()), target: "_blank", rel: "noopener", text: "Envoyer sur WhatsApp" })
        ])
      ]),
      el("section", { class: "panel" }, [
        el("h2", { text: "Qui a ouvert son enveloppe" }),
        el("p", { class: "lead", text: done === people.length ? "Tout le monde a ouvert son enveloppe." : "Enveloppes ouvertes : " + done + " sur " + people.length + "." }),
        bar, rows, error,
        el("button", { class: "link", type: "button", text: "Actualiser", on: { click: refresh } })
      ]),
      el("div", { class: "links" }, [
        el("button", { class: "link", type: "button", text: "Ajouter une personne oubliée", on: { click: function(){ adding = true; addValue = ""; danger = null; editing = null; asking = null; error.textContent = ""; render(); } } }),
        el("button", { class: "link", type: "button", text: "Refaire tout le tirage", on: { click: function(){ danger = "redraw"; render(); } } }),
        el("button", { class: "link", type: "button", text: "Annuler le tirage et modifier la liste", on: { click: function(){ danger = "reset"; render(); } } })
      ]),
      adding ? addBlock() : null,
      dangerBox
    ];
  }

  function render(){
    if (!state) return;
    var hadFocus = document.activeElement === input;
    body.replaceChildren.apply(body, (state.drawn ? renderDrawn() : renderDraft()).filter(Boolean));
    if (hadFocus) input.focus();
  }

  show([
    topbar([
      el("a", { class: "mini", href: "#", text: "Voir le site", on: { click: function(e){ e.preventDefault(); go(""); } } }),
      el("button", { class: "mini", type: "button", text: "Déconnexion", on: { click: function(){
        rpc("santa_admin_logout", { p_token: token }).catch(function(){});
        store.del("santa.token"); go("");
      } } })
    ]),
    body
  ]);
  body.appendChild(head("Accès administrateur", "Un instant", "…", ""));
  var timer = setInterval(function(){ if (state && state.drawn && !busy && !asking && !danger && !editing && !adding && !document.hidden) refresh(); }, 15000);
  stopScreen = function(){ alive = false; clearInterval(timer); };
  refresh();
}

/* ---------- aiguillage ---------- */
function route(){
  if (!CFG.url || !CFG.key){
    return show([head("Secret Santa de la famille", "Le site est ", "en préparation", "Il sera prêt dans un instant. Reviens un peu plus tard.")]);
  }
  if (location.hash === "#connexion"){
    var open = document.querySelector(".intro");
    if (open){ open.remove(); document.body.classList.remove("staged"); }
    return loginScreen();
  }
  var seen = false; try { seen = sessionStorage.getItem("santa.intro") === "1"; } catch(e){}
  if (!seen && !document.querySelector(".intro")) intro();
  homeScreen();
}
window.addEventListener("hashchange", route);
route();

/* ---------- neige discrète + pluie dorée à l'ouverture ---------- */
(function(){
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var c = document.getElementById("snow"), x = c.getContext("2d"), W, H, flakes = [], sparks = [], dpr = Math.min(window.devicePixelRatio || 1, 2);
  var COLORS = ["#d9b46a", "#f0d49a", "#f4ecdc", "#c2362b"];
  function size(){ W = c.width = innerWidth * dpr; H = c.height = innerHeight * dpr; }
  size(); addEventListener("resize", size);
  for (var i = 0; i < 46; i++) flakes.push({ x: Math.random(), y: Math.random(), r: .6 + Math.random() * 1.8, v: .012 + Math.random() * .03, d: Math.random() * 6.28 });
  burst = function(px, py){
    for (var i = 0; i < 90; i++){
      var a = -Math.PI / 2 + (Math.random() - .5) * 2.6, s = 180 + Math.random() * 420;
      sparks.push({ x: px * dpr, y: py * dpr, vx: Math.cos(a) * s * dpr, vy: Math.sin(a) * s * dpr,
        w: (3 + Math.random() * 5) * dpr, h: (2 + Math.random() * 3) * dpr, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 12,
        life: 0, max: 1.6 + Math.random() * 1.2, col: COLORS[i % COLORS.length] });
    }
  };
  var last = performance.now();
  (function tick(now){
    var dt = Math.min(64, now - last) / 1000; last = now;
    x.clearRect(0, 0, W, H);
    x.fillStyle = "#f4ecdc";
    flakes.forEach(function(f){
      f.y += f.v * dt; f.d += dt * .6;
      if (f.y > 1.02){ f.y = -.02; f.x = Math.random(); }
      x.globalAlpha = .18 + f.r * .14;
      x.beginPath(); x.arc((f.x + Math.sin(f.d) * .008) * W, f.y * H, f.r * dpr, 0, 6.2832); x.fill();
    });
    sparks = sparks.filter(function(p){
      p.life += dt; if (p.life > p.max) return false;
      p.vy += 620 * dpr * dt; p.vx *= (1 - 1.2 * dt); p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      x.globalAlpha = Math.max(0, 1 - p.life / p.max);
      x.fillStyle = p.col;
      x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 1.7)) + 1); x.restore();
      return true;
    });
    x.globalAlpha = 1;
    requestAnimationFrame(tick);
  })(last);
})();
})();
