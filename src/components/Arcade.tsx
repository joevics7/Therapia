"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Sheet } from "@/components/ui";
import {
  FIGHTERS, MAX_STAKE, RACERS, THROWERS, THROW_MAX, TRIP_BUCKETS, type ThrowLevel, type Trip, type TripBucket, type WhotCard, type Wallet,
  dealWhot, hiLoMults, hiLoNext, hiLoStart, multFor, newMatch, newTrip, raceMults, raceStep, selfThrow, throwOutcome, tripBucket, tripLimits, tripMults, tripRun, tugChance, tugPath, tugWinner, whotName, winnings,
} from "@/lib/arcade";

type GameId = "throw" | "race" | "hilo" | "trip" | "tug" | "cards";
const GAMES: { id: GameId; name: string; emoji: string; blurb: string; how: string }[] = [
  { id: "throw", name: "Ball Throw", emoji: "⚾", blurb: "Bet on how far the ball goes, or throw it yourself.", how: "Pick Over or Under the line, then watch the throw: its speed (Slow to Lightning) is a surprise every time, and a right call doubles your coins." },
  { id: "race", name: "Danfo Race", emoji: "🚌", blurb: "Five rides, one winner. Pick yours.", how: "Pick the ride you think will cross the line first: all five have the same chance, and a win pays the number shown." },
  { id: "hilo", name: "Higher or Lower", emoji: "🔢", blurb: "Read the trend: will the next number go up or down?", how: "Study the last numbers, then guess if the next one goes Higher or Lower; big jumps can happen, and the harder call pays more." },
  { id: "trip", name: "Lagos Trip", emoji: "🚗", blurb: "Watch the drive and bet on the time.", how: "Bet on how long the drive will take: Quick, About right or Stuck. Watch the car and the clock: rain, accidents and shortcuts can change everything." },
  { id: "cards", name: "Pick the Card", emoji: "🃏", blurb: "Find the hidden Whot card.", how: "A Whot card is shown at the top and it is hiding among the face-down cards: tap the one you think it is. The more cards in play, the more a right pick pays." },
  { id: "tug", name: "Tug of War", emoji: "🪢", blurb: "Back a fighter and watch the rope swing.", how: "Back the fighter you think will win the rope: strength helps only a little, so upsets happen, and the less likely winner pays more." },
];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NUDGE_AT = 8;

type Ctx = { coins: number; settle: (delta: number) => void };

function Stake({ coins, stake, setStake, disabled }: { coins: number; stake: number; setStake: (n: number) => void; disabled?: boolean }) {
  const max = Math.min(MAX_STAKE, coins);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <span className="eyebrow">How many coins? (up to {MAX_STAKE})</span>
      <span className="row" style={{ gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" disabled={disabled || n > max} aria-pressed={stake === n} className={`btn sm ${stake === n ? "primary" : "soft"}`} onClick={() => setStake(n)}>{n}</button>
        ))}
      </span>
    </div>
  );
}

function Result({ msg }: { msg: string | null }) {
  return <p role="status" aria-live="polite" className="fine" style={{ minHeight: 22, margin: 0, fontWeight: 700 }}>{msg}</p>;
}

/** Shared pattern: pay or take the stake once the reveal has finished. */
function useRound({ coins, settle }: { coins: number; settle: (d: number) => void }) {
  const [stake, setStake] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (stake > Math.min(MAX_STAKE, coins) && coins > 0) setStake(Math.min(MAX_STAKE, coins)); }, [coins, stake]);
  const finish = (won: boolean | "push", mult: number) => {
    if (won === "push") setMsg("A tie, so your coins stay with you.");
    else if (won) { const w = winnings(stake, mult); settle(w); setMsg(`You won +${w} 🪙`); }
    else { settle(-stake); setMsg(`You lost ${stake} 🪙. It's just for fun.`); }
    setBusy(false);
  };
  return { stake, setStake, busy, setBusy, msg, setMsg, finish };
}

// ---------- 1. Ball Throw ----------
function BallThrow({ coins, settle }: Ctx) {
  const [mode, setMode] = useState<"bet" | "play">("bet");
  return (
    <div className="stack">
      <span className="row" style={{ gap: 6 }}>
        <button className={`btn sm ${mode === "bet" ? "primary" : "soft"}`} onClick={() => setMode("bet")}>Bet on a throw</button>
        <button className={`btn sm ${mode === "play" ? "primary" : "soft"}`} onClick={() => setMode("play")}>Throw it yourself</button>
      </span>
      {mode === "bet" ? <ThrowBet coins={coins} settle={settle} /> : <ThrowSelf />}
    </div>
  );
}
function ThrowBet({ coins, settle }: { coins: number; settle: (d: number) => void }) {
  const r = useRound({ coins, settle });
  const [i, setI] = useState(() => Math.floor(Math.random() * THROWERS.length));
  const [dist, setDist] = useState<number | null>(null);
  const [level, setLevel] = useState<ThrowLevel | null>(null);
  const [fly, setFly] = useState(false);
  const t = THROWERS[i], line = Math.round(t.avg);
  async function go(over: boolean) {
    r.setBusy(true); r.setMsg(null);
    const o = throwOutcome(t); setDist(o.dist); setLevel(o.level); setFly(false);
    await wait(50); setFly(true); await wait(o.level.secs * 1000 + 150);
    r.finish(o.dist === line ? "push" : (o.dist > line) === over, 2);
  }
  return (
    <div className="stack">
      <div className="card stack" style={{ gap: 6 }}>
        <b>{t.emoji} {t.name} is about to throw</b>
        <span className="muted">Usually around {t.avg} m, but every throw comes at a different speed. The line is <b>{line} m</b>.</span>
        <div aria-hidden="true" style={{ position: "relative", height: 34, background: "var(--surface2)", borderRadius: 99, overflow: "hidden" }}>
          <span style={{ position: "absolute", left: `${(line / THROW_MAX) * 100}%`, top: 0, bottom: 0, width: 2, background: "var(--ink)" }} />
          <span style={{ position: "absolute", top: 4, left: fly && dist !== null ? `calc(${Math.min(96, (dist / THROW_MAX) * 100)}% - 12px)` : 4, transition: fly && level ? `left ${level.secs}s ease-out` : "none", fontSize: 22 }}>{fly && level?.level === 5 ? "🚀" : "⚾"}</span>
        </div>
        <span className="row" style={{ gap: 4 }} aria-label={level && (fly || r.busy || dist !== null) ? `Speed level ${level.level} of 5, ${level.name}` : "Speed not known yet"}>
          <span className="fine">Speed:</span>
          {[1, 2, 3, 4, 5].map((n) => <span key={n} aria-hidden="true" style={{ width: 22, height: 8, borderRadius: 4, background: level && dist !== null && n <= level.level ? "var(--ink)" : "var(--surface2)" }} />)}
          <span className="fine">{level && dist !== null ? `${level.level}/5 ${level.name}` : "a surprise"}</span>
        </span>
        {dist !== null && !r.busy && <b>It landed at {dist} m.</b>}
      </div>
      <Stake coins={coins} stake={r.stake} setStake={r.setStake} disabled={r.busy} />
      <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className="btn accent" disabled={r.busy || coins < 1} onClick={() => go(true)}>Over {line} m</button>
        <button className="btn accent" disabled={r.busy || coins < 1} onClick={() => go(false)}>Under {line} m</button>
        <button className="btn ghost sm" disabled={r.busy} onClick={() => { setI(Math.floor(Math.random() * THROWERS.length)); setDist(null); setLevel(null); setFly(false); r.setMsg(null); }}>New thrower</button>
      </span>
      <span className="fine">Win and you double your coins.</span>
      <Result msg={r.msg} />
    </div>
  );
}
function ThrowSelf() {
  const [power, setPower] = useState(0);
  const [running, setRunning] = useState(true);
  const [dist, setDist] = useState<number | null>(null);
  const [best, setBest] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    if (!running) return;
    const t0 = performance.now();
    const tick = (now: number) => { const x = ((now - t0) / 900) % 2; setPower(x < 1 ? x : 2 - x); raf.current = requestAnimationFrame(tick); };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [running]);
  function stop() { cancelAnimationFrame(raf.current); setRunning(false); const d = selfThrow(power); setDist(d); setBest((b) => Math.max(b, d)); }
  return (
    <div className="card stack">
      <b>Stop the bar in the middle for the longest throw.</b>
      <div aria-hidden="true" style={{ position: "relative", height: 26, background: "var(--surface2)", borderRadius: 99, overflow: "hidden" }}>
        <span style={{ position: "absolute", left: "45%", width: "10%", top: 0, bottom: 0, background: "color-mix(in srgb, var(--green) 35%, transparent)" }} />
        <span style={{ position: "absolute", left: `calc(${power * 100}% - 3px)`, width: 6, top: 0, bottom: 0, background: "var(--ink)", borderRadius: 3 }} />
      </div>
      {dist !== null && <b role="status">You threw {dist} m. {dist >= best ? "Your best so far!" : `Your best is ${best} m.`}</b>}
      {running ? <button className="btn accent" onClick={stop}>Throw!</button> : <button className="btn soft" onClick={() => { setDist(null); setRunning(true); }}>Throw again</button>}
      <span className="fine">Just for fun. No coins used or won.</span>
    </div>
  );
}

// ---------- 2. Danfo Race ----------
const MEDAL = ["🥇", "🥈", "🥉", "4th", "5th"];
function Race({ coins, settle }: Ctx) {
  const r = useRound({ coins, settle });
  const mults = raceMults();
  const [pickI, setPickI] = useState(1);
  const [prog, setProg] = useState<number[]>(RACERS.map(() => 0));
  const [order, setOrder] = useState<number[] | null>(null);
  async function go() {
    r.setBusy(true); r.setMsg(null); setOrder(null);
    let p = RACERS.map(() => 0); setProg(p);
    for (let n = 0; n < 200; n++) {
      await wait(110); p = raceStep(p); setProg(p);
      if (Math.max(...p) >= 100) break;
    }
    const rank = p.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
    setOrder(rank);
    r.finish(rank[0] === pickI, mults[pickI]);
  }
  return (
    <div className="stack">
      <div className="card stack" style={{ gap: 8 }}>
        {RACERS.map((x, i) => (
          <div key={x.id}>
            <span className="fine">{order ? `${MEDAL[order.indexOf(i)]} ` : ""}{x.emoji} {x.name}{pickI === i ? " (your pick)" : ""}</span>
            <div aria-hidden="true" style={{ height: 22, background: "var(--surface2)", borderRadius: 99, position: "relative", overflow: "hidden" }}>
              <span style={{ position: "absolute", top: 0, left: `calc(${Math.min(100, prog[i])}% - ${Math.min(100, prog[i]) * 0.22}px)`, transition: "left .1s linear", fontSize: 18 }}>{x.emoji}</span>
            </div>
          </div>
        ))}
      </div>
      <Stake coins={coins} stake={r.stake} setStake={r.setStake} disabled={r.busy} />
      <span className="eyebrow">Pick the winner (pays ×{mults[0]})</span>
      <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {RACERS.map((x, i) => <button key={x.id} disabled={r.busy} aria-pressed={pickI === i} className={`btn sm ${pickI === i ? "primary" : "soft"}`} onClick={() => setPickI(i)}>{x.emoji} {x.name}</button>)}
      </span>
      <button className="btn accent" disabled={r.busy || coins < 1} onClick={go}>Start the race</button>
      <Result msg={r.msg} />
    </div>
  );
}

// ---------- 3. Higher or Lower ----------
function HiLo({ coins, settle }: Ctx) {
  const r = useRound({ coins, settle });
  const [hist, setHist] = useState<number[]>(() => [hiLoStart()]);
  const [next, setNext] = useState<number | null>(null);
  const n = hist[hist.length - 1];
  const m = hiLoMults(n);
  async function go(higher: boolean) {
    r.setBusy(true); r.setMsg(null);
    const x = hiLoNext(n); setNext(null);
    await wait(700); setNext(x); await wait(700);
    r.finish(x === n ? "push" : (x > n) === higher, higher ? m.higher : m.lower);
    setHist((h) => [...h, x].slice(-7)); setNext(null);
  }
  return (
    <div className="stack">
      <div className="card" style={{ textAlign: "center" }}>
        <span className="eyebrow">Current number (1 to 100)</span>
        <b className="display" style={{ display: "block", fontSize: 56 }}>{n}</b>
        {hist.length > 1 && <span className="fine">Recent: {hist.slice(0, -1).join(" → ")}</span>}
        <span className="muted" style={{ display: "block" }}>Next: {next === null ? (r.busy ? "…" : "?") : <b>{next}</b>}</span>
      </div>
      <Stake coins={coins} stake={r.stake} setStake={r.setStake} disabled={r.busy} />
      <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className="btn accent" disabled={r.busy || coins < 1 || n === 100} onClick={() => go(true)}>Higher ×{m.higher}</button>
        <button className="btn accent" disabled={r.busy || coins < 1 || n === 1} onClick={() => go(false)}>Lower ×{m.lower}</button>
      </span>
      <Result msg={r.msg} />
    </div>
  );
}

// ---------- 4. Lagos Trip ----------
const ZONE = { quick: "#2f9e5b", normal: "#e0a800", stuck: "#d6453d" } as const;
function LagosTrip({ coins, settle }: Ctx) {
  const r = useRound({ coins, settle });
  const [trip, setTrip] = useState<Trip>(() => newTrip());
  const [clock, setClock] = useState(0);
  const [car, setCar] = useState(0); // 0..1 along the road
  const [note, setNote] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const mult = tripMults(trip), { lo, hi } = tripLimits(trip);
  const maxT = Math.round(hi * 1.7);
  const [from, to] = trip.route.name.split(" to ");
  async function go(pick: TripBucket) {
    r.setBusy(true); r.setMsg(null); setDone(null); setClock(0); setCar(0); setNote(`${trip.cond.label}. Off we go!`);
    const { mins, event } = tripRun(trip);
    const N = 36;
    for (let k = 1; k <= N; k++) {
      await wait(100); const f = k / N;
      setClock(Math.round(mins * f));
      // the car crawls through an accident and zips through a shortcut
      setCar(event === "accident" ? (f < 0.4 ? (f / 0.4) * 0.5 : f < 0.75 ? 0.5 + (f - 0.4) * 0.1 : 0.535 + ((f - 0.75) / 0.25) * 0.465)
        : event === "shortcut" ? (f < 0.35 ? (f / 0.35) * 0.35 : f < 0.6 ? 0.35 + ((f - 0.35) / 0.25) * 0.45 : 0.8 + ((f - 0.6) / 0.4) * 0.2) : f);
      if (k === 12 && event === "accident") setNote("🚨 Accident ahead! Traffic is crawling.");
      if (k === 12 && event === "shortcut") setNote("🛣️ A driver shows you a shortcut!");
      if (k === 24 && event) setNote(event === "accident" ? "🚧 Finally moving again…" : "💨 Open road, you are flying!");
      if (k === 24 && !event) setNote("🚗 Traffic is moving as usual.");
    }
    setDone(mins); setNote(`🏁 Arrived in ${mins} min`);
    r.finish(tripBucket(trip, mins) === pick, mult[pick]);
    await wait(2200); setTrip(newTrip()); setClock(0); setCar(0); setDone(null); setNote(null);
  }
  const range: Record<TripBucket, string> = { quick: `under ${lo} min`, normal: `${lo} to ${hi} min`, stuck: `over ${hi} min` };
  const pct = (m: number) => `${Math.min(100, (m / maxT) * 100)}%`;
  return (
    <div className="stack">
      <div className="card stack" style={{ gap: 10 }}>
        <b>{from} → {to}</b>
        <span className="fine">Usual drive about {trip.route.mins} min. Today: {trip.cond.label}</span>
        {/* the road */}
        <div aria-hidden="true" style={{ position: "relative", height: 56, background: "#3a3a46", borderRadius: 14, overflow: "hidden" }}>
          <span style={{ position: "absolute", left: 0, right: 0, top: "50%", borderTop: "3px dashed rgba(255,255,255,.55)" }} />
          <span style={{ position: "absolute", left: 6, top: 4, fontSize: 18 }}>📍</span>
          <span style={{ position: "absolute", right: 6, top: 4, fontSize: 18 }}>🏁</span>
          <span style={{ position: "absolute", top: 14, left: `calc(${car * 100}% - ${car * 30}px)`, transition: "left .12s linear", fontSize: 28 }}>🚗</span>
        </div>
        <span className="fine" style={{ display: "flex", justifyContent: "space-between" }}><span>{from}</span><span>{to}</span></span>
        {/* the clock and gauge */}
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <b className="display" style={{ fontSize: 30 }} aria-live="off">⏱ {clock} min</b>
          <span className="fine" style={{ textAlign: "right", maxWidth: "55%" }}>{note ?? "Pick how long you think it will take."}</span>
        </div>
        <div aria-hidden="true" style={{ position: "relative", height: 18, borderRadius: 99, overflow: "hidden", display: "flex" }}>
          <span style={{ width: pct(lo), background: ZONE.quick }} />
          <span style={{ width: `calc(${pct(hi)} - ${pct(lo)})`, background: ZONE.normal }} />
          <span style={{ flex: 1, background: ZONE.stuck }} />
          <span style={{ position: "absolute", top: 0, bottom: 0, left: `calc(${pct(clock)} - 2px)`, width: 4, background: "var(--ink)", transition: "left .1s linear" }} />
        </div>
        <span className="fine" style={{ display: "flex", justifyContent: "space-between" }}><span>0</span><span>{lo}</span><span>{hi}</span><span>{maxT}+ min</span></span>
      </div>
      <Stake coins={coins} stake={r.stake} setStake={r.setStake} disabled={r.busy} />
      <span className="eyebrow">How long will the drive take?</span>
      <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {TRIP_BUCKETS.map((b) => (
          <button key={b.id} className="btn" style={{ background: ZONE[b.id], color: "#fff", flex: "1 1 90px" }} disabled={r.busy || coins < 1} onClick={() => go(b.id)}>
            {done !== null && tripBucket(trip, done) === b.id ? "✓ " : ""}{b.label} ×{mult[b.id]}<br /><span className="fine" style={{ color: "inherit" }}>{range[b.id]}</span>
          </button>
        ))}
      </span>
      <Result msg={r.msg} />
    </div>
  );
}

// ---------- 6. Pick the Card (Whot) ----------
const SHAPE_LOOK = { circle: { g: "●", c: "#c0392b" }, triangle: { g: "▲", c: "#1d4ed8" }, cross: { g: "✚", c: "#15803d" }, square: { g: "■", c: "#b45309" }, star: { g: "★", c: "#7c3aed" } } as const;
function WhotFace({ card, big }: { card: WhotCard; big?: boolean }) {
  const w = card.shape === "whot", look = w ? null : SHAPE_LOOK[card.shape as keyof typeof SHAPE_LOOK], col = look?.c ?? "#9b1c1c";
  const f = big ? 1.7 : 1;
  return (
    <span aria-hidden="true" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", padding: `${3 * f}px ${4 * f}px`, color: col, fontWeight: 800, lineHeight: 1, textAlign: "left" }}>
      <span style={{ fontSize: 13 * f }}>{card.n}</span>
      <span style={{ textAlign: "center", fontSize: (w ? 11 : 26) * f, letterSpacing: w ? 0.5 : 0 }}>{w ? "WHOT" : look!.g}</span>
      <span style={{ fontSize: 13 * f, alignSelf: "flex-end", transform: "rotate(180deg)" }}>{card.n}</span>
    </span>
  );
}
function Cards({ coins, settle }: Ctx) {
  const r = useRound({ coins, settle });
  const [deal, setDeal] = useState(() => dealWhot());
  const [shown, setShown] = useState(false);
  const [chosen, setChosen] = useState<number | null>(null);
  const [shuffling, setShuffling] = useState(false);
  async function go(i: number) {
    r.setBusy(true); r.setMsg(null); setChosen(i);
    await wait(500); setShown(true);
    r.finish(i === deal.at, deal.mult);
    await wait(2400); setShown(false); setChosen(null); setShuffling(true); setDeal(dealWhot()); await wait(900); setShuffling(false);
  }
  return (
    <div className="stack">
      <div className="card stack" style={{ alignItems: "center", textAlign: "center" }}>
        <span className="muted">Find this card</span>
        <span style={{ width: 84, height: 126, background: "#fff", border: "2px solid var(--line)", borderRadius: 12, display: "block", boxShadow: "0 2px 8px rgba(0,0,0,.12)" }} role="img" aria-label={`Find ${whotName(deal.target)}`}><WhotFace card={deal.target} big /></span>
        <span className="fine">It is hiding among {deal.count} cards. A right pick pays ×{deal.mult}.</span>
      </div>
      <div className={shuffling ? "whot-grid shuffling" : "whot-grid"}>
        {deal.faces.map((c, i) => {
          const up = shown, hit = up && i === deal.at;
          return (
            <button key={`${i}-${whotName(c)}`} type="button" aria-label={up ? `Card ${i + 1}: ${whotName(c)}` : `Card ${i + 1}, face down`} disabled={r.busy || shown || shuffling || coins < 1} onClick={() => go(i)}
              style={{ aspectRatio: "2 / 3", borderRadius: 9, padding: 0, cursor: "pointer", overflow: "hidden", transition: "transform .25s",
                transform: chosen === i ? "translateY(-6px)" : "none",
                border: hit ? "3px solid var(--green)" : chosen === i ? "3px solid var(--ink)" : "1px solid var(--line)",
                background: up ? "#fff" : "repeating-linear-gradient(135deg, #9b1c1c 0 7px, #7a1414 7px 14px)", color: "#fff", fontWeight: 800, fontSize: 11 }}>
              {up ? <WhotFace card={c} /> : "WHOT"}
            </button>
          );
        })}
      </div>
      <Stake coins={coins} stake={r.stake} setStake={r.setStake} disabled={r.busy} />
      <span className="fine">Tap the card you think is the one shown above.</span>
      <Result msg={r.msg} />
    </div>
  );
}

// ---------- 5. Tug of War ----------
function Tug({ coins, settle }: Ctx) {
  const r = useRound({ coins, settle });
  const [[a, b], setM] = useState<readonly [number, number]>(() => newMatch());
  const [pos, setPos] = useState(50); // 0 = left fighter wins, 100 = right fighter wins
  const pa = tugChance(a, b), mult = [multFor(pa), multFor(1 - pa)];
  async function go(side: 0 | 1) {
    r.setBusy(true); r.setMsg(null); setPos(50);
    const w = tugWinner(a, b);
    for (const x of tugPath(w)) { await wait(240); setPos(x); }
    r.finish(w === side, mult[side]);
    await wait(1800); setM(newMatch()); setPos(50);
  }
  const F = (i: number, lean: number) => (
    <span style={{ textAlign: "center", flex: "0 0 74px" }}>
      <span style={{ display: "inline-block", fontSize: 42, transition: "transform .24s", transform: `translateX(${lean}px)` }} aria-hidden="true">{FIGHTERS[i].emoji}</span><br />
      <b>{FIGHTERS[i].name}</b><br /><span className="fine">strength {FIGHTERS[i].power}/10</span>
    </span>
  );
  return (
    <div className="stack">
      <div className="card stack">
        <span className="row" style={{ alignItems: "center", gap: 6 }}>
          {F(a, (50 - pos) * -0.25)}
          <span aria-hidden="true" style={{ position: "relative", flex: 1, height: 70 }}>
            <span style={{ position: "absolute", left: 0, right: 0, top: 30, height: 9, borderRadius: 5, background: "repeating-linear-gradient(90deg, #b08850 0 8px, #8a6a3a 8px 13px)" }} />
            <span style={{ position: "absolute", left: "50%", top: 14, bottom: 14, borderLeft: "2px dashed var(--line)" }} />
            <span style={{ position: "absolute", top: 8, left: `calc(${pos}% - 12px)`, transition: "left .24s ease-in-out", fontSize: 28 }}>🚩</span>
          </span>
          {F(b, (pos - 50) * 0.25)}
        </span>
        <span className="fine" style={{ textAlign: "center" }}>Pull the flag all the way to your fighter&rsquo;s side.</span>
      </div>
      <Stake coins={coins} stake={r.stake} setStake={r.setStake} disabled={r.busy} />
      <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className="btn accent" disabled={r.busy || coins < 1} onClick={() => go(0)}>Back {FIGHTERS[a].name} ×{mult[0]}</button>
        <button className="btn accent" disabled={r.busy || coins < 1} onClick={() => go(1)}>Back {FIGHTERS[b].name} ×{mult[1]}</button>
      </span>
      <Result msg={r.msg} />
    </div>
  );
}

/** The mini-games, shown when someone feels the urge to bet. Coins are made up and can't be bought or cashed out. */
export default function Arcade({ wallet, setWallet, onDone }: { wallet: Wallet; setWallet: (f: (w: Wallet) => Wallet) => void; onDone: (after: "much" | "bit" | "same" | "more" | null, rounds: number) => void }) {
  const [game, setGame] = useState<GameId | null>(null);
  const [rounds, setRounds] = useState(0);
  const [rating, setRating] = useState(false);
  const [seen, setSeen] = useState(0); // the round count at which the reminder was last closed
  const nudge = rounds > 0 && rounds % NUDGE_AT === 0 && seen !== rounds;
  const settle = useCallback((delta: number) => { setWallet((w) => ({ ...w, coins: Math.max(0, w.coins + delta) })); setRounds((n) => n + 1); }, [setWallet]);
  const coins = wallet.coins;

  if (rating) {
    return (
      <div className="card stack">
        <h2 className="display">How is the urge now?</h2>
        {([["much", "Much less"], ["bit", "A bit less"], ["same", "About the same"], ["more", "Stronger"]] as const).map(([k, l]) => (
          <button key={k} className="btn soft" onClick={() => onDone(k, rounds)}>{l}</button>
        ))}
        <p className="fine">If it&rsquo;s still strong, you&rsquo;re not alone. <Link href="/groups">Open a group</Link> and talk to someone now.</p>
      </div>
    );
  }

  return (
    <>
      <h1 className="display ptitle">Play instead</h1>
      <p className="muted">Bet made-up coins on a quick game. No real money, ever. Coins can&rsquo;t be bought or cashed out.</p>
      <div className="card row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <b className="display" style={{ fontSize: 26 }} aria-label={`${coins} coins`}>🪙 {coins}</b>
        <span className="fine">+10 every day · +30 for each day without a bet</span>
      </div>
      {nudge && (
        <Sheet center onClose={() => setSeen(rounds)}>
          <h3 className="display">That&rsquo;s {rounds} rounds</h3>
          <p>Take a moment. How is the urge? You can stop whenever you like.</p>
          <button className="btn primary" onClick={() => { setSeen(rounds); setRating(true); }}>I&rsquo;m done for now</button>
          <Link className="btn soft" href="/groups">Talk to a group</Link>
          <button className="btn soft" onClick={() => { window.location.hash = "breathe"; }}>Breathe</button>
          <button className="btn ghost" onClick={() => setSeen(rounds)}>Keep playing</button>
        </Sheet>
      )}
      {coins < 1 && (
        <div className="card stack" role="status">
          <b>You&rsquo;re out of coins for today.</b>
          <span className="muted">You get 10 more tomorrow. For now you can still throw the ball yourself (free), breathe, or talk to someone.</span>
          <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <Link className="btn soft sm" href="/groups">Talk to a group</Link>
            <button className="btn ghost sm" onClick={() => { window.location.hash = "breathe"; }}>Breathe</button>
          </span>
        </div>
      )}
      {game === null ? (
        <div className="stack">
          {GAMES.map((g) => (
            <button key={g.id} className="card row adm-line" style={{ textAlign: "left", gap: 12, cursor: "pointer" }} onClick={() => setGame(g.id)} disabled={coins < 1 && g.id !== "throw"}>
              <span style={{ fontSize: 30 }} aria-hidden="true">{g.emoji}</span>
              <span><b>{g.name}</b><br /><span className="muted">{g.blurb}</span></span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <button className="btn ghost sm" onClick={() => setGame(null)}>← All games</button>
          <h2 className="display">{GAMES.find((g) => g.id === game)?.name}</h2>
          <p className="card fine" style={{ margin: 0 }}><span><b>How to play:</b> {GAMES.find((g) => g.id === game)?.how}</span></p>
          {game === "throw" && <BallThrow coins={coins} settle={settle} />}
          {game === "race" && <Race coins={coins} settle={settle} />}
          {game === "hilo" && <HiLo coins={coins} settle={settle} />}
          {game === "trip" && <LagosTrip coins={coins} settle={settle} />}
          {game === "tug" && <Tug coins={coins} settle={settle} />}
          {game === "cards" && <Cards coins={coins} settle={settle} />}
        </>
      )}
      <button className="btn primary" onClick={() => setRating(true)}>I&rsquo;m done. Take me back</button>
      <p className="fine">These are for fun and to ride out an urge. They don&rsquo;t change real odds or money.</p>
    </>
  );
}
