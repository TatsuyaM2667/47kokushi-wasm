import { setQuiet, command, endMonth, snapshot, estimate, game, adjacent, reach, historyEvent, newGame } from "./game";

export function boot(seed: i32, pref: i32, difficulty: i32, length: i32): string {
  newGame(seed, pref, difficulty, length);
  return snapshot();
}

export function cmd(kind: i32, a: i32, b: i32, c: i32): string {
  return command(kind, a, b, c);
}

export function nextMonth(): string {
  return endMonth();
}

export function state(): string {
  return snapshot();
}

export function odds(from: i32, to: i32, troops: i32): string {
  return estimate(from, to, troops);
}

export function adj(from: i32, to: i32): i32 {
  return adjacent(from, to);
}


export function reachable(from: i32, to: i32): i32 {
  return reach(from, to);
}

export function event(kind: i32, actor: i32, target: i32, value: i32): string {
  return historyEvent(kind, actor, target, value);
}

export function quiet(on: i32): void {
  setQuiet(on != 0);
}
