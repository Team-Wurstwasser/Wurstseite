"use strict";

/* ---------- Konstanten ---------- */
const W = 800, H = 400;               // Spielfeld in Pixeln
const WALL = 16;                      // Dicke der oberen/unteren Wand
const PADDLE_W = 12, PADDLE_H = 80, PADDLE_SPEED = 380, PADDLE_MARGIN = 40;
const AI_SPEED_FACTOR = 0.85;         // Computer-Partner ist etwas langsamer
const BALL_SIZE = 14;
const BALL_START_SPEED = 320, BALL_MAX_SPEED = 640, BALL_SPEEDUP = 12;
const MAX_BOUNCE_ANGLE = Math.PI / 3.2;
const START_LIVES = 8;                // pro Spieler (2 Spieler) bzw. gemeinsam (1 Spieler)
const SERVE_DELAY = 0.8;              // Sekunden Pause nach einem verlorenen Ball
const NAME_MAX = 12;                  // maximale Länge eines Namens
const TOP_N = 5;                      // Einträge in Bestenliste / letzten Spielen

/* Farben kommen aus style.css */
const css = getComputedStyle(document.documentElement);
const cssVar = (name) => css.getPropertyValue(name).trim();
const COLORS = {
  field: cssVar("--field"), wall: cssVar("--wall"), text: cssVar("--text"),
  p1: cssVar("--p1"), p2: cssVar("--p2"), ball: cssVar("--ball"),
};

/* ---------- DOM ---------- */
const $ = (id) => document.getElementById(id);
const canvas = $("game");
const ctx = canvas.getContext("2d");
const ui = {
  hud: $("hud"), streak: $("streak"), best: $("best"),
  p1Bar: $("p1-bar"), p2Bar: $("p2-bar"),
  menu: $("menu"), scores: $("scoreboard"), leave: $("leave-dialog"),
  nameForm: $("name-form"), nameMsg: $("name-msg"), over: $("gameover"), overTitle: $("over-title"), overText: $("over-text"),
};

/* ---------- Spielzustand ---------- */
let state = "menu";                   // menu | scores | playing | paused | confirm | over
let mode = 1;                         // 1 = ein Spieler, 2 = zwei Spieler
let lives = [START_LIVES, START_LIVES];
let hits = [0, 0];                    // Treffer pro Schläger
let streak = 0, runBest = 0;          // aktueller / längster Ballwechsel dieser Runde
let left = null, right = null, ball = null, serveTimer = 0;
let lastEntry = null;                 // zuletzt gespeichertes Ergebnis (wird hervorgehoben)
let resumeState = "playing";          // Zustand vor der Sicherheitsabfrage
let lastTime = performance.now();
const keys = new Set();

/* ---------- Ergebnisse (nur im Arbeitsspeicher) ----------
   Gehen verloren, sobald die Seite neu geladen oder geschlossen wird. */
const emptyBoard = () => ({
  solo: { top: [], bestRally: 0 },
  duo: { matches: [], bestRally: 0 },
});
let board = emptyBoard();
const record = () => (mode === 1 ? board.solo : board.duo);

/* ---------- Anzeige ---------- */
function renderBar(el, n) {
  el.replaceChildren(...Array.from({ length: START_LIVES }, (_, i) => {
    const seg = document.createElement("i");
    if (i >= n) seg.className = "lost";
    return seg;
  }));
  el.setAttribute("aria-label", `${n} von ${START_LIVES} Leben`);
}

function updateHud() {
  const solo = mode === 1;
  ui.hud.dataset.mode = mode;
  $("p1-name").textContent = solo ? "Leben" : "Spieler 1";
  $("p1-label").textContent = solo ? "Punkte" : "Treffer";
  $("p1-score").textContent = solo ? hits[0] + hits[1] : hits[0];
  $("p2-score").textContent = hits[1];
  renderBar(ui.p1Bar, lives[0]);
  renderBar(ui.p2Bar, lives[1]);
  ui.streak.textContent = streak;
  ui.best.textContent = record().bestRally;
}

function fillList(list, entries, text, emptyText, isNew = (e) => e === lastEntry) {
  const items = entries.map((e) => {
    const li = document.createElement("li");
    li.textContent = text(e);
    if (isNew(e)) li.className = "new";
    return li;
  });
  if (!items.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = emptyText;
    items.push(li);
  }
  list.replaceChildren(...items);
}

function winsRanking() {                // Siege pro Name (Groß-/Kleinschreibung egal)
  const tally = new Map();
  for (const m of board.duo.matches) {
    const name = m.names[m.winner];
    const t = tally.get(name.toLowerCase()) || { name, wins: 0 };
    t.wins += 1;
    tally.set(name.toLowerCase(), t);
  }
  return [...tally.values()].sort((a, b) => b.wins - a.wins).slice(0, TOP_N);
}

function renderBoard() {
  $("solo-rally").textContent = board.solo.bestRally;
  fillList($("board-solo"), board.solo.top,
    (e) => `${e.name}: ${e.score} Punkte (Ballwechsel ${e.rally})`,
    "Noch keine Runde gespielt. Starte ein Spiel.");
  $("duo-rally").textContent = board.duo.bestRally;
  fillList($("board-duo"), winsRanking(),
    (t) => `${t.name}: ${t.wins} ${t.wins === 1 ? "Sieg" : "Siege"}`,
    "Noch kein Spiel gespielt. Starte ein Spiel.",
    (t) => Boolean(lastEntry?.names) &&
           t.name.toLowerCase() === lastEntry.names[lastEntry.winner].toLowerCase());
}

/* ---------- Spielablauf ---------- */
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const makePaddle = (x, color) => ({ x, y: (H - PADDLE_H) / 2, color });

function serve() {
  const dir = Math.random() < 0.5 ? -1 : 1;
  const angle = (0.3 + Math.random() * 0.4) * (Math.random() < 0.5 ? -1 : 1);
  ball = {
    x: (W - BALL_SIZE) / 2, y: (H - BALL_SIZE) / 2,
    speed: BALL_START_SPEED,
    vx: Math.cos(angle) * BALL_START_SPEED * dir,
    vy: Math.sin(angle) * BALL_START_SPEED,
    color: COLORS.ball,
  };
  serveTimer = SERVE_DELAY;
}

function startGame(newMode) {
  mode = newMode;
  lives = [START_LIVES, START_LIVES];
  hits = [0, 0]; streak = 0; runBest = 0; lastEntry = null;
  left = makePaddle(PADDLE_MARGIN, COLORS.p1);
  right = makePaddle(W - PADDLE_MARGIN - PADDLE_W, COLORS.p2);
  serve();
  state = "playing";
  ui.menu.hidden = true;
  ui.over.hidden = true;
  ui.hud.style.visibility = "visible";
  updateHud();
}

function showMenu() {
  state = "menu";
  ui.over.hidden = true;
  ui.scores.hidden = true;
  ui.leave.hidden = true;
  ui.menu.hidden = false;
  ui.hud.style.visibility = "hidden";
  $("btn-1p").focus();
}

function showScores() {
  state = "scores";
  renderBoard();
  ui.menu.hidden = true;
  ui.scores.hidden = false;
  $("btn-back").focus();
}

/* Sicherheitsabfrage beim Beenden einer laufenden Runde (Esc) */
function askLeave() {
  resumeState = state;                  // Spiel steht, solange der Dialog offen ist
  state = "confirm";
  ui.leave.hidden = false;
  $("btn-stay").focus();
}

function cancelLeave() {
  ui.leave.hidden = true;
  state = resumeState;
}

function setupNameForm(canName) {
  const solo = mode === 1;
  ui.nameForm.hidden = !canName;
  ui.nameMsg.textContent = "";
  $("name-1-label").textContent = solo ? "Dein Name" : "Name Spieler 1";
  $("name-2-wrap").hidden = solo;
  $("name-1").value = "";
  $("name-2").value = "";
  if (!canName) { $("btn-retry").focus(); return; }
  // Kurze Verzögerung, damit noch gedrückte Spieltasten nicht im Feld landen
  setTimeout(() => { if (state === "over") $("name-1").focus(); }, 600);
}

function finish(loser) {
  state = "over";
  const rec = record();
  let canName = true;                   // Name nur, wenn es einen Eintrag im Scoreboard gibt
  if (mode === 1) {
    const score = hits[0] + hits[1];
    lastEntry = { name: "Spieler", score, rally: runBest };
    if (score > 0) rec.top = [...rec.top, lastEntry].sort((a, b) => b.score - a.score).slice(0, TOP_N);
    const rank = rec.top.indexOf(lastEntry) + 1;
    canName = rank > 0;
    ui.overTitle.textContent = "Game Over";
    ui.overText.textContent = `${score} Punkte, längster Ballwechsel ${runBest}.` +
      (rank ? ` Platz ${rank} im Scoreboard.` : "");
  } else {
    const winner = 1 - loser;
    lastEntry = { names: ["Spieler 1", "Spieler 2"], winner, lives: lives[winner], rally: runBest };
    rec.matches.push(lastEntry);
    ui.overTitle.textContent = `Spieler ${winner + 1} gewinnt`;
    ui.overText.textContent = `${lives[winner]} Leben übrig. Treffer: ${hits[0]} zu ${hits[1]}. ` +
      `Längster Ballwechsel: ${runBest}.`;
  }
  ui.over.hidden = false;
  setupNameForm(canName);
}

function loseLife(missed) {             // missed: 0 = links, 1 = rechts
  const who = mode === 1 ? 0 : missed;  // im Einzelspielermodus gemeinsamer Pool
  lives[who] -= 1;
  streak = 0;
  updateHud();
  if (lives[who] <= 0) finish(who); else serve();
}

/* ---------- Eingabe & Computer-Partner ---------- */
const axis = (up, down) => (keys.has(down) ? 1 : 0) - (keys.has(up) ? 1 : 0);

function aiDirection() {
  const target = ball.vx > 0 ? ball.y + BALL_SIZE / 2 : H / 2;   // sonst zur Mitte
  const diff = target - (right.y + PADDLE_H / 2);
  return Math.abs(diff) < 12 ? 0 : Math.sign(diff);
}

function movePaddle(p, dir, dt, factor = 1) {
  p.y = clamp(p.y + dir * PADDLE_SPEED * factor * dt, WALL, H - WALL - PADDLE_H);
}

/* ---------- Kollision mit Schläger ---------- */
function hitPaddle(p, dir) {            // dir: +1 = Ball fliegt danach nach rechts
  if (ball.vx * dir >= 0) return;       // Ball fliegt nicht auf diesen Schläger zu
  const overlap = ball.x < p.x + PADDLE_W && ball.x + BALL_SIZE > p.x &&
                  ball.y < p.y + PADDLE_H && ball.y + BALL_SIZE > p.y;
  if (!overlap) return;

  const rel = clamp(((ball.y + BALL_SIZE / 2) - (p.y + PADDLE_H / 2)) / (PADDLE_H / 2), -1, 1);
  ball.speed = Math.min(ball.speed + BALL_SPEEDUP, BALL_MAX_SPEED);
  ball.vx = Math.cos(rel * MAX_BOUNCE_ANGLE) * ball.speed * dir;
  ball.vy = Math.sin(rel * MAX_BOUNCE_ANGLE) * ball.speed;
  ball.x = dir > 0 ? p.x + PADDLE_W : p.x - BALL_SIZE;
  ball.color = p.color;                 // Ball übernimmt die Farbe des letzten Spielers

  hits[dir > 0 ? 0 : 1] += 1;
  streak += 1;
  runBest = Math.max(runBest, streak);
  const rec = record();
  if (streak > rec.bestRally) rec.bestRally = streak;
  updateHud();
}

/* ---------- Update & Zeichnen ---------- */
function update(dt) {
  movePaddle(left, mode === 1 ? (axis("KeyW", "KeyS") || axis("ArrowUp", "ArrowDown"))
                              : axis("KeyW", "KeyS"), dt);
  if (mode === 1) movePaddle(right, aiDirection(), dt, AI_SPEED_FACTOR);
  else movePaddle(right, axis("ArrowUp", "ArrowDown"), dt);

  if (serveTimer > 0) { serveTimer -= dt; return; }

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  if (ball.y < WALL) { ball.y = WALL; ball.vy = Math.abs(ball.vy); }
  if (ball.y + BALL_SIZE > H - WALL) { ball.y = H - WALL - BALL_SIZE; ball.vy = -Math.abs(ball.vy); }

  hitPaddle(left, 1);
  hitPaddle(right, -1);

  if (ball.x + BALL_SIZE < 0) loseLife(0);        // links verpasst
  else if (ball.x > W) loseLife(1);               // rechts verpasst
}

function draw() {
  ctx.fillStyle = COLORS.field;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = COLORS.wall;
  ctx.fillRect(0, 0, W, WALL);
  ctx.fillRect(0, H - WALL, W, WALL);
  for (let y = WALL + 8; y < H - WALL - 14; y += 28) ctx.fillRect(W / 2 - 2, y, 4, 14);

  if (!left) return;

  ctx.fillStyle = left.color;  ctx.fillRect(left.x, left.y, PADDLE_W, PADDLE_H);
  ctx.fillStyle = right.color; ctx.fillRect(right.x, right.y, PADDLE_W, PADDLE_H);

  ctx.globalAlpha = serveTimer > 0 ? 0.45 : 1;
  ctx.fillStyle = ball.color;
  ctx.fillRect(ball.x, ball.y, BALL_SIZE, BALL_SIZE);
  ctx.globalAlpha = 1;

  if (state === "paused") {
    ctx.fillStyle = COLORS.text;
    ctx.font = "bold 32px ui-monospace, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText("Pause", W / 2, H / 2);
  }
}

function frame(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;
  if (state === "playing") update(dt);
  draw();
  requestAnimationFrame(frame);
}

/* ---------- Events ---------- */
const PREVENT = new Set(["ArrowUp", "ArrowDown", "Space"]);
const markKey = (code, down) =>
  document.querySelectorAll(`kbd[data-key="${code}"]`).forEach((k) => k.classList.toggle("down", down));

window.addEventListener("keydown", (e) => {
  // Beim Tippen im Namensfeld keine Spieltasten auswerten (Esc bleibt aktiv)
  if (e.target.tagName === "INPUT" && e.code !== "Escape") return;
  if ((state === "playing" || state === "paused") && PREVENT.has(e.code)) e.preventDefault();
  keys.add(e.code);
  markKey(e.code, true);
  if (e.repeat) return;

  if (e.code === "Escape") {
    if (state === "playing" || state === "paused") askLeave();
    else if (state === "confirm") cancelLeave();
    else showMenu();
  }
  else if (e.code === "Enter" && state === "over") startGame(mode);
  else if (e.code === "Space" && (state === "playing" || state === "paused")) {
    state = state === "playing" ? "paused" : "playing";
  }
});

window.addEventListener("keyup", (e) => { keys.delete(e.code); markKey(e.code, false); });
window.addEventListener("blur", () => {
  keys.clear();
  document.querySelectorAll("kbd.down").forEach((k) => k.classList.remove("down"));
  if (state === "playing") state = "paused";
});

$("btn-1p").addEventListener("click", () => startGame(1));
$("btn-2p").addEventListener("click", () => startGame(2));
$("btn-retry").addEventListener("click", () => startGame(mode));
$("btn-menu").addEventListener("click", showMenu);
$("btn-stay").addEventListener("click", cancelLeave);
$("btn-leave").addEventListener("click", showMenu);
ui.nameForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!lastEntry) return;
  const clean = (id, fallback) => $(id).value.trim().slice(0, NAME_MAX) || fallback;
  if (mode === 1) {
    lastEntry.name = clean("name-1", "Spieler");
  } else {
    lastEntry.names = [clean("name-1", "Spieler 1"), clean("name-2", "Spieler 2")];
    ui.overTitle.textContent = `${lastEntry.names[lastEntry.winner]} gewinnt`;
  }
  ui.nameMsg.textContent = "Gespeichert. Du findest den Namen im Scoreboard.";
  $("btn-retry").focus();
});
$("btn-scores").addEventListener("click", showScores);
$("btn-back").addEventListener("click", showMenu);
$("btn-reset").addEventListener("click", () => {
  if (!confirm("Alle Ergebnisse dieser Sitzung löschen?")) return;
  board = emptyBoard(); lastEntry = null;
  renderBoard(); updateHud();
});

updateHud();
showMenu();
requestAnimationFrame(frame);
