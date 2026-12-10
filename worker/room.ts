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
      const allowedSignals=["offer","answer","ice","restart","end","reject","screen_state","remote_req","remote_accept","remote_reject","remote_stop","remote_gesture"];
      if(!event||event.type!=="call:signal"||!event.toUid||!event.fromUid||!event.callId||!allowedSignals.includes(event.signalType))return Response.json({error:"Invalid call signal"},{status:400});
      const now=Date.now();
      let recipientOnline=true;
      if(event.signalType==="offer"){
        if(typeof event.recipientOnline==="boolean"){
          recipientOnline=event.recipientOnline;
        }else{
          // A live authenticated call-inbox WebSocket is stronger evidence than
          // a throttled page heartbeat (Android may suspend timers on screen lock).
          const lastSeen=Number(await this.state.storage.get("callPresence:"+event.toUid)||0);
          recipientOnline=now-lastSeen<=300000;
        }
      }
      const peers=this.state.getWebSockets();
      // Do not report a connected browser as Offline just because its page-level
      // presence timer was throttled while the phone was locked/backgrounded.
      if(peers.length) recipientOnline=true;
      const key="callInbox:"+event.toUid;
      let queue=await this.state.storage.get<any[]>(key)||[];
      queue=queue.filter(item=>now-Number(item.createdAt||0)<45000);
      if(["answer","end","reject"].includes(event.signalType)){
        queue=queue.filter(item=>!(item.callId===event.callId&&item.signalType==="offer"));
      }
      if(peers.length){
        const packet=JSON.stringify(event);
        for(const peer of peers){try{peer.send(packet);}catch{}}
      }
      // Always retain offers (and fallback signals when no active sockets) so a reconnecting
      // mobile WebView drains any missed call signal (client deduplicates by signalId).
      const persistControl = ["offer","end","reject","screen_state","remote_req","remote_accept","remote_reject","remote_stop"].includes(event.signalType);
      if(!peers.length||persistControl){
        queue.push(event);
        await this.state.storage.put(key,queue.slice(-40));
      }else if(queue.length){
        await this.state.storage.put(key,queue.slice(-40));
      }else{
        await this.state.storage.delete(key);
      }
      return Response.json({ok:true,recipientOnline});
    }
    if (url.pathname === "/call/poll" && request.method === "GET") {
      const uid=new URL(request.url).searchParams.get("uid")||"";
      if(!uid)return Response.json({error:"Missing uid"},{status:400});
      const now=Date.now();
      await this.state.storage.put("callPresence:"+uid,now);
      const key="callInbox:"+uid;
      const queue=await this.state.storage.get<any[]>(key)||[];
      const events=queue.filter(item=>now-Number(item.createdAt||0)<45000);
      await this.state.storage.delete(key);
      return Response.json({events});
    }
    if (url.pathname === "/broadcast" && request.method === "POST") {
      const event = await request.json() as any;
      if (!event || !["chat:message","chat:delivery","chat:read","chat:typing","chat:delete","chat:location","room:chat","music:control","call:signal"].includes(event.type)) return new Response("Invalid event",{status:400});
      const packet=JSON.stringify({...event,serverAt:Date.now()});
      for (const peer of this.state.getWebSockets()) { try { peer.send(packet); } catch {} }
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
          const oldSpectators=oldBoard._spectatorUids ?? null, newSpectators=newBoard._spectatorUids ?? null;
          delete oldBoard._roomControl; delete newBoard._roomControl;
          delete oldBoard._invite; delete newBoard._invite;
          delete oldBoard._spectatorUids; delete newBoard._spectatorUids;
          if(oldSpectators&&JSON.stringify(oldSpectators)!==JSON.stringify(newSpectators)){
            room.gameState._spectatorUids=oldSpectators;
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
            } else if (active.uid!==actor && !(active.uid.startsWith("khelghar-ai") && actor===existing.hostUid)) {
              return new Response("अहिले तपाईंको पालो होइन।",{status:403});
            }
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
          const peerUid=((peer as any).deserializeAttachment() as {uid?:string}|null)?.uid;
          if(!peerUid||!allowedViewers.has(peerUid)){try{peer.close(1008,"room membership ended");}catch{}continue;}
          try { peer.send(packet); } catch {}
        }
        return Response.json({ok:true,room});
      }
      if (request.method === "DELETE") { await this.state.storage.delete("room"); const packet=JSON.stringify({type:"room:state",room:null,serverAt:Date.now()}); for (const peer of this.state.getWebSockets()) { try { peer.send(packet); } catch {} } return Response.json({ok:true}); }
      return new Response("Method not allowed",{status:405});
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
      if (!uid) return new Response("Forbidden", {status: 403});
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      this.state.acceptWebSocket(server);
      (server as any).serializeAttachment({ uid, kind: "group" });
      const rawMusic = await this.state.storage.get<any>("musicState");
      const freshMusic = rawMusic && rawMusic.action !== "pause" && (Date.now() - Number(rawMusic.serverAt || 0) < 3600000)
        ? { ...rawMusic, snapshotOnly: true }
        : null;
      server.send(JSON.stringify({ type: "group:connected", musicState: freshMusic, at: Date.now() }));
      return new Response(null, { status: 101, webSocket: client } as any);
    }
    if (url.pathname === "/call/ws" && request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      this.state.acceptWebSocket(server);
      const uid = url.searchParams.get("uid") || "";
      if (!uid) { server.close(1008, "missing uid"); return new Response("Missing uid", {status:400}); }
      (server as any).serializeAttachment({uid});
      await this.state.storage.put("callPresence:"+uid, Date.now());
      const key = "callInbox:"+uid;
      const queued = await this.state.storage.get<any[]>(key) || [];
      await this.state.storage.delete(key);
      server.send(JSON.stringify({type:"call:ready",at:Date.now()}));
      for (const event of queued) { if (Date.now()-Number(event.createdAt||0)<45_000) { try { server.send(JSON.stringify(event)); } catch {} } }
      return new Response(null,{status:101,webSocket:client} as any);
    }
    if (url.pathname === "/chat/ws" && request.headers.get("Upgrade") === "websocket") {
      const uid = url.searchParams.get("uid") || "";
      if (!uid) return new Response("Forbidden", {status:403});
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      this.state.acceptWebSocket(server);
      (server as any).serializeAttachment({uid, kind:"chat"});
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
    const room = await this.state.storage.get<any>("room");
    const isPlayer = Boolean(room && Array.isArray(room.playerUids) && room.playerUids.includes(uid));
    const isSpectator = Boolean(room && Array.isArray(room.gameState?._spectatorUids) && room.gameState._spectatorUids.includes(uid));
    if(!uid||!room||(!isPlayer&&!isSpectator))return new Response("Forbidden",{status:403});
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.state.acceptWebSocket(server);
    (server as any).serializeAttachment({uid, kind:"room", spectator: !isPlayer});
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
    if (attachment?.kind === "group") {
      if (!attachment.uid) { try { socket.close(1008, "auth required"); } catch {} return; }
      if (event?.type === "group:rtc-signal") {
        const toUid = String(event.toUid || "");
        const signalType = String(event.signalType || "");
        if (!["offer","answer","ice","bye"].includes(signalType)) return;
        const packet = JSON.stringify({
          type: "group:rtc-signal",
          fromUid: attachment.uid,
          toUid,
          signalType,
          payload: event.payload || null,
          serverAt: Date.now(),
        });
        for (const peer of this.state.getWebSockets()) {
          if (peer === socket) continue;
          const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string } | null;
          if (peerAtt?.kind !== "group") continue;
          if (toUid && peerAtt.uid !== toUid) continue;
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
        if (!allowed.includes(String(event.action))) return;
        const state = { ...event, senderUid: attachment.uid, serverAt: Date.now() };
        await this.state.storage.put("musicState", state);
        const packet = JSON.stringify(state);
        for (const peer of this.state.getWebSockets()) {
          const peerAtt = (peer as any).deserializeAttachment() as { uid?: string; kind?: string } | null;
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
        if (!allowed.includes(String(event.action))) return;
        const state = {...event, senderUid:attachment.uid, serverAt:Date.now()};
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
        const packet = JSON.stringify({...event, serverAt:Date.now()});
        for (const peer of this.state.getWebSockets()) if (peer !== socket) { try { peer.send(packet); } catch {} }
      }
      return;
    }
    const roomNow=await this.state.storage.get<any>("room");
    const isPlayer=Boolean(attachment?.uid && roomNow?.playerUids?.includes(attachment.uid));
    const isSpectator=Boolean(attachment?.uid && Array.isArray(roomNow?.gameState?._spectatorUids) && roomNow.gameState._spectatorUids.includes(attachment.uid));
    if(!attachment?.uid||(!isPlayer&&!isSpectator)){try{socket.close(1008,"room membership required");}catch{}return;}
    if (event?.type === "room:get") {
      try { socket.send(JSON.stringify({type:"room:state",room:normalizeAiPlayerName(roomNow),serverAt:Date.now()})); } catch {}
      return;
    }
    if (attachment.spectator) return;
    if (!event || !["room:chat","room:ping","music:control"].includes(event.type)) return;
    if (event.type === "music:control") {
      const allowed = ["play","pause","seek","next","prev","track","volume"];
      if (!allowed.includes(String(event.action))) return;
      const state = {...event, serverAt:Date.now()};
      await this.state.storage.put("musicState", state);
      const packet = JSON.stringify(state);
      for (const peer of this.state.getWebSockets()) if (peer !== socket) { try { peer.send(packet); } catch {} }
      return;
    }
    const packet = JSON.stringify({...event,serverAt:Date.now()});
    for (const peer of this.state.getWebSockets()) if (peer !== socket) { try { peer.send(packet); } catch {} }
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
  async webSocketClose(socket: WebSocket) { try { socket.close(); } catch {} }
  async webSocketError(socket: WebSocket) { try { socket.close(1011,"socket error"); } catch {} }
}
