function countBaghChalTigerMoves(board: any[]): number {
  let count = 0;
  for (let i = 0; i < 25; i++) {
    if (board[i] !== "T") continue;
    const r = Math.floor(i / 5);
    const c = i % 5;
    const allowDiag = (r + c) % 2 === 0;
    const dirs: [number, number][] = [
      [-1, 0], [1, 0], [0, -1], [0, 1],
      ...(allowDiag ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] as [number, number][] : []),
    ];
    for (const [dr, dc] of dirs) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= 5 || nc < 0 || nc >= 5) continue;
      const mid = nr * 5 + nc;
      if (board[mid] === null) {
        count++;
      } else if (board[mid] === "G") {
        const jr = r + dr * 2, jc = c + dc * 2;
        if (jr >= 0 && jr < 5 && jc >= 0 && jc < 5 && board[jr * 5 + jc] === null) {
          count++;
        }
      }
    }
  }
  return count;
}

function countBaghChalGoatMoves(board: any[]): number {
  let count = 0;
  for (let i = 0; i < 25; i++) {
    if (board[i] !== "G") continue;
    const r = Math.floor(i / 5);
    const c = i % 5;
    const allowDiag = (r + c) % 2 === 0;
    const dirs: [number, number][] = [
      [-1, 0], [1, 0], [0, -1], [0, 1],
      ...(allowDiag ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] as [number, number][] : []),
    ];
    for (const [dr, dc] of dirs) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= 5 || nc < 0 || nc >= 5) continue;
      if (board[nr * 5 + nc] === null) count++;
    }
  }
  return count;
}

function validateGameStateTransition(
  gameType: string,
  playerCount: number,
  activeSeat: number,
  oldBoard: any,
  newBoard: any,
  nextRoom: any
): string | null {
  if (gameType === "bagh_chal") {
    const board = newBoard?.board;
    if (!Array.isArray(board) || board.length !== 25) return "Invalid Bagh-Chal board";
    if (!["G", "T"].includes(newBoard.turn)) return "Invalid Bagh-Chal turn";
    let tigers = 0, goats = 0;
    for (const cell of board) {
      if (cell === "T") tigers++;
      else if (cell === "G") goats++;
      else if (cell !== null) return "Invalid Bagh-Chal piece";
    }
    const goatsToPlace = Number(newBoard.goatsToPlace);
    const goatsCaptured = Number(newBoard.goatsCaptured);
    if (!Number.isInteger(goatsToPlace) || goatsToPlace < 0 || goatsToPlace > 20) return "Invalid goatsToPlace";
    if (!Number.isInteger(goatsCaptured) || goatsCaptured < 0 || goatsCaptured > 5) return "Invalid goatsCaptured";
    if (tigers !== 4 || goats + goatsToPlace + goatsCaptured !== 20) return "Bagh-Chal piece conservation violated";
    if (Array.isArray(oldBoard?.board) && oldBoard.board.length === 25) {
      const oldToPlace = Number(oldBoard.goatsToPlace);
      const oldCaptured = Number(oldBoard.goatsCaptured);
      if (goatsToPlace > oldToPlace || oldToPlace - goatsToPlace > 1) return "Invalid goat placement step";
      if (goatsCaptured < oldCaptured || goatsCaptured - oldCaptured > 1) return "Invalid goat capture step";
      if (oldBoard.turn === "G") {
        for (let i = 0; i < 25; i++) {
          if ((oldBoard.board[i] === "T") !== (board[i] === "T")) return "Goat turn cannot move tigers";
        }
      }
    }
    if (nextRoom.status === "finished" || newBoard.winner !== null) {
      if (newBoard.winner === "T" && goatsCaptured < 5 && !(goatsToPlace === 0 && countBaghChalGoatMoves(board) === 0)) {
        return "Tiger win requires 5 captured goats or no legal goat moves";
      }
      if (newBoard.winner === "G" && countBaghChalTigerMoves(board) > 0) return "Goat win requires trapping all tigers";
      if (newBoard.winner !== "T" && newBoard.winner !== "G") return "Invalid Bagh-Chal winner";
    }
    return null;
  }

  if (gameType === "pasa_ludo") {
    const tokens = newBoard?.tokens;
    if (!Array.isArray(tokens) || tokens.length !== playerCount) return "Invalid Pasa Ludo tokens";
    if (!["roll", "move", "finished"].includes(newBoard.phase)) return "Invalid Pasa Ludo phase";
    if (newBoard.dice !== null && (!Number.isInteger(newBoard.dice) || newBoard.dice < 1 || newBoard.dice > 6)) return "Invalid dice value";
    for (let s = 0; s < playerCount; s++) {
      if (!Array.isArray(tokens[s]) || tokens[s].length !== 4) return "Invalid player tokens";
      for (const pos of tokens[s]) {
        if (!Number.isInteger(pos) || pos < -1 || pos > 56) return "Token out of range";
      }
    }
    if (Array.isArray(oldBoard?.tokens) && oldBoard.tokens.length === playerCount) {
      const oldDice = Number.isInteger(oldBoard?.dice) && oldBoard.dice >= 1 && oldBoard.dice <= 6 ? Number(oldBoard.dice) : null;
      let activeMoved = 0;
      for (let s = 0; s < playerCount; s++) {
        for (let t = 0; t < 4; t++) {
          const prev = Number(oldBoard.tokens[s][t]);
          const next = Number(tokens[s][t]);
          if (s === activeSeat) {
            if (next !== prev) {
              activeMoved++;
              const validStep = oldDice !== null
                ? (prev === -1 ? next === 0 && oldDice === 6 : prev >= 0 && next - prev === oldDice)
                : ((prev === -1 && next === 0) || (prev >= 0 && next > prev && next - prev <= 6));
              if (!validStep) return "Invalid token move distance";
            }
          } else if (next !== prev && next !== -1) {
            return "Cannot move another player's token";
          }
        }
      }
      if (activeMoved > 1) return "Only one token may move per action";
    }
    if (nextRoom.status === "finished" || newBoard.phase === "finished") {
      const ws = Number(newBoard.winnerSeat);
      if (!Number.isInteger(ws) || ws < 0 || ws >= playerCount || !tokens[ws].every((p: number) => p === 56)) {
        return "Ludo win requires all 4 tokens home";
      }
    }
    return null;
  }

  if (gameType === "carrom") {
    const coins = newBoard?.coins;
    if (!Array.isArray(coins) || coins.length !== 19) return "Invalid Carrom coins";
    let wCount = 0, bCount = 0, qCount = 0, wPocketed = 0, bPocketed = 0;
    for (const c of coins) {
      if (!c || !["W", "B", "Q"].includes(c.type) || typeof c.pocketed !== "boolean") return "Invalid Carrom coin entry";
      if (!c.pocketed) {
        if (!Number.isFinite(Number(c.x)) || !Number.isFinite(Number(c.y)) || Number(c.x) < 30 || Number(c.x) > 610 || Number(c.y) < 30 || Number(c.y) > 610) {
          return "Carrom coin outside board bounds";
        }
      }
      if (c.type === "W") { wCount++; if (c.pocketed) wPocketed++; }
      else if (c.type === "B") { bCount++; if (c.pocketed) bPocketed++; }
      else { qCount++; }
    }
    if (wCount !== 9 || bCount !== 9 || qCount !== 1) return "Invalid Carrom coin composition";
    if (!Array.isArray(newBoard.scores) || newBoard.scores.length !== 2 || newBoard.scores.some((v: any) => !Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 25)) {
      return "Invalid Carrom scores";
    }
    if (nextRoom.status === "finished" || (newBoard.winnerSeat !== null && newBoard.winnerSeat !== undefined)) {
      const ws = Number(newBoard.winnerSeat);
      if (!Number.isInteger(ws) || ws < 0 || ws >= playerCount) return "Invalid Carrom winner seat";
      if (newBoard.queenPendingSeat !== null) return "Carrom queen must be covered or returned before win";
      if (ws % 2 === 0 && wPocketed !== 9) return "White win requires all 9 white coins pocketed";
      if (ws % 2 === 1 && bPocketed !== 9) return "Black win requires all 9 black coins pocketed";
    }
    return null;
  }

  if (gameType === "tayal_chal") {
    const tiles = newBoard?.tiles;
    if (!Array.isArray(tiles) || !tiles.length) return "Invalid Tayal Chal tiles";
    if (!Array.isArray(newBoard.scores) || newBoard.scores.length !== 2 || newBoard.scores.some((v: any) => !Number.isFinite(Number(v)) || Number(v) < -1000 || Number(v) > 5000)) {
      return "Invalid Tayal Chal scores";
    }
    if (Array.isArray(oldBoard?.tiles) && oldBoard.tiles.length === tiles.length && Array.isArray(oldBoard?.scores)) {
      const prevRemoved = oldBoard.tiles.filter((t: any) => Boolean(t?.removed)).length;
      const nextRemoved = tiles.filter((t: any) => Boolean(t?.removed)).length;
      const diffRemoved = nextRemoved - prevRemoved;
      if (diffRemoved !== 0 && diffRemoved !== 2 && diffRemoved !== -2) return "Invalid tile removal count";
      const s0Delta = Number(newBoard.scores[0]) - Number(oldBoard.scores[0]);
      const s1Delta = Number(newBoard.scores[1]) - Number(oldBoard.scores[1]);
      if (Math.abs(s0Delta) > 15 || Math.abs(s1Delta) > 15) return "Invalid score delta";
      if (s0Delta !== 0 && s1Delta !== 0) return "Only one player's score may change per move";
    }
    if (nextRoom.status === "finished" || newBoard.finished) {
      if (!tiles.every((t: any) => Boolean(t?.removed))) return "Tayal Chal finishes only when all tiles are matched";
      const s0 = Number(newBoard.scores[0]), s1 = Number(newBoard.scores[1]);
      const expectedWinner = s0 === s1 ? Number(newBoard.lastScoringSeat ?? 0) : (s0 > s1 ? 0 : 1);
      if (Number(newBoard.winnerSeat) !== expectedWinner) return "Tayal Chal winner does not match scores";
    }
    return null;
  }

  if (gameType === "call_break") {
    const hands = newBoard?.hands;
    const bids = newBoard?.bids;
    const tricksWon = newBoard?.tricksWon;
    const scores = newBoard?.scores;
    const trick = newBoard?.trick;
    if (!Array.isArray(hands) || hands.length !== 4) return "Invalid Call Break hands";
    if (!Array.isArray(bids) || bids.length !== 4) return "Invalid Call Break bids";
    if (!Array.isArray(tricksWon) || tricksWon.length !== 4) return "Invalid Call Break tricksWon";
    if (!Array.isArray(scores) || scores.length !== 4 || scores.some((v: any) => !Number.isFinite(Number(v)))) {
      return "Invalid Call Break scores";
    }
    if (!Array.isArray(trick) || trick.length > 4) return "Invalid Call Break trick";
    if (!["bid", "play", "round_summary", "finished"].includes(String(newBoard?.phase || ""))) {
      return "Invalid Call Break phase";
    }
    const seen = new Set<string>();
    let totalCards = 0;
    for (let s = 0; s < 4; s++) {
      if (!Array.isArray(hands[s]) || hands[s].length > 13) return "Invalid Call Break seat hand";
      for (const c of hands[s]) {
        if (!c || !["S", "H", "D", "C"].includes(c.suit) || !Number.isInteger(Number(c.rank)) || Number(c.rank) < 2 || Number(c.rank) > 14) {
          return "Invalid Call Break card";
        }
        const key = `${c.suit}-${c.rank}`;
        if (seen.has(key)) return "Duplicate Call Break card";
        seen.add(key);
        totalCards++;
      }
      const bVal = bids[s];
      if (bVal !== null && (!Number.isInteger(Number(bVal)) || Number(bVal) < 1 || Number(bVal) > 13)) {
        return "Invalid Call Break bid";
      }
    }
    if (totalCards + trick.length > 52) return "Too many cards in Call Break";
    if (nextRoom.status === "finished" || newBoard.phase === "finished") {
      const ws = Number(newBoard.winnerSeat);
      if (!Number.isInteger(ws) || ws < 0 || ws >= 4) return "Invalid Call Break winner seat";
    }
    return null;
  }

  if (gameType === "quiz") {
    const qIds = newBoard?.questionIds;
    const answers = newBoard?.answers;
    const scores = newBoard?.scores;
    if (!Array.isArray(qIds) || qIds.length === 0 || qIds.length > 20) return "Invalid Quiz questions";
    if (!["question", "reveal", "finished"].includes(String(newBoard?.phase || ""))) return "Invalid Quiz phase";
    if (!Array.isArray(scores) || scores.length !== playerCount || scores.some((v: any) => !Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 1000)) {
      return "Invalid Quiz scores";
    }
    if (!Array.isArray(answers) || answers.length !== qIds.length) return "Invalid Quiz answers";
    const curQ = Number(newBoard?.currentQ);
    if (!Number.isInteger(curQ) || curQ < 0 || curQ >= qIds.length) return "Invalid Quiz question index";
    if (nextRoom.status === "finished" || newBoard.phase === "finished") {
      const ws = Number(newBoard.winnerSeat);
      if (!Number.isInteger(ws) || ws < 0 || ws >= playerCount) return "Invalid Quiz winner seat";
    }
    return null;
  }

  if (gameType === "snake_ladder") {
    const positions = newBoard?.positions;
    if (!Array.isArray(positions) || positions.length !== playerCount) return "Invalid Snake Ladder positions";
    for (const pos of positions) {
      if (!Number.isInteger(pos) || pos < 0 || pos > 100) return "Snake Ladder position out of range";
    }
    const turn = Number(newBoard?.turn);
    if (!Number.isInteger(turn) || turn < 0 || turn >= playerCount) return "Invalid Snake Ladder turn";
    if (newBoard.dice !== null && newBoard.dice !== undefined && (!Number.isInteger(Number(newBoard.dice)) || Number(newBoard.dice) < 1 || Number(newBoard.dice) > 6)) {
      return "Invalid Snake Ladder dice";
    }
    if (Array.isArray(oldBoard?.positions) && oldBoard.positions.length === playerCount) {
      let moved = 0;
      for (let s = 0; s < playerCount; s++) {
        if (Number(positions[s]) !== Number(oldBoard.positions[s])) {
          if (s !== activeSeat) return "Cannot move another player's pawn";
          moved++;
        }
      }
      if (moved > 1) return "Only active player pawn may move";
    }
    if (nextRoom.status === "finished" || (newBoard.winnerSeat !== null && newBoard.winnerSeat !== undefined)) {
      const ws = Number(newBoard.winnerSeat);
      if (!Number.isInteger(ws) || ws < 0 || ws >= playerCount || positions[ws] !== 100) {
        return "Snake Ladder win requires reaching 100";
      }
    }
    return null;
  }

  if (gameType === "checkers") {
    const board = newBoard?.board;
    if (!Array.isArray(board) || board.length !== 64) return "Invalid Checkers board";
    let nextP0 = 0, nextP1 = 0;
    for (const c of board) {
      const v = Number(c);
      if (![-2, -1, 0, 1, 2].includes(v)) return "Invalid Checkers piece";
      if (v > 0) nextP0++;
      else if (v < 0) nextP1++;
    }
    if (newBoard?.turn !== undefined) {
      const turn = Number(newBoard.turn);
      if (!Number.isInteger(turn) || turn < 0 || turn >= playerCount) return "Invalid Checkers turn";
    }
    if (Array.isArray(oldBoard?.board) && oldBoard.board.length === 64) {
      let oldP0 = 0, oldP1 = 0;
      for (const c of oldBoard.board) {
        const v = Number(c);
        if (v > 0) oldP0++;
        else if (v < 0) oldP1++;
      }
      if (nextP0 > oldP0 || nextP1 > oldP1) return "Checkers piece count cannot increase";
    }
    if (nextRoom.status === "finished" || (newBoard.winnerSeat !== null && newBoard.winnerSeat !== undefined)) {
      const ws = Number(newBoard.winnerSeat);
      if (!Number.isInteger(ws) || ws < 0 || ws >= playerCount) return "Invalid Checkers winner seat";
    }
    return null;
  }

  if (gameType === "twenty_nine") {
    const hands = newBoard?.hands;
    const teamScores = newBoard?.teamScores;
    if (!Array.isArray(hands) || hands.length !== 4) return "Invalid 29 hands";
    if (!Array.isArray(teamScores) || teamScores.length !== 2 || teamScores.some((v: any) => !Number.isFinite(Number(v)) || Number(v) < -50 || Number(v) > 50)) {
      return "Invalid 29 team scores";
    }
    if (!["bid", "trump_pick", "play", "round_summary", "finished"].includes(String(newBoard?.phase || ""))) {
      return "Invalid 29 phase";
    }
    const trick = Array.isArray(newBoard?.trick) ? newBoard.trick : [];
    if (trick.length > 4) return "Invalid 29 trick";
    const seen = new Set<string>();
    let totalCards = 0;
    for (let s = 0; s < 4; s++) {
      if (!Array.isArray(hands[s]) || hands[s].length > 8) return "Invalid 29 seat hand";
      for (const c of hands[s]) {
        const rank = Number(c?.rank);
        if (!c || !["S", "H", "D", "C"].includes(c.suit) || !Number.isInteger(rank) || rank < 7 || rank > 14) {
          return "Invalid 29 card";
        }
        const key = `${c.suit}-${rank}`;
        if (seen.has(key)) return "Duplicate 29 card";
        seen.add(key);
        totalCards++;
      }
    }
    for (const play of trick) {
      const c = play?.card;
      const rank = Number(c?.rank);
      if (!c || !["S", "H", "D", "C"].includes(c.suit) || !Number.isInteger(rank) || rank < 7 || rank > 14) {
        return "Invalid 29 trick card";
      }
      const key = `${c.suit}-${rank}`;
      if (seen.has(key)) return "Duplicate 29 trick card";
      seen.add(key);
      totalCards++;
    }
    if (totalCards > 32) return "Too many cards in 29";
    if (nextRoom.status === "finished" || newBoard.phase === "finished") {
      const ws = Number(newBoard.winnerSeat);
      if (!Number.isInteger(ws) || ws < 0 || ws >= 4) return "Invalid 29 winner seat";
    }
    return null;
  }

  if (gameType === "akshar_khel" || gameType === "hisab_daud") {
    const scores = newBoard?.scores;
    if (!Array.isArray(scores) || scores.length < 1 || scores.length > playerCount) {
      return `Invalid ${gameType} scores`;
    }
    if (scores.some((s: any) => !Number.isFinite(Number(s)) || Number(s) < 0 || Number(s) > 10000)) {
      return `Out-of-range ${gameType} score`;
    }
    if (oldBoard && Array.isArray(oldBoard.scores)) {
      for (let i = 0; i < Math.min(scores.length, oldBoard.scores.length); i++) {
        if (Number(scores[i]) < Number(oldBoard.scores[i] || 0) || Number(scores[i]) - Number(oldBoard.scores[i] || 0) > 250) {
          return `Invalid ${gameType} score step`;
        }
      }
    }
    if (newBoard?.winnerSeat !== null && newBoard?.winnerSeat !== undefined) {
      const ws = Number(newBoard.winnerSeat);
      if (!Number.isInteger(ws) || ws < 0 || ws >= playerCount) return `Invalid ${gameType} winner seat`;
    }
    return null;
  }

  if (gameType === "nepal_khoj") {
    const scores = newBoard?.scores;
    const matched = newBoard?.matched;
    if (!Array.isArray(scores) || scores.length < 1 || scores.length > playerCount) {
      return "Invalid nepal_khoj scores";
    }
    if (scores.some((s: any) => !Number.isFinite(Number(s)) || Number(s) < 0 || Number(s) > 20)) {
      return "Out-of-range nepal_khoj score";
    }
    if (oldBoard && Array.isArray(oldBoard.scores)) {
      for (let i = 0; i < Math.min(scores.length, oldBoard.scores.length); i++) {
        const diff = Number(scores[i]) - Number(oldBoard.scores[i] || 0);
        if (diff < 0 || diff > 2) return "Invalid nepal_khoj score step";
      }
    }
    if (matched !== undefined && (!Array.isArray(matched) || matched.length > 32)) {
      return "Invalid nepal_khoj matched list";
    }
    if (newBoard?.winnerSeat !== null && newBoard?.winnerSeat !== undefined) {
      const ws = Number(newBoard.winnerSeat);
      if (!Number.isInteger(ws) || ws < 0 || ws >= playerCount) return "Invalid nepal_khoj winner seat";
    }
    return null;
  }

  return null;
}

function normalizeAiPlayerName(room: any) {
  if (!room || !Array.isArray(room.players)) return room;
  return {
    ...room,
    players: room.players.map((player: any) =>
      String(player?.uid || "").startsWith("khelghar-ai")
        ? { ...player, username: "g", displayName: "G" }
        : player
    ),
  };
}

export class GameRoomHub {
  state: DurableObjectState;
  constructor(state: DurableObjectState) { this.state = state; }
  private getGroupOnlineUids(excludeSocket?: WebSocket): string[] {
    const uids = new Set<string>();
    for (const sock of this.state.getWebSockets()) {
      if (excludeSocket && sock === excludeSocket) continue;
      try {
        const att = (sock as any).deserializeAttachment() as { uid?: string; kind?: string } | null;
        if (att?.kind === "group" && att.uid) uids.add(String(att.uid));
      } catch {}
    }
    return Array.from(uids);
  }
  private getPresenceSummary(excludeSocket?: WebSocket) {
    const activeTabs: Array<{
      uid: string;
      view: string;
      targetId: string;
      visible: boolean;
      inCall: boolean;
      callPeerUid: string;
      inGame: boolean;
      lastSeenAt: number;
    }> = [];
    for (const sock of this.state.getWebSockets()) {
      if (excludeSocket && sock === excludeSocket) continue;
      try {
        const att = (sock as any).deserializeAttachment() as any;
        if (att?.kind !== "presence" || !att.uid) continue;
        activeTabs.push({
          uid: String(att.uid),
          view: typeof att.view === "string" ? att.view : "none",
          targetId: typeof att.targetId === "string" ? att.targetId : "",
          visible: att.visible !== false,
          inCall: Boolean(att.inCall),
          callPeerUid: typeof att.callPeerUid === "string" ? att.callPeerUid : "",
          inGame: Boolean(att.inGame),
          lastSeenAt: Number(att.lastSeenAt || 0),
        });
      } catch {}
    }
    const visibleTabs = activeTabs.filter((t) => t.visible);
    const ranked = (visibleTabs.length ? visibleTabs : activeTabs).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
    const primary = ranked[0] || null;
    const callTab = activeTabs.find((t) => t.inCall && t.callPeerUid) || null;
    return {
      online: activeTabs.length > 0,
      tabCount: activeTabs.length,
      visible: visibleTabs.length > 0,
      inCall: activeTabs.some((t) => t.inCall),
      callPeerUid: callTab ? callTab.callPeerUid : "",
      inGame: activeTabs.some((t) => t.inGame),
      activeView: primary ? primary.view : "none",
      activeTargetId: primary ? primary.targetId : "",
      visibleChats: Array.from(new Set(visibleTabs.filter((t) => t.view === "chat" && t.targetId).map((t) => t.targetId))),
      visibleGroups: Array.from(new Set(visibleTabs.filter((t) => t.view === "group" && t.targetId).map((t) => t.targetId))),
      lastSeenAt: primary ? primary.lastSeenAt : 0,
    };
  }
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/scheduler/arm" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as any;
      const runAtMs = Number(body.runAtMs || 0);
      const dispatchUrl = typeof body.dispatchUrl === "string" ? body.dispatchUrl : "";
      const token = typeof body.token === "string" ? body.token : "";
      if (dispatchUrl && token) {
        await this.state.storage.put("schedulerConfig", { dispatchUrl, token });
      }
      if (Number.isFinite(runAtMs) && runAtMs > 0) {
        const currentAlarm = await this.state.storage.getAlarm();
        const targetAlarm = Math.max(Date.now() + 1000, runAtMs);
        if (!currentAlarm || targetAlarm < currentAlarm) {
          await this.state.storage.setAlarm(targetAlarm);
        }
      }
      return Response.json({ ok: true });
    }
    if (url.pathname === "/call/enqueue" && request.method === "POST") {
      const event=await request.json() as any;
      const allowedSignals=["offer","ringing","answer","ice","ice_batch","restart","end","reject","screen_state","cam_state","call_hold","sfu_tracks","music_sync"];
      if(!event||event.type!=="call:signal"||!event.toUid||!event.fromUid||!event.callId||!allowedSignals.includes(event.signalType))return Response.json({error:"Invalid call signal"},{status:400});
      const now=Date.now();
      let liveWsOnline=false;
      const peers=this.state.getWebSockets().filter((peer)=>{
        try{
          const att=(peer as any).deserializeAttachment() as {kind?:string}|null;
          return !att?.kind||att.kind==="call";
        }catch{return true;}
      });
      let recipientOnline=true;
      if(event.signalType==="offer"){
        if(typeof event.recipientOnline==="boolean"){
          recipientOnline=event.recipientOnline;
        }else{
          // Tighter 90s presence window (heartbeat is every 25s) prevents ringing dead sessions for 5 minutes.
          const lastSeen=Number(await this.state.storage.get("callPresence:"+event.toUid)||0);
          recipientOnline=now-lastSeen<=90000;
        }
      }
      const key="callInbox:"+event.toUid;
      let queue=await this.state.storage.get<any[]>(key)||[];
      queue=queue.filter(item=>{const age=now-Number(item.createdAt||0);return item.signalType==="offer"?age<45000:age<60000;});
      if(["answer","end","reject"].includes(event.signalType)){
        if(event.signalType==="answer"){
          queue=queue.filter(item=>!(item.callId===event.callId&&item.signalType==="offer"));
        }else{
          queue=queue.filter(item=>item.callId!==event.callId);
        }
      }
      let deliveredCount=0;
      if(peers.length){
        const packet=JSON.stringify(event);
        for(const peer of peers){
          try{
            peer.send(packet);
            deliveredCount+=1;
          }catch{
            try{peer.close(1011,"stale");}catch{}
          }
        }
      }
      if(deliveredCount>0){
        liveWsOnline=true;
        recipientOnline=true;
      }
      // Persist critical WebRTC signaling until ACKed or expired so transient mobile drops never lose signals.
      const persistCritical=["offer","ringing","answer","ice","ice_batch","restart","end","reject","screen_state","cam_state","call_hold","sfu_tracks"].includes(event.signalType);
      if(deliveredCount===0||persistCritical){
        queue.push(event);
        await this.state.storage.put(key,queue.slice(-100));
      }else if(queue.length){
        await this.state.storage.put(key,queue.slice(-100));
      }else{
        await this.state.storage.delete(key);
      }
      return Response.json({ok:true,recipientOnline,liveWsOnline});
    }
    if (url.pathname === "/call/ack" && request.method === "POST") {
      const body=await request.json().catch(()=>({})) as any;
      const uid=String(body.uid||"");
      const signalIds=Array.isArray(body.signalIds)?new Set(body.signalIds.slice(0,120).map(String)):null;
      if(uid&&signalIds&&signalIds.size>0){
        const key="callInbox:"+uid;
        const queue=await this.state.storage.get<any[]>(key)||[];
        const next=queue.filter(item=>!item?.signalId||!signalIds.has(String(item.signalId)));
        if(next.length) await this.state.storage.put(key,next);
        else await this.state.storage.delete(key);
      }
      return Response.json({ok:true});
    }
    if (url.pathname === "/call/clear-call" && request.method === "POST") {
      const body=await request.json().catch(()=>({})) as any;
      const uid=String(body.uid||"");
      const callId=String(body.callId||"");
      if(uid&&callId){
        const key="callInbox:"+uid;
        const queue=await this.state.storage.get<any[]>(key)||[];
        const next=queue.filter(item=>item.callId!==callId);
        if(next.length) await this.state.storage.put(key,next);
        else await this.state.storage.delete(key);
      }
      return Response.json({ok:true});
    }
    if (url.pathname === "/call/check-reverse-offer" && request.method === "POST") {
      const body=await request.json().catch(()=>({})) as any;
      const uid=String(body.uid||"");
      const fromUid=String(body.fromUid||"");
      const now=Date.now();
      if(!uid||!fromUid) return Response.json({found:false,offerEvent:null});
      const key="callInbox:"+uid;
      const queue=await this.state.storage.get<any[]>(key)||[];
      let found:any=null;
      for(let i=queue.length-1;i>=0;i--){
        const item=queue[i];
        if(item&&item.signalType==="offer"&&String(item.fromUid||"")===fromUid&&(now-Number(item.createdAt||0))<25000){
          found=item;
          break;
        }
      }
      return Response.json({found:Boolean(found),offerEvent:found});
    }
    if (url.pathname === "/call/poll" && request.method === "GET") {
      const reqUrl=new URL(request.url);
      const uid=reqUrl.searchParams.get("uid")||"";
      if(!uid)return Response.json({error:"Missing uid"},{status:400});
      const ackParam=reqUrl.searchParams.get("ack")||"";
      const ackSet=ackParam?new Set(ackParam.split(",").filter(Boolean).slice(0,120)):null;
      const now=Date.now();
      await this.state.storage.put("callPresence:"+uid,now);
      const key="callInbox:"+uid;
      let queue=await this.state.storage.get<any[]>(key)||[];
      if(ackSet&&ackSet.size>0){
        queue=queue.filter(item=>!item?.signalId||!ackSet.has(String(item.signalId)));
      }
      const events=queue.filter(item=>{const age=now-Number(item.createdAt||0);return item.signalType==="offer"?age<45000:age<60000;});
      // Keep events in storage until client sends call:ack (or TTL expires) so mid-flight drops recover cleanly.
      if(events.length) await this.state.storage.put(key,events.slice(-100));
      else await this.state.storage.delete(key);
      return Response.json({events});
    }
    if (url.pathname === "/broadcast" && request.method === "POST") {
      const event = await request.json() as any;
      if (!event || !["chat:message","chat:delivery","chat:read","chat:typing","chat:delete","chat:location","room:chat","music:control","call:signal"].includes(event.type)) return new Response("Invalid event",{status:400});
      const isTableScoped = event.type === "room:chat";
      const liveRoom = isTableScoped ? await this.state.storage.get<any>("room") : null;
      const forfeitedSet = new Set<string>(Array.isArray(liveRoom?.gameState?._forfeitedUids) ? liveRoom.gameState._forfeitedUids : []);
      const playerSet = new Set<string>(Array.isArray(liveRoom?.playerUids) ? liveRoom.playerUids : []);
      const packet=JSON.stringify({...event,serverAt:Date.now()});
      for (const peer of this.state.getWebSockets()) {
        if (isTableScoped) {
          const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string; spectator?: boolean } | null;
          if (peerAtt?.kind !== "room" || peerAtt.spectator || !peerAtt.uid || !playerSet.has(peerAtt.uid) || forfeitedSet.has(peerAtt.uid)) continue;
        }
        try { peer.send(packet); } catch {}
      }
      return Response.json({ok:true});
    }
    if (url.pathname === "/add-khelghar" && request.method === "POST") {
      const room = await this.state.storage.get<any>("room");
      if (!room) return Response.json({error:"Room not found"},{status:404});
      const actor = request.headers.get("x-user-id") || "";
      if (!actor || !room.playerUids?.includes(actor)) return Response.json({error:"Only room members can add G."},{status:403});
      if (room.status !== "waiting" || room.maxPlayers <= 2) return Response.json({error:"G लाई Group Room को Waiting अवस्थामा मात्र बोलाउन सकिन्छ।"},{status:409});
      if (room.playerUids.includes("khelghar-ai")) return Response.json({room});
      if (room.players.length >= room.maxPlayers) return Response.json({error:"यो रुम भरिइसकेको छ।"},{status:409});
      const players=[...room.players];
      while(players.length<room.maxPlayers){
        const index=players.length;
        const player={uid:index===room.players.length?"khelghar-ai":`khelghar-ai-${index}`,username:"g",displayName:index===room.players.length?"G":`G ${index+1}`,avatarColor:"#8B5CF6",seatIndex:index};
        players.push(player);
      }
      const next = {...room,playerUids:players.map((p:any)=>p.uid),players,updatedAt:Date.now()};
      await this.state.storage.put("room",next);
      const packet=JSON.stringify({type:"room:state",room:next,serverAt:Date.now()});
      for (const peer of this.state.getWebSockets()) { try { peer.send(packet); } catch {} }
      return Response.json({room:next});
    }
    if (url.pathname === "/join" && request.method === "POST") {
      const room = await this.state.storage.get<any>("room");
      if (!room) return Response.json({error:"Room not found"},{status:404});
      const player = await request.json() as any;
      if (!player?.uid || !player?.username) return Response.json({error:"Invalid player"},{status:400});
      if (room.playerUids.includes(player.uid)) return Response.json({room});
      if (room.status !== "waiting") return Response.json({error:"यो खेल पहिले नै सुरु भइसकेको छ।"},{status:409});
      const invite=room.gameState?._invite;
      if (!invite || invite.toUid!==player.uid || invite.cancelled || Number(invite.expiresAtMs)<=Date.now()) return Response.json({error:"यो निमन्त्रणा तपाईंका लागि होइन वा म्याद सकिएको छ।"},{status:403});
      if (room.playerUids.length >= room.maxPlayers) return Response.json({error:"यो रुम भरिइसकेको छ।"},{status:409});
      const next = {...room,playerUids:[...room.playerUids,player.uid],players:[...room.players,{...player,seatIndex:room.players.length}],updatedAt:Date.now()};
      await this.state.storage.put("room",next);
      const packet=JSON.stringify({type:"room:state",room:next,serverAt:Date.now()});
      for (const peer of this.state.getWebSockets()) { try { peer.send(packet); } catch {} }
      return Response.json({room:next});
    }
    if (url.pathname === "/state") {
      if (request.method === "GET") return Response.json({room: normalizeAiPlayerName(await this.state.storage.get("room") ?? null)});
      if (request.method === "PUT") {
        const room = await request.json() as any;
        if (!room || typeof room !== "object" || typeof room.id !== "string" || !["waiting","playing","finished"].includes(room.status) || !Number.isInteger(room.moveCount) || !Number.isInteger(room.currentTurnSeat) || !room.gameState || typeof room.gameState!=="object" || JSON.stringify(room.gameState).length>100000) return new Response("Invalid room state", {status:400});
        const existing = await this.state.storage.get<any>("room");
        const actor = request.headers.get("x-user-id") || "";
        const newIds:string[] = room.playerUids || [];
        if (existing) {
          if (existing.status === "finished") return Response.json({error:"खेल सकिएको छ। अब परिवर्तन गर्न मिल्दैन।"},{status:409});
          if (room.id !== existing.id || room.roomCode !== existing.roomCode || room.hostUid !== existing.hostUid || room.hostName !== existing.hostName || room.gameType !== existing.gameType || room.maxPlayers !== existing.maxPlayers || room.isPublic !== existing.isPublic || room.createdAt !== existing.createdAt) return new Response("Immutable room fields cannot change",{status:403});
          const existingForfeited:string[] = Array.isArray(existing.gameState?._forfeitedUids) ? existing.gameState._forfeitedUids : [];
          if (actor && existingForfeited.includes(actor)) return Response.json({error:"तपाईंले यो खेल बीचमै छोडिसक्नुभएको छ।"},{status:403});
          const oldIds:string[] = existing.playerUids || [];
          const idsChanged=JSON.stringify(oldIds)!==JSON.stringify(newIds);
          if (idsChanged) {
            const removed=oldIds.filter(x=>!newIds.includes(x)), added=newIds.filter(x=>!oldIds.includes(x));
            const expected=existing.players.filter((p:any)=>p.uid!==actor).map((p:any,i:number)=>({...p,seatIndex:i}));
            if (existing.status !== "waiting" || added.length || removed.length !== 1 || removed[0] !== actor || JSON.stringify(expected)!==JSON.stringify(room.players)) return new Response("Only a waiting-room player may leave",{status:403});
          } else if (JSON.stringify(existing.players)!==JSON.stringify(room.players)) return new Response("Player identities cannot be changed",{status:403});
          if (newIds.length !== (room.players||[]).length || newIds.length > room.maxPlayers) return new Response("Invalid room player list",{status:400});
          if (existing.status === "waiting" && room.status === "playing" && existing.hostUid !== actor) return new Response("Only the host may start the game",{status:403});
          if (existing.status === "waiting" && room.status === "finished") return new Response("A room must start before it can finish",{status:409});
          if (room.moveCount < existing.moveCount || room.moveCount > existing.moveCount+1) return new Response("Invalid room move count",{status:409});
          if (existing.status === "playing" && room.status === "waiting") return new Response("A started room cannot return to waiting",{status:409});
          const oldBoard={...(existing.gameState||{})}, newBoard={...(room.gameState||{})};
          const oldInvite=oldBoard._invite ?? null, newInvite=newBoard._invite ?? null;
          const serverGroupKeys=["_groupId","_spectatorUids","_invitedUids","_declinedUids","_forfeitedUids","_forfeitedSeats"];
          const preservedGroupMeta:Record<string,unknown>={};
          for (const k of serverGroupKeys) {
            if (oldBoard[k] !== undefined) preservedGroupMeta[k] = oldBoard[k];
            delete oldBoard[k];
            delete newBoard[k];
          }
          delete oldBoard._roomControl; delete newBoard._roomControl;
          delete oldBoard._invite; delete newBoard._invite;
          for (const [k, v] of Object.entries(preservedGroupMeta)) {
            room.gameState[k] = v;
          }
          const inviteChanged=JSON.stringify(oldInvite)!==JSON.stringify(newInvite);
          if (inviteChanged) {
            if (existing.status !== "waiting" || !oldIds.includes(actor)) return new Response("Only a room member may invite friends while waiting",{status:403});
            if (newInvite && (newInvite.fromUid!==actor || !newInvite.toUid || !Number.isFinite(Number(newInvite.expiresAtMs)) || Number(newInvite.expiresAtMs)<=Date.now() || Number(newInvite.expiresAtMs)>Date.now()+60_000)) return new Response("Invalid group invitation",{status:400});
            if (!newInvite && oldInvite?.fromUid!==actor && existing.hostUid!==actor) return new Response("Only the inviter may clear this invitation",{status:403});
          }
          const boardChanged=JSON.stringify(oldBoard)!==JSON.stringify(newBoard);
          if (existing.status === "waiting" && boardChanged && existing.hostUid!==actor) return new Response("Only the host may change a waiting room state",{status:403});
          if (existing.status === "playing" && boardChanged && room.moveCount===existing.moveCount) return new Response("A game-state change must increment the move counter",{status:409});
          if (existing.status === "playing" && room.status==="finished" && !boardChanged) return new Response("Finishing a game must include its winning state",{status:409});
          if (existing.status === "playing" && boardChanged) {
            const active=existing.players?.find((p:any)=>p.seatIndex===existing.currentTurnSeat);
            if (!active) return new Response("Invalid active player",{status:403});
            if (existing.gameType === "tayal_chal") {
              const nextSeat=(existing.currentTurnSeat+1)%2;
              const nextPlayer=existing.players?.find((p:any)=>p.seatIndex===nextSeat);
              const oldDeadline=Number(existing.gameState?.turnEndsAtMs||0);
              const now=Date.now();
              const isTurnPass=newBoard.lastAction==="turn_pass" &&
                oldDeadline>0 && now>=oldDeadline &&
                room.currentTurnSeat===nextSeat &&
                newBoard.turnSeat===nextSeat &&
                (actor===active.uid || actor===nextPlayer?.uid) &&
                Number(newBoard.turnEndsAtMs)>now &&
                Number(newBoard.turnEndsAtMs)<=now+17000;
              if (isTurnPass) {
                const before={...oldBoard}, after={...newBoard};
                for (const key of ["turnSeat","turnEndsAtMs","combo","lastAction","lastActionByUid","lastActionAtMs","lastEvent"]) {
                  delete before[key]; delete after[key];
                }
                if (JSON.stringify(before)!==JSON.stringify(after)) return new Response("Turn pass cannot alter the board or score",{status:409});
              } else {
                if (actor!==active.uid) return new Response("अहिले तपाईंको पालो होइन।",{status:403});
                if (now>=oldDeadline) return new Response("तपाईंको १५ सेकेन्डको पालो सकियो।",{status:409});
                if (room.currentTurnSeat!==existing.currentTurnSeat || newBoard.turnSeat!==existing.gameState?.turnSeat || Number(newBoard.turnEndsAtMs)!==oldDeadline) {
                  return new Response("Invalid Tayal Chal turn state",{status:409});
                }
              }
            } else if (existing.gameType === "quiz" || existing.gameType === "akshar_khel" || existing.gameType === "hisab_daud") {
              const actorPlayer = existing.players?.find((p: any) => p.uid === actor);
              const isHostAiAdvance = existing.players?.some((p: any) => String(p.uid).startsWith("khelghar-ai")) && actor === existing.hostUid;
              if (!actorPlayer && !isHostAiAdvance) return new Response("तपाईं यो खेलको सदस्य हुनुहुन्न।", { status: 403 });
              const actorSeat = actorPlayer ? Number(actorPlayer.seatIndex) : 0;
              const oldQ = Number(oldBoard.currentQ || 0);
              const newQ = Number(newBoard.currentQ || 0);
              if (oldBoard.phase === "question" && newBoard.phase === "question" && oldQ === newQ) {
                const prevQMap = (oldBoard.answers?.[oldQ] && typeof oldBoard.answers[oldQ] === "object") ? oldBoard.answers[oldQ] : {};
                const nextQMap = (newBoard.answers?.[oldQ] && typeof newBoard.answers[oldQ] === "object") ? newBoard.answers[oldQ] : {};
                for (let s = 0; s < existing.players.length; s++) {
                  const pUid = String(existing.players[s]?.uid || "");
                  const mayWriteSeat = s === actorSeat || (pUid.startsWith("khelghar-ai") && actor === existing.hostUid);
                  const seatKey = String(s);
                  const prevAns = prevQMap[seatKey] ?? null;
                  const nextAns = nextQMap[seatKey] ?? null;
                  if (!mayWriteSeat && JSON.stringify(prevAns) !== JSON.stringify(nextAns)) {
                    return new Response("अर्को खेलाडीको उत्तर परिवर्तन गर्न मिल्दैन।", { status: 403 });
                  }
                  if (mayWriteSeat && prevAns && JSON.stringify(prevAns) !== JSON.stringify(nextAns)) {
                    return new Response("यो प्रश्नको उत्तर पठाइसकिएको छ।", { status: 409 });
                  }
                }
              }
            } else if ((existing.gameType === "call_break" || existing.gameType === "twenty_nine") && oldBoard.phase === "round_summary" && newBoard.phase === "bid") {
              const actorPlayer = existing.players?.find((p: any) => p.uid === actor);
              if (!actorPlayer) return new Response("तपाईं यो खेलको सदस्य हुनुहुन्न।", { status: 403 });
            } else if (active.uid!==actor && !(active.uid.startsWith("khelghar-ai") && actor===existing.hostUid)) {
              return new Response("अहिले तपाईंको पालो होइन।",{status:403});
            }
            const stateErr = validateGameStateTransition(
              existing.gameType,
              existing.players.length,
              existing.currentTurnSeat,
              oldBoard,
              newBoard,
              room
            );
            if (stateErr) return Response.json({ error: stateErr }, { status: 409 });
          }
          if (room.currentTurnSeat<0 || room.currentTurnSeat>=room.players.length) return new Response("Invalid current turn seat",{status:400});
          if (room.status==="finished"&&!room.winnerUid) return new Response("Finished room must identify its winner",{status:400});
          if (room.winnerUid && (!newIds.includes(room.winnerUid)||room.status!=="finished")) return new Response("Winner must be a room player in a finished game",{status:400});
          if (room.status==="finished") {
            const winnerSeat=room.gameType==="bagh_chal"?(room.gameState?.winner==="G"?0:room.gameState?.winner==="T"?1:-1):room.gameState?.winnerSeat;
            const winner=room.players.find((p:any)=>p.seatIndex===winnerSeat);
            if (!winner||winner.uid!==room.winnerUid) return new Response("Winner does not match the game state",{status:403});
          }
        }
        await this.state.storage.put("room", room);
        const spectators:string[] = Array.isArray(room.gameState?._spectatorUids) ? room.gameState._spectatorUids : [];
        const allowedViewers = new Set([...newIds, ...spectators]);
        const packet = JSON.stringify({type:"room:state",room:normalizeAiPlayerName(room),serverAt:Date.now()});
        for (const peer of this.state.getWebSockets()) {
          const peerAtt=((peer as any).deserializeAttachment() as {uid?:string;kind?:string}|null);
          if (peerAtt?.kind !== "room") continue;
          const peerUid=peerAtt?.uid;
          if(!peerUid||!allowedViewers.has(peerUid)){try{peer.close(1008,"room membership ended");}catch{}continue;}
          try { peer.send(packet); } catch {}
        }
        return Response.json({ok:true,room});
      }
      if (request.method === "DELETE") {
        await this.state.storage.delete("room");
        const packet=JSON.stringify({type:"room:state",room:null,serverAt:Date.now()});
        for (const peer of this.state.getWebSockets()) {
          const peerAtt=((peer as any).deserializeAttachment() as {kind?:string}|null);
          if (peerAtt?.kind === "room") { try { peer.send(packet); } catch {} }
        }
        return Response.json({ok:true});
      }
      return new Response("Method not allowed",{status:405});
    }
    if (url.pathname === "/group-sync" && request.method === "POST") {
      const body = await request.json().catch(() => null) as { room?: any } | null;
      const room = body?.room;
      if (!room || typeof room !== "object" || typeof room.id !== "string") {
        return Response.json({ error: "Invalid room sync payload" }, { status: 400 });
      }
      await this.state.storage.put("room", room);
      const spectators: string[] = Array.isArray(room.gameState?._spectatorUids) ? room.gameState._spectatorUids : [];
      const allowedViewers = new Set([...(Array.isArray(room.playerUids) ? room.playerUids : []), ...spectators]);
      const packet = JSON.stringify({ type: "room:state", room: normalizeAiPlayerName(room), serverAt: Date.now() });
      for (const peer of this.state.getWebSockets()) {
        const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string } | null;
        if (peerAtt?.kind !== "room") continue;
        if (!peerAtt.uid || !allowedViewers.has(peerAtt.uid)) {
          try { peer.close(1008, "room membership ended"); } catch {}
          continue;
        }
        try { peer.send(packet); } catch {}
      }
      return Response.json({ ok: true, room });
    }
    if (url.pathname === "/group-respond" && request.method === "POST") {
      const body = await request.json().catch(() => null) as {
        uid?: string;
        username?: string;
        displayName?: string;
        avatarColor?: string;
        accept?: boolean;
        allMemberUids?: string[];
      } | null;
      const uid = String(body?.uid || "").trim();
      if (!uid) return Response.json({ error: "Missing uid" }, { status: 400 });
      const room = await this.state.storage.get<any>("room");
      if (!room || room.status !== "waiting") {
        return Response.json({ error: "अहिले स्वीकार गर्ने प्रतीक्षारत खेल छैन।" }, { status: 409 });
      }
      const accept = Boolean(body?.accept);
      const gs = { ...(room.gameState || {}) };
      const invitedUids: string[] = Array.isArray(gs._invitedUids) ? gs._invitedUids : [];
      const declinedSet = new Set<string>(Array.isArray(gs._declinedUids) ? gs._declinedUids : []);
      const currentPlayers: any[] = Array.isArray(room.players) ? [...room.players] : [];
      const maxAllowed = ["bagh_chal","tayal_chal","snake_ladder","checkers","akshar_khel","hisab_daud","nepal_khoj"].includes(room.gameType) ? 2 : 4;
      if (accept) {
        if (!invitedUids.includes(uid)) {
          return Response.json({ error: "तपाईं यो खेल निमन्त्रणामा पर्नुभएको छैन।" }, { status: 403 });
        }
        if (!currentPlayers.some((p: any) => p.uid === uid)) {
          if (currentPlayers.length >= maxAllowed) {
            return Response.json({ error: "खेलाडी संख्या पूरा भइसकेको छ।" }, { status: 409 });
          }
          currentPlayers.push({
            uid,
            username: String(body?.username || "player"),
            displayName: String(body?.displayName || "खेलाडी"),
            avatarColor: String(body?.avatarColor || "#059669"),
            seatIndex: currentPlayers.length,
          });
        }
        declinedSet.delete(uid);
      } else {
        const filtered = currentPlayers.filter((p: any) => p.uid !== uid).map((p: any, i: number) => ({ ...p, seatIndex: i }));
        currentPlayers.length = 0;
        currentPlayers.push(...filtered);
        declinedSet.add(uid);
      }
      const playerUids = currentPlayers.map((p: any) => String(p.uid));
      const allMemberUids = Array.isArray(body?.allMemberUids) ? body!.allMemberUids.map((x) => String(x)) : [];
      const spectatorUids = allMemberUids.filter((u) => !playerUids.includes(u));
      gs._declinedUids = Array.from(declinedSet);
      gs._spectatorUids = spectatorUids;
      const nextRoom = {
        ...room,
        players: currentPlayers,
        playerUids,
        gameState: gs,
        updatedAt: Date.now(),
      };
      await this.state.storage.put("room", nextRoom);
      const packet = JSON.stringify({ type: "room:state", room: normalizeAiPlayerName(nextRoom), serverAt: Date.now() });
      for (const peer of this.state.getWebSockets()) {
        const peerAtt = (peer as any).deserializeAttachment() as { kind?: string } | null;
        if (peerAtt?.kind === "room") { try { peer.send(packet); } catch {} }
      }
      return Response.json({ ok: true, room: nextRoom, playerCount: currentPlayers.length });
    }
    if (url.pathname === "/ws/revoke" && request.method === "POST") {
      const body = await request.json().catch(() => null) as { uid?: string; sessionHash?: string; reason?: string } | null;
      const uid = String(body?.uid || "").trim();
      const sessionHash = String(body?.sessionHash || "").trim();
      if (!uid) return Response.json({ error: "Missing uid" }, { status: 400 });
      let closed = 0;
      const revokePacket = JSON.stringify({ type: "session:revoked", reason: String(body?.reason || "session_revoked"), at: Date.now() });
      for (const peer of this.state.getWebSockets()) {
        try {
          const att = (peer as any).deserializeAttachment() as { uid?: string; sidHash?: string } | null;
          if (!att || att.uid !== uid) continue;
          if (sessionHash && att.sidHash && att.sidHash !== sessionHash) continue;
          if (sessionHash && !att.sidHash) continue;
          try { peer.send(revokePacket); } catch {}
          try { peer.close(4001, "Session revoked"); } catch {}
          closed += 1;
        } catch {}
      }
      return Response.json({ ok: true, closed });
    }
    if (url.pathname === "/group-forfeit" && request.method === "POST") {
      const body = await request.json().catch(() => null) as { uid?: string; displayName?: string } | null;
      const uid = String(body?.uid || "").trim();
      const actorName = String(body?.displayName || "खेलाडी").trim() || "खेलाडी";
      if (!uid) return Response.json({ error: "Missing uid" }, { status: 400 });
      const room = await this.state.storage.get<any>("room");
      if (!room) return Response.json({ error: "Room not found" }, { status: 404 });
      if (room.status === "finished") return Response.json({ ok: true, room, finished: true });

      const gs = { ...(room.gameState || {}) };
      const playerObj = Array.isArray(room.players) ? room.players.find((p: any) => p.uid === uid) : null;
      if (!playerObj) {
        return Response.json({ ok: true, room, wasSpectator: true });
      }

      if (room.status === "waiting") {
        const nextPlayers = room.players.filter((p: any) => p.uid !== uid).map((p: any, idx: number) => ({ ...p, seatIndex: idx }));
        const nextUids = nextPlayers.map((p: any) => p.uid);
        const spectators = new Set<string>(Array.isArray(gs._spectatorUids) ? gs._spectatorUids : []);
        spectators.add(uid);
        const declined = new Set<string>(Array.isArray(gs._declinedUids) ? gs._declinedUids : []);
        declined.add(uid);
        gs._spectatorUids = Array.from(spectators);
        gs._declinedUids = Array.from(declined);
        const nextRoom = {
          ...room,
          players: nextPlayers,
          playerUids: nextUids,
          gameState: gs,
          updatedAt: Date.now(),
        };
        await this.state.storage.put("room", nextRoom);
        const packet = JSON.stringify({ type: "room:state", room: normalizeAiPlayerName(nextRoom), serverAt: Date.now() });
        for (const peer of this.state.getWebSockets()) {
          const peerAtt = (peer as any).deserializeAttachment() as { kind?: string } | null;
          if (peerAtt?.kind === "room") { try { peer.send(packet); } catch {} }
        }
        return Response.json({ ok: true, room: nextRoom, finished: false });
      }

      const forfeitedUids = new Set<string>(Array.isArray(gs._forfeitedUids) ? gs._forfeitedUids : []);
      const forfeitedSeats = new Set<number>(Array.isArray(gs._forfeitedSeats) ? gs._forfeitedSeats : []);
      forfeitedUids.add(uid);
      forfeitedSeats.add(Number(playerObj.seatIndex));
      const spectators = new Set<string>(Array.isArray(gs._spectatorUids) ? gs._spectatorUids : []);
      spectators.add(uid);

      gs._forfeitedUids = Array.from(forfeitedUids);
      gs._forfeitedSeats = Array.from(forfeitedSeats);
      gs._spectatorUids = Array.from(spectators);

      const remainingPlayers = room.players.filter((p: any) => !forfeitedUids.has(p.uid));
      const isCarromForfeit = room.gameType === "carrom" || room.gameType === "twenty_nine";
      const opposingCarromPlayer = isCarromForfeit
        ? remainingPlayers.find((p: any) => Number(p.seatIndex) % 2 !== Number(playerObj.seatIndex) % 2) || remainingPlayers[0]
        : null;

      let nextRoom: any;
      if (remainingPlayers.length <= 1 || isCarromForfeit) {
        const winner = isCarromForfeit ? (opposingCarromPlayer || remainingPlayers[0]) : remainingPlayers[0];
        const winEvent = winner
          ? `${actorName} ले खेल बीचमै छोड्नुभयो — 🏆 ${winner.displayName} विजयी!`
          : `${actorName} ले खेल बीचमै छोड्नुभयो।`;
        if (room.gameType === "bagh_chal") {
          gs.winner = winner && Number(winner.seatIndex) === 1 ? "T" : "G";
          gs.lastEvent = winEvent;
        } else if (room.gameType === "tayal_chal") {
          gs.finished = true;
          gs.winnerSeat = winner ? Number(winner.seatIndex) : 0;
          gs.lastEvent = winEvent;
        } else if (room.gameType === "quiz") {
          gs.phase = "finished";
          gs.winnerSeat = winner ? Number(winner.seatIndex) : 0;
          gs.lastEvent = winEvent;
        } else {
          gs.phase = "finished";
          gs.winnerSeat = winner ? Number(winner.seatIndex) : 0;
          gs.lastEvent = winEvent;
        }
        nextRoom = {
          ...room,
          status: "finished",
          moveCount: Number(room.moveCount || 0) + 1,
          winnerUid: winner ? String(winner.uid) : "",
          winnerName: winner ? String(winner.displayName || "विजेता").slice(0, 40) : "",
          gameState: gs,
          updatedAt: Date.now(),
        };
      } else {
        // Multi-player game continues (>= 2 active players remain, e.g., 3P/4P Ludo)
        let nextTurnSeat = Number(room.currentTurnSeat || 0);
        if (nextTurnSeat === Number(playerObj.seatIndex) || forfeitedSeats.has(nextTurnSeat)) {
          const total = room.players.length;
          for (let offset = 1; offset <= total; offset++) {
            const candidate = (Number(playerObj.seatIndex) + offset) % total;
            if (!forfeitedSeats.has(candidate)) {
              nextTurnSeat = candidate;
              break;
            }
          }
          if (gs.phase === "move") gs.phase = "roll";
          if ("dice" in gs) gs.dice = null;
          if ("rollValue" in gs) gs.rollValue = null;
        }
        gs.turnSeat = nextTurnSeat;
        gs.lastEvent = `${actorName} ले खेल बीचमै छोड्नुभयो (${remainingPlayers.length} जना जारी)।`;
        nextRoom = {
          ...room,
          moveCount: Number(room.moveCount || 0) + 1,
          currentTurnSeat: nextTurnSeat,
          gameState: gs,
          updatedAt: Date.now(),
        };
      }

      await this.state.storage.put("room", nextRoom);
      const packet = JSON.stringify({ type: "room:state", room: normalizeAiPlayerName(nextRoom), serverAt: Date.now() });
      for (const peer of this.state.getWebSockets()) {
        const peerAtt = (peer as any).deserializeAttachment() as { kind?: string } | null;
        if (peerAtt?.kind === "room") { try { peer.send(packet); } catch {} }
      }
      return Response.json({ ok: true, room: nextRoom, finished: nextRoom.status === "finished" });
    }
    if (url.pathname === "/group/online" && request.method === "GET") {
      return Response.json({ onlineUids: this.getGroupOnlineUids() });
    }
    if (url.pathname === "/group/broadcast" && request.method === "POST") {
      const event = await request.json().catch(() => null) as any;
      if (!event || typeof event.type !== "string") return new Response("Invalid group event", {status: 400});
      const closeUid = typeof event.closeUid === "string" ? event.closeUid : "";
      const payload = { ...event };
      delete payload.closeUid;
      const packet = JSON.stringify({ ...payload, serverAt: Date.now() });
      for (const peer of this.state.getWebSockets()) {
        const att = (peer as any).deserializeAttachment() as { uid?: string; kind?: string } | null;
        if (att?.kind !== "group") continue;
        try { peer.send(packet); } catch {}
        if (event.type === "group:deleted" || (closeUid && att.uid === closeUid)) {
          try { peer.close(1008, "group membership ended"); } catch {}
        }
      }
      return Response.json({ ok: true });
    }
    if (url.pathname === "/group/ws" && request.headers.get("Upgrade") === "websocket") {
      const uid = url.searchParams.get("uid") || "";
      const sidHash = url.searchParams.get("sid") || "";
      if (!uid) return new Response("Forbidden", {status: 403});
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      this.state.acceptWebSocket(server);
      (server as any).serializeAttachment({ uid, sidHash, kind: "group" });
      const rawMusic = await this.state.storage.get<any>("musicState");
      const freshMusic = rawMusic && rawMusic.action !== "pause" && (Date.now() - Number(rawMusic.serverAt || 0) < 3600000)
        ? { ...rawMusic, snapshotOnly: true }
        : null;
      const onlineUids = this.getGroupOnlineUids();
      server.send(JSON.stringify({ type: "group:connected", musicState: freshMusic, onlineUids, at: Date.now() }));
      const presencePacket = JSON.stringify({ type: "group:presence", onlineUids, serverAt: Date.now() });
      for (const peer of this.state.getWebSockets()) {
        if (peer === server) continue;
        const att = (peer as any).deserializeAttachment() as { kind?: string } | null;
        if (att?.kind === "group") { try { peer.send(presencePacket); } catch {} }
      }
      return new Response(null, { status: 101, webSocket: client } as any);
    }
    if (url.pathname === "/presence/status" && request.method === "GET") {
      return Response.json(this.getPresenceSummary());
    }
    if (url.pathname === "/presence/push" && request.method === "POST") {
      const body = await request.json().catch(() => null) as any;
      if (!body || typeof body.type !== "string") return Response.json({ error: "Invalid presence event" }, { status: 400 });
      const packet = JSON.stringify({ ...body, serverAt: Date.now() });
      let delivered = 0;
      for (const peer of this.state.getWebSockets()) {
        const att = (peer as any).deserializeAttachment() as { kind?: string } | null;
        if (att?.kind !== "presence") continue;
        try { peer.send(packet); delivered += 1; } catch {}
      }
      return Response.json({ ok: true, delivered });
    }
    if (url.pathname === "/presence/ws" && request.headers.get("Upgrade") === "websocket") {
      const uid = url.searchParams.get("uid") || "";
      const sidHash = url.searchParams.get("sid") || "";
      if (!uid) return new Response("Forbidden", { status: 403 });
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      this.state.acceptWebSocket(server);
      (server as any).serializeAttachment({
        kind: "presence",
        uid,
        sidHash,
        view: "none",
        targetId: "",
        visible: true,
        inCall: false,
        inGame: false,
        lastSeenAt: Date.now(),
      });
      server.send(JSON.stringify({ type: "presence:ready", online: true, at: Date.now() }));
      return new Response(null, { status: 101, webSocket: client } as any);
    }
    if (url.pathname === "/call/ws" && request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      this.state.acceptWebSocket(server);
      const uid = url.searchParams.get("uid") || "";
      const sidHash = url.searchParams.get("sid") || "";
      if (!uid) { server.close(1008, "missing uid"); return new Response("Missing uid", {status:400}); }
      (server as any).serializeAttachment({uid, sidHash, kind: "call"});
      await this.state.storage.put("callPresence:"+uid, Date.now());
      const key = "callInbox:"+uid;
      const queued = await this.state.storage.get<any[]>(key) || [];
      const fresh = queued.filter((ev) => { const age = Date.now()-Number(ev.createdAt||0); return ev.signalType==="offer"?age<45000:age<60000; });
      if (fresh.length) await this.state.storage.put(key, fresh.slice(-100));
      else await this.state.storage.delete(key);
      server.send(JSON.stringify({type:"call:ready",at:Date.now()}));
      for (const event of fresh) { try { server.send(JSON.stringify(event)); } catch {} }
      return new Response(null,{status:101,webSocket:client} as any);
    }
    if (url.pathname === "/chat/ws" && request.headers.get("Upgrade") === "websocket") {
      const uid = url.searchParams.get("uid") || "";
      const sidHash = url.searchParams.get("sid") || "";
      if (!uid) return new Response("Forbidden", {status:403});
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      this.state.acceptWebSocket(server);
      (server as any).serializeAttachment({uid, sidHash, kind:"chat"});
      // Do not replay stale music play actions on reconnect so calls never resume music unexpectedly
      const rawMusic = await this.state.storage.get<any>("musicState");
      const freshMusic = rawMusic && rawMusic.action !== "pause" && (Date.now() - Number(rawMusic.serverAt || 0) < 3600000)
        ? { ...rawMusic, snapshotOnly: true }
        : null;
      server.send(JSON.stringify({type:"connected",room:null,musicState:freshMusic,at:Date.now()}));
      return new Response(null,{status:101,webSocket:client} as any);
    }
    if (url.pathname !== "/ws" || request.headers.get("Upgrade") !== "websocket") return new Response("Not found", {status:404});
    const uid=url.searchParams.get("uid")||"";
    const sidHash=url.searchParams.get("sid")||"";
    const room = await this.state.storage.get<any>("room");
    const isPlayer = Boolean(room && Array.isArray(room.playerUids) && room.playerUids.includes(uid));
    const isSpectator = Boolean(room && Array.isArray(room.gameState?._spectatorUids) && room.gameState._spectatorUids.includes(uid));
    if(!uid||!room||(!isPlayer&&!isSpectator))return new Response("Forbidden",{status:403});
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.state.acceptWebSocket(server);
    (server as any).serializeAttachment({uid, sidHash, kind:"room", spectator: !isPlayer});
    server.send(JSON.stringify({type:"connected",room:normalizeAiPlayerName(room),musicState:null,at:Date.now()}));
    return new Response(null,{status:101,webSocket:client} as any);
  }
  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string" || message.length > 65536) return;
    let event: any;
    try { event = JSON.parse(message); } catch { return; }
    const attachment=(socket as any).deserializeAttachment() as {uid?:string;kind?:string;spectator?:boolean}|null;
    if (event?.type === "call:heartbeat") {
      if (attachment?.uid) await this.state.storage.put("callPresence:"+attachment.uid, Date.now());
      return;
    }
    if (event?.type === "call:ack") {
      if (attachment?.uid && Array.isArray(event.signalIds) && event.signalIds.length) {
        const ackSet = new Set(event.signalIds.slice(0, 120).map(String));
        const key = "callInbox:"+attachment.uid;
        const queue = await this.state.storage.get<any[]>(key) || [];
        const next = queue.filter((item) => !item?.signalId || !ackSet.has(String(item.signalId)));
        if (next.length) await this.state.storage.put(key, next);
        else await this.state.storage.delete(key);
      }
      return;
    }
    if (attachment?.kind === "presence") {
      if (!attachment.uid) { try { socket.close(1008, "auth required"); } catch {} return; }
      const allowedViews = ["none", "chat", "group", "game"];
      if (event?.type === "presence:state") {
        const nextView = allowedViews.includes(String(event.view || "")) ? String(event.view) : "none";
        const nextTargetId = nextView === "none" ? "" : String(event.targetId || "").slice(0, 80);
        const nextInCall = Boolean(event.inCall);
        const nextCallPeerUid = nextInCall ? String(event.callPeerUid || "").slice(0, 64) : "";
        (socket as any).serializeAttachment({
          kind: "presence",
          uid: attachment.uid,
          sidHash: String((attachment as any).sidHash || ""),
          view: nextView,
          targetId: nextTargetId,
          visible: event.visible !== false,
          inCall: nextInCall,
          callPeerUid: nextCallPeerUid,
          inGame: Boolean(event.inGame),
          lastSeenAt: Date.now(),
        });
        return;
      }
      if (event?.type === "presence:ping") {
        (socket as any).serializeAttachment({
          ...attachment,
          visible: typeof event.visible === "boolean" ? event.visible : (attachment as any).visible !== false,
          lastSeenAt: Date.now(),
        });
        try { socket.send(JSON.stringify({ type: "presence:pong", at: Date.now() })); } catch {}
        return;
      }
      return;
    }
    if (attachment?.kind === "group") {
      if (!attachment.uid) { try { socket.close(1008, "auth required"); } catch {} return; }
      if (event?.type === "group:ping") {
        try { socket.send(JSON.stringify({ type: "group:pong", at: Date.now() })); } catch {}
        return;
      }
      if (event?.type === "group:rtc-signal") {
        const toUid = String(event.toUid || "").trim();
        const signalType = String(event.signalType || "");
        if (!toUid || toUid.length > 128 || toUid === attachment.uid || !["offer","answer","ice","ice_batch","bye","sfu_tracks"].includes(signalType)) return;
        const p = event.payload;
        if (signalType === "offer" || signalType === "answer") {
          if (!p || typeof p !== "object" || typeof p.sdp !== "string" || !p.sdp.length || p.sdp.length > 48000) return;
        } else if (signalType === "ice") {
          if (!p || typeof p !== "object" || typeof p.candidate !== "string" || p.candidate.length > 4000) return;
        } else if (signalType === "ice_batch") {
          if (!Array.isArray(p) || p.length === 0 || p.length > 30) return;
        } else if (signalType === "sfu_tracks") {
          if (!p || typeof p !== "object" || !/^[A-Za-z0-9_-]{8,128}$/.test(String(p.sessionId || "")) || !Array.isArray(p.tracks) || !p.tracks.length || p.tracks.length > 6) return;
        }
        const sanitizedPayload = signalType === "bye"
          ? null
          : signalType === "sfu_tracks"
            ? {
                sessionId: String(p.sessionId),
                tracks: p.tracks
                  .filter((t: any) => t && typeof t.trackName === "string" && t.trackName.length > 0 && t.trackName.length <= 120 && typeof t.mid === "string" && t.mid.length > 0 && t.mid.length <= 64 && (t.kind === "audio" || t.kind === "video"))
                  .map((t: any) => ({ trackName: String(t.trackName), mid: String(t.mid), kind: t.kind })),
              }
            : signalType === "ice"
              ? { candidate: p.candidate, sdpMid: typeof p.sdpMid === "string" ? p.sdpMid.slice(0, 64) : null, sdpMLineIndex: Number.isInteger(p.sdpMLineIndex) ? p.sdpMLineIndex : null }
              : signalType === "ice_batch"
                ? p.filter((c: any) => c && typeof c === "object" && typeof c.candidate === "string" && c.candidate.length <= 4000).map((c: any) => ({ candidate: c.candidate, sdpMid: typeof c.sdpMid === "string" ? c.sdpMid.slice(0, 64) : null, sdpMLineIndex: Number.isInteger(c.sdpMLineIndex) ? c.sdpMLineIndex : null }))
                : { type: signalType, sdp: p.sdp };
        if (signalType === "sfu_tracks" && (!sanitizedPayload || !(sanitizedPayload as any).tracks?.length)) return;
        const packet = JSON.stringify({
          type: "group:rtc-signal",
          fromUid: attachment.uid,
          toUid,
          signalType,
          payload: sanitizedPayload,
          serverAt: Date.now(),
        });
        for (const peer of this.state.getWebSockets()) {
          if (peer === socket) continue;
          const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string } | null;
          if (peerAtt?.kind !== "group" || peerAtt.uid !== toUid) continue;
          try { peer.send(packet); } catch {}
        }
        return;
      }
      if (event?.type === "group:typing") {
        const packet = JSON.stringify({ type: "group:typing", senderUid: attachment.uid, typing: Boolean(event.typing), serverAt: Date.now() });
        for (const peer of this.state.getWebSockets()) {
          const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string } | null;
          if (peer !== socket && peerAtt?.kind === "group") { try { peer.send(packet); } catch {} }
        }
        return;
      }
      if (event?.type === "music:control") {
        const allowed = ["play", "pause", "seek", "next", "prev", "track", "volume"];
        const action = String(event.action || "");
        if (!allowed.includes(action)) return;
        const state = {
          type: "music:control",
          action,
          ...(typeof event.trackIndex === "number" && Number.isFinite(event.trackIndex) ? { trackIndex: Math.max(0, Math.min(200, Math.floor(event.trackIndex))) } : {}),
          ...(typeof event.positionMs === "number" && Number.isFinite(event.positionMs) ? { positionMs: Math.max(0, Math.floor(event.positionMs)) } : {}),
          ...(typeof event.playing === "boolean" ? { playing: event.playing } : {}),
          ...(typeof event.volume === "number" && Number.isFinite(event.volume) ? { volume: Math.max(0, Math.min(100, event.volume)) } : {}),
          ...(typeof event.sentAt === "number" && Number.isFinite(event.sentAt) ? { sentAt: Math.floor(event.sentAt) } : {}),
          senderUid: attachment.uid,
          serverAt: Date.now(),
        };
        await this.state.storage.put("musicState", state);
        const packet = JSON.stringify(state);
        for (const peer of this.state.getWebSockets()) {
          const peerAtt = (peer as any).deserializeAttachment() as { kind?: string } | null;
          if (peer !== socket && peerAtt?.kind === "group") { try { peer.send(packet); } catch {} }
        }
        return;
      }
      return;
    }
    if (attachment?.kind === "chat") {
      if (!attachment.uid) { try { socket.close(1008, "auth required"); } catch {} return; }
      if (event?.type === "music:control") {
        const allowed = ["play","pause","seek","next","prev","track","volume"];
        const action = String(event.action || "");
        if (!allowed.includes(action)) return;
        const state = {
          type: "music:control",
          action,
          ...(typeof event.trackIndex === "number" && Number.isFinite(event.trackIndex) ? { trackIndex: Math.max(0, Math.min(200, Math.floor(event.trackIndex))) } : {}),
          ...(typeof event.positionMs === "number" && Number.isFinite(event.positionMs) ? { positionMs: Math.max(0, Math.floor(event.positionMs)) } : {}),
          ...(typeof event.playing === "boolean" ? { playing: event.playing } : {}),
          ...(typeof event.volume === "number" && Number.isFinite(event.volume) ? { volume: Math.max(0, Math.min(100, event.volume)) } : {}),
          ...(typeof event.sentAt === "number" && Number.isFinite(event.sentAt) ? { sentAt: Math.floor(event.sentAt) } : {}),
          senderUid: attachment.uid,
          serverAt: Date.now(),
        };
        await this.state.storage.put("musicState", state);
        const packet = JSON.stringify(state);
        for (const peer of this.state.getWebSockets()) if (peer !== socket) { try { peer.send(packet); } catch {} }
        return;
      }
      if (event?.type === "chat:typing") {
        const packet = JSON.stringify({type:"chat:typing",senderUid:attachment.uid,typing:Boolean(event.typing),serverAt:Date.now()});
        for (const peer of this.state.getWebSockets()) if (peer !== socket) { try { peer.send(packet); } catch {} }
        return;
      }
      if (event?.type === "room:ping") {
        const packet = JSON.stringify({
          type: "room:ping",
          senderUid: attachment.uid,
          ...(typeof event.roomId === "string" ? { roomId: event.roomId.slice(0, 64) } : {}),
          serverAt: Date.now(),
        });
        for (const peer of this.state.getWebSockets()) if (peer !== socket) { try { peer.send(packet); } catch {} }
      }
      return;
    }
    const roomNow=await this.state.storage.get<any>("room");
    const forfeitedSet=new Set<string>(Array.isArray(roomNow?.gameState?._forfeitedUids)?roomNow.gameState._forfeitedUids:[]);
    const isPlayer=Boolean(attachment?.uid && roomNow?.playerUids?.includes(attachment.uid) && !forfeitedSet.has(attachment.uid));
    const isSpectator=Boolean(attachment?.uid && !isPlayer && Array.isArray(roomNow?.gameState?._spectatorUids) && roomNow.gameState._spectatorUids.includes(attachment.uid));
    if(!attachment?.uid||(!isPlayer&&!isSpectator)){try{socket.close(1008,"room membership required");}catch{}return;}
    if (event?.type === "room:get") {
      try { socket.send(JSON.stringify({type:"room:state",room:normalizeAiPlayerName(roomNow),serverAt:Date.now()})); } catch {}
      return;
    }
    if (!isPlayer || attachment.spectator) return;
    if (!event || !["room:chat","room:ping","music:control","room:rtc-signal","room:mic-state"].includes(event.type)) return;
    if (event.type === "room:rtc-signal") {
      if (roomNow?.status !== "playing") return;
      const toUid = String(event.toUid || "").trim();
      const signalType = String(event.signalType || "");
      if (!toUid || toUid.length > 128 || toUid === attachment.uid || !roomNow?.playerUids?.includes(toUid) || forfeitedSet.has(toUid) || !["offer","answer","ice","ice_batch","bye","sfu_tracks"].includes(signalType)) return;
      const p = event.payload;
      if (signalType === "offer" || signalType === "answer") {
        if (!p || typeof p !== "object" || typeof p.sdp !== "string" || !p.sdp.length || p.sdp.length > 48000) return;
      } else if (signalType === "ice") {
        if (!p || typeof p !== "object" || typeof p.candidate !== "string" || p.candidate.length > 4000) return;
      } else if (signalType === "ice_batch") {
        if (!Array.isArray(p) || p.length === 0 || p.length > 30) return;
      } else if (signalType === "sfu_tracks") {
        if (!p || typeof p !== "object" || !/^[A-Za-z0-9_-]{8,128}$/.test(String(p.sessionId || "")) || !Array.isArray(p.tracks) || !p.tracks.length || p.tracks.length > 6) return;
      }
      const sanitizedPayload = signalType === "bye"
        ? null
        : signalType === "sfu_tracks"
          ? {
              sessionId: String(p.sessionId),
              tracks: p.tracks
                .filter((t: any) => t && typeof t.trackName === "string" && t.trackName.length > 0 && t.trackName.length <= 120 && typeof t.mid === "string" && t.mid.length > 0 && t.mid.length <= 64 && (t.kind === "audio" || t.kind === "video"))
                .map((t: any) => ({ trackName: String(t.trackName), mid: String(t.mid), kind: t.kind })),
            }
          : signalType === "ice"
            ? { candidate: p.candidate, sdpMid: typeof p.sdpMid === "string" ? p.sdpMid.slice(0, 64) : null, sdpMLineIndex: Number.isInteger(p.sdpMLineIndex) ? p.sdpMLineIndex : null }
            : signalType === "ice_batch"
              ? p.filter((c: any) => c && typeof c === "object" && typeof c.candidate === "string" && c.candidate.length <= 4000).map((c: any) => ({ candidate: c.candidate, sdpMid: typeof c.sdpMid === "string" ? c.sdpMid.slice(0, 64) : null, sdpMLineIndex: Number.isInteger(c.sdpMLineIndex) ? c.sdpMLineIndex : null }))
              : { type: signalType, sdp: p.sdp };
      if (signalType === "sfu_tracks" && (!sanitizedPayload || !(sanitizedPayload as any).tracks?.length)) return;
      const packet = JSON.stringify({
        type: "room:rtc-signal",
        fromUid: attachment.uid,
        toUid,
        signalType,
        payload: sanitizedPayload,
        serverAt: Date.now(),
      });
      for (const peer of this.state.getWebSockets()) {
        if (peer === socket) continue;
        const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string; spectator?: boolean } | null;
        if (peerAtt?.kind !== "room" || peerAtt.spectator || peerAtt.uid !== toUid) continue;
        try { peer.send(packet); } catch {}
      }
      return;
    }
    if (event.type === "room:mic-state") {
      if (roomNow?.status !== "playing") return;
      const packet = JSON.stringify({
        type: "room:mic-state",
        uid: attachment.uid,
        micOn: Boolean(event.micOn),
        serverAt: Date.now(),
      });
      for (const peer of this.state.getWebSockets()) {
        if (peer === socket) continue;
        const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string; spectator?: boolean } | null;
        if (peerAtt?.kind !== "room" || peerAtt.spectator || !peerAtt.uid || !roomNow?.playerUids?.includes(peerAtt.uid) || forfeitedSet.has(peerAtt.uid)) continue;
        try { peer.send(packet); } catch {}
      }
      return;
    }
    if (event.type === "music:control") {
      const allowed = ["play","pause","seek","next","prev","track","volume"];
      const action = String(event.action || "");
      if (!allowed.includes(action)) return;
      const state = {
        type: "music:control",
        action,
        ...(typeof event.trackIndex === "number" && Number.isFinite(event.trackIndex) ? { trackIndex: Math.max(0, Math.min(200, Math.floor(event.trackIndex))) } : {}),
        ...(typeof event.positionMs === "number" && Number.isFinite(event.positionMs) ? { positionMs: Math.max(0, Math.floor(event.positionMs)) } : {}),
        ...(typeof event.playing === "boolean" ? { playing: event.playing } : {}),
        ...(typeof event.volume === "number" && Number.isFinite(event.volume) ? { volume: Math.max(0, Math.min(100, event.volume)) } : {}),
        ...(typeof event.sentAt === "number" && Number.isFinite(event.sentAt) ? { sentAt: Math.floor(event.sentAt) } : {}),
        senderUid: attachment.uid,
        serverAt: Date.now(),
      };
      await this.state.storage.put("musicState", state);
      const packet = JSON.stringify(state);
      for (const peer of this.state.getWebSockets()) if (peer !== socket) { try { peer.send(packet); } catch {} }
      return;
    }
    if (event.type === "room:chat") {
      const text = String(event.text || "").trim().slice(0, 240);
      if (!text) return;
      const playerObj = Array.isArray(roomNow?.players) ? roomNow.players.find((p: any) => p?.uid === attachment.uid) : null;
      const senderName = String(playerObj?.displayName || playerObj?.username || event.senderName || "खेलाडी").slice(0, 40);
      const packet = JSON.stringify({
        type: "room:chat",
        id: typeof event.id === "string" && event.id ? event.id.slice(0, 64) : crypto.randomUUID(),
        roomId: String(roomNow?.id || event.roomId || "").slice(0, 64),
        senderUid: attachment.uid,
        senderName,
        text,
        serverAt: Date.now(),
      });
      for (const peer of this.state.getWebSockets()) {
        if (peer === socket) continue;
        const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string; spectator?: boolean } | null;
        if (peerAtt?.kind !== "room" || peerAtt.spectator || !peerAtt.uid || !roomNow?.playerUids?.includes(peerAtt.uid) || forfeitedSet.has(peerAtt.uid)) continue;
        try { peer.send(packet); } catch {}
      }
      return;
    }
    const packet = JSON.stringify({
      type: "room:ping",
      senderUid: attachment.uid,
      roomId: String(roomNow?.id || event.roomId || "").slice(0, 64),
      serverAt: Date.now(),
    });
    for (const peer of this.state.getWebSockets()) {
      if (peer === socket) continue;
      const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string; spectator?: boolean } | null;
      if (peerAtt?.kind !== "room" || peerAtt.spectator || !peerAtt.uid || !roomNow?.playerUids?.includes(peerAtt.uid) || forfeitedSet.has(peerAtt.uid)) continue;
      try { peer.send(packet); } catch {}
    }
  }
  async alarm() {
    try {
      const cfg = await this.state.storage.get<{ dispatchUrl?: string; token?: string }>("schedulerConfig");
      if (!cfg?.dispatchUrl || !cfg?.token) return;
      const res = await fetch(cfg.dispatchUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-scheduler-token": cfg.token,
        },
        body: JSON.stringify({ at: Date.now() }),
      });
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as { nextRunAtMs?: number | null } | null;
        if (data?.nextRunAtMs && Number.isFinite(data.nextRunAtMs)) {
          await this.state.storage.setAlarm(Math.max(Date.now() + 2000, Number(data.nextRunAtMs)));
        }
      }
    } catch {
      // Retry in 60s if network call temporarily failed
      await this.state.storage.setAlarm(Date.now() + 60_000).catch(() => {});
    }
  }
  private notifyGroupLeave(socket: WebSocket) {
    try {
      const att = (socket as any).deserializeAttachment() as { uid?: string; kind?: string } | null;
      if (att?.kind !== "group") return;
      const onlineUids = this.getGroupOnlineUids(socket);
      const packet = JSON.stringify({ type: "group:presence", onlineUids, serverAt: Date.now() });
      for (const peer of this.state.getWebSockets()) {
        if (peer === socket) continue;
        const peerAtt = (peer as any).deserializeAttachment() as { kind?: string } | null;
        if (peerAtt?.kind === "group") { try { peer.send(packet); } catch {} }
      }
    } catch {}
  }
  async webSocketClose(socket: WebSocket) {
    this.notifyGroupLeave(socket);
    try { socket.close(); } catch {}
  }
  async webSocketError(socket: WebSocket) {
    this.notifyGroupLeave(socket);
    try { socket.close(1011,"socket error"); } catch {}
  }
}
