import type { BoardState, Seat, Step } from "backgammon-ui";

export const TURN_MS = 90_000;
export type Player = { id: string; name: string; avatarUrl?: string | null; avatarColor?: string; isBot?: boolean };
export type Move = Step & { die: number };
type Position = { board: BoardState; remaining: number[] };
export type Match = Position & {
  showHints: boolean;
  players: Player[];
  phase: "lobby" | "playing" | "finished";
  turn: Seat;
  turnNumber: number;
  deadline: number;
  dice: number[];
  history: Position[];
  score: [number, number];
  win: number;
  rematch: string[];
  departed?: string;
  botAt?: number;
};
export type Command = { action: "join" | "leave" | "start" | "roll" | "undo" | "end_turn" | "rematch" | "add_bot" | "remove_bot" }
  | { action: "create"; showHints?: boolean }
  | { action: "move"; from: Step["from"]; to: Step["to"]; die?: number };

export class TableError extends Error {}

export function newTable(host: Player, showHints = true): Match {
  // Absolute indices match the board component. White moves toward index 0.
  const points = Array(24).fill(0);
  for (const [pip, count] of [[24,2],[13,5],[8,3],[6,5]]) {
    points[pip - 1] = count;
    points[24 - pip] = -count;
  }
  return {
    players: [host], showHints, phase: "lobby", turn: 0, turnNumber: 0, deadline: 0,
    board: { points, bar: [0,0], off: [0,0] }, dice: [], remaining: [],
    history: [], score: [0,0], win: 0, rematch: [],
  };
}

const other = (seat: Seat): Seat => seat === 0 ? 1 : 0;
const distance = (seat: Seat, i: number) => seat === 0 ? i + 1 : 24 - i;
const sign = (seat: Seat) => seat === 0 ? 1 : -1;

function candidates({board, remaining}: Position, seat: Seat) {
  const moves: Move[] = [];
  const pieces = board.points.flatMap((n,i) => n * sign(seat) > 0 ? [i] : []);
  const farthest = Math.max(...pieces.map(i => distance(seat, i)));
  const sources: Step["from"][] = board.bar[seat] ? ["bar"] : pieces;
  for (const die of new Set(remaining)) {
    for (const from of sources) {
      const pip = from === "bar" ? 25 : distance(seat, from);
      if (pip <= die) {
        if (farthest <= 6 && (pip === die || pip === farthest)) moves.push({ from, to: "off", die });
      } else {
        const to = seat === 0 ? pip - die - 1 : 24 - pip + die;
        if (board.points[to] * sign(seat) >= -1) moves.push({ from, to, die });
      }
    }
  }
  return moves;
}

function advance(position: Position, seat: Seat, {from,to,die}: Move): Position {
  const {points,bar,off} = position.board;
  const board: BoardState = { points: [...points], bar: [...bar], off: [...off] };
  const remaining = [...position.remaining];
  remaining.splice(remaining.indexOf(die), 1);
  if (from === "bar") board.bar[seat]--;
  else board.points[from] -= sign(seat);
  if (to === "off") board.off[seat]++;
  else {
    if (board.points[to] === -sign(seat)) {
      board.bar[other(seat)]++;
      board.points[to] = 0;
    }
    board.points[to] += sign(seat);
  }
  return { board, remaining };
}

// A locally open point may waste a playable die. Search at most four plies,
// stopping each branch as soon as all remaining dice can be used.
function playable(pos: Position, seat: Seat): number {
  if (!pos.remaining.length) return 0;
  let best = 0;
  for (const move of candidates(pos, seat)) {
    best = Math.max(best, 1 + playable(advance(pos,seat,move),seat));
    if (best === pos.remaining.length) break;
  }
  return best;
}

export function legalMoves(s: Match): Move[] {
  if (s.phase !== "playing" || !s.remaining.length) return [];
  const options = candidates(s, s.turn);
  const scores = options.map(m => 1 + playable(advance(s,s.turn,m),s.turn));
  const best = Math.max(...scores);
  const high = Math.max(...options.map(m => m.die));
  return options.filter((m,i) => scores[i] === best && (best !== 1 || m.die === high));
}

function start(s: Match, now: number, rng: () => number): Match {
  // Sample an opening pair conditional on a non-tie.
  const a = 1 + Math.floor(rng()*6), b = 1 + Math.floor(rng()*5);
  const dice = [a, b >= a ? b + 1 : b];
  return { ...newTable(s.players[0],s.showHints), players: s.players, score: s.score, phase: "playing",
    turn: dice[0] > dice[1] ? 0 : 1, turnNumber: 1, dice, remaining: dice, deadline: now + TURN_MS,
    botAt: dice[1] > dice[0] && s.players[1].isBot ? now + 1000 : undefined };
}

function roll(s: Match, rng: () => number): Match {
  const dice = [1 + Math.floor(rng()*6), 1 + Math.floor(rng()*6)];
  return { ...s, dice, remaining: dice[0] === dice[1] ? [...dice,...dice] : dice };
}

function play(s: Match, move: Move): Match {
  const step = advance(s, s.turn, move);
  if (step.board.off[s.turn] < 15) return { ...s, ...step,
    history: [...s.history, { board: s.board, remaining: s.remaining }] };
  const opponent = other(s.turn);
  const trapped = step.board.bar[opponent] || step.board.points.some((n,i) =>
    sign(opponent)*n > 0 && distance(s.turn, i) <= 6);
  const win = step.board.off[opponent] ? 1 : trapped ? 3 : 2;
  const score: [number,number] = [...s.score];
  score[s.turn] += win;
  return { ...s, ...step, phase: "finished", score, win, history: [], deadline: 0 };
}

// A drop may spend multiple dice on one checker. Every landing must be legal,
// including entry from the bar. Prefer a single die to reach the same point.
export function destinations(s: Match, from: Step["from"], moves = legalMoves(s)) {
  const routes = new Map<Step["to"], Move[]>();
  function visit(pos: Match, origin: Step["from"], options: Move[], path: Move[]) {
    for (const step of options) {
      if (step.from !== origin) continue;
      const route = [...path,step];
      const prior = routes.get(step.to);
      if (!prior || route.length < prior.length ||
          (step.to === "off" && route.length === prior.length && step.die < prior[prior.length-1].die)) {
        routes.set(step.to,route);
      }
      if (step.to !== "off" && pos.remaining.length > 1) {
        const next = { ...pos,...advance(pos,pos.turn,step) };
        visit(next,step.to,legalMoves(next),route);
      }
    }
  }
  visit(s,from,moves,[]);
  return routes;
}

function next(s: Match, now: number): Match {
  return { ...s, turn: other(s.turn), turnNumber: s.turnNumber + 1, dice: [], remaining: [],
    history: [], deadline: now + TURN_MS, botAt: s.players[other(s.turn)].isBot ? now + 600 : undefined };
}

// Evaluate the bot's side only from visible pieces. Reward contact, anchors
// and connected points while penalizing exposed single checkers.
function evaluate(board: BoardState, seat: Seat) {
  if (board.off[seat] === 15) return 10000;
  const opponent = other(seat);
  let score = board.off[seat] * 15 + board.bar[opponent] * 15 - board.bar[seat] * 25;
  let made = false;
  for (let i=0; i<24; i++) {
    const count = board.points[i] * sign(seat);
    const pip = distance(seat,i);
    if (count > 0) score -= count * pip;
    if (count >= 2) score += (pip <= 6 ? 4 : 2) + (made ? 3 : 0) - Math.max(0,count-4);
    if (count === 1) {
      const exposed = (board.bar[opponent] && pip<=6) || board.points.some((n,j) =>
        n*sign(seat)<0 && pip>distance(seat,j) && pip-distance(seat,j)<=6);
      if (exposed) score -= 5;
    }
    made = count >= 2;
  }
  return score;
}

// Keep the best distinct positions at each depth. Doubles cannot produce
// unbounded work, and intermediate steps still obey the maximum-dice rule.
function botMove(s: Match): Move | undefined {
  type Line = { state: Match; first?: Move; value: number };
  let lines: Line[] = [{ state:s, value:0 }];
  for (let depth=0; depth<s.remaining.length; depth++) {
    const unique = new Map<string,Line>();
    for (const line of lines) {
      for (const move of legalMoves(line.state)) {
        const state = play(line.state,move);
        const key = JSON.stringify([state.board,state.remaining]);
        if (!unique.has(key)) unique.set(key,{ state,first:line.first ?? move,value:evaluate(state.board,s.turn) });
      }
    }
    if (!unique.size) break;
    lines = [...unique.values()].sort((a,b)=>b.value-a.value).slice(0,12);
  }
  return lines[0].first;
}

export function tick(s: Match, now: number, rng = Math.random): Match {
  if (s.phase !== "playing") return s;
  if (now < s.deadline) {
    if (!s.players[s.turn].isBot || !s.players.some(p => !p.isBot) || now < (s.botAt ?? 0)) return s;
    if (!s.dice.length) return { ...roll(s,rng),botAt:now+800 };
    const move = botMove(s);
    if (!move) return next(s,now);
    return { ...play(s,move),botAt:now+600 };
  }
  let turn = s.dice.length ? s : roll(s,rng);
  while (turn.phase === "playing") {
    const move = legalMoves(turn)[0];
    if (!move) return next(turn,now);
    turn = play(turn,move);
  }
  return turn;
}

export function apply(s: Match, cmd: Command, actor: Player, now = Date.now(), rng = Math.random): Match {
  const seat = s.players.findIndex(p => p.id === actor.id);
  if (cmd.action === "join") {
    if (seat !== -1) return s;
    if (s.phase !== "lobby" || s.players.length >= 2) throw new TableError("Table full");
    return { ...s, players: [...s.players, actor], departed: undefined };
  }
  if (seat < 0 || s.players[seat].isBot) throw new TableError("No seat");
  if (cmd.action === "leave") {
    const remaining = s.players.filter(p => p.id !== actor.id && !p.isBot);
    return { ...newTable(remaining[0] ?? actor,s.showHints), players: remaining, departed: actor.name };
  }
  if (s.phase === "lobby" && seat === 0) {
    if (cmd.action === "add_bot" && s.players.length === 1) {
      return { ...s,players:[actor,{id:"bot-siqammon",name:"Arash",isBot:true}],departed:undefined };
    }
    if (cmd.action === "remove_bot" && s.players[1]?.isBot) return newTable(actor,s.showHints);
  }
  if (cmd.action === "start" && seat === 0 && s.phase === "lobby" && s.players.length === 2) return start(s,now,rng);
  if (cmd.action === "rematch" && s.phase === "finished") {
    const rematch = [...new Set([...s.rematch,actor.id])];
    return rematch.length === 2 || s.players[1].isBot ? start(s,now,rng) : { ...s, rematch };
  }
  if (s.phase !== "playing" || seat !== s.turn || now >= s.deadline) throw new TableError("Not your turn");
  if (cmd.action === "roll" && !s.dice.length) return roll(s,rng);
  if (cmd.action === "undo" && s.history.length) return { ...s, ...s.history[s.history.length-1], history: s.history.slice(0,-1) };
  const moves = legalMoves(s);
  if (cmd.action === "end_turn" && s.dice.length && !moves.length) return next(s,now);
  if (cmd.action === "move") {
    // Previously loaded frames can still send their explicit single-die moves.
    if (cmd.die !== undefined) {
      const move = moves.find(m => m.from === cmd.from && m.to === cmd.to && m.die === cmd.die);
      if (move) return play(s,move);
    } else {
      const route = destinations(s,cmd.from,moves).get(cmd.to);
      if (route) {
        const result = route.reduce(play,s);
        // Undo restores the whole gesture, including hits on intermediate points.
        if (result.phase === "playing") result.history = result.history.slice(0,s.history.length+1);
        return result;
      }
    }
  }
  throw new TableError("Invalid move");
}
