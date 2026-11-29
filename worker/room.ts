export class GameRoomHub {
  state: DurableObjectState;
  constructor(state: DurableObjectState) { this.state = state; }
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/broadcast" && request.method === "POST") {
      const event = await request.json() as any;
      if (!event || !["chat:message","room:chat"].includes(event.type)) return new Response("Invalid event",{status:400});
      const packet=JSON.stringify({...event,serverAt:Date.now()});
      for (const peer of this.state.getWebSockets()) { try { peer.send(packet); } catch {} }
      return Response.json({ok:true});
    }
    if (url.pathname === "/join" && request.method === "POST") {
      const room = await this.state.storage.get<any>("room");
      if (!room) return Response.json({error:"Room not found"},{status:404});
      const player = await request.json() as any;
      if (!player?.uid || !player?.username) return Response.json({error:"Invalid player"},{status:400});
      if (room.playerUids.includes(player.uid)) return Response.json({room});
      if (room.status !== "waiting") return Response.json({error:"यो खेल पहिले नै सुरु भइसकेको छ।"},{status:409});
      if (room.playerUids.length >= room.maxPlayers) return Response.json({error:"यो रुम भरिइसकेको छ।"},{status:409});
      const next = {...room,playerUids:[...room.playerUids,player.uid],players:[...room.players,{...player,seatIndex:room.players.length}],updatedAt:Date.now()};
      await this.state.storage.put("room",next);
      const packet=JSON.stringify({type:"room:state",room:next,serverAt:Date.now()});
      for (const peer of this.state.getWebSockets()) { try { peer.send(packet); } catch {} }
      return Response.json({room:next});
    }
    if (url.pathname === "/state") {
      if (request.method === "GET") return Response.json({room: await this.state.storage.get("room") ?? null});
      if (request.method === "PUT") {
        const room = await request.json() as any;
        if (!room || typeof room !== "object" || typeof room.id !== "string") return new Response("Invalid room state", {status:400});
        await this.state.storage.put("room", room);
        const packet = JSON.stringify({type:"room:state",room,serverAt:Date.now()});
        for (const peer of this.state.getWebSockets()) { try { peer.send(packet); } catch {} }
        return Response.json({ok:true,room});
      }
      if (request.method === "DELETE") { await this.state.storage.delete("room"); const packet=JSON.stringify({type:"room:state",room:null,serverAt:Date.now()}); for (const peer of this.state.getWebSockets()) { try { peer.send(packet); } catch {} } return Response.json({ok:true}); }
      return new Response("Method not allowed",{status:405});
    }
    if (url.pathname !== "/ws" || request.headers.get("Upgrade") !== "websocket") return new Response("Not found", {status:404});
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.state.acceptWebSocket(server);
    const room = await this.state.storage.get("room");
    server.send(JSON.stringify({type:"connected",room:room ?? null,at:Date.now()}));
    return new Response(null,{status:101,webSocket:client} as any);
  }
  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string" || message.length > 65536) return;
    let event: any;
    try { event = JSON.parse(message); } catch { return; }
    if (event?.type === "room:get") {
      const room = await this.state.storage.get("room");
      try { socket.send(JSON.stringify({type:"room:state",room:room ?? null,serverAt:Date.now()})); } catch {}
      return;
    }
    if (!event || !["room:chat","room:ping"].includes(event.type)) return;
    const packet = JSON.stringify({...event,serverAt:Date.now()});
    for (const peer of this.state.getWebSockets()) if (peer !== socket) { try { peer.send(packet); } catch {} }
  }
  async webSocketClose(socket: WebSocket) { try { socket.close(); } catch {} }
  async webSocketError(socket: WebSocket) { try { socket.close(1011,"socket error"); } catch {} }
}
