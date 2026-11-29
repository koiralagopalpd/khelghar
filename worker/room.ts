export class GameRoomHub {
  state: DurableObjectState;
  constructor(state: DurableObjectState) { this.state = state; }
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/ws" || request.headers.get("Upgrade") !== "websocket") return new Response("Not found", {status:404});
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.state.acceptWebSocket(server);
    server.send(JSON.stringify({type:"connected", at:Date.now()}));
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string" || message.length > 65536) return;
    let event: any;
    try { event = JSON.parse(message); } catch { return; }
    if (!event || !["room:state","room:move","room:control","room:chat"].includes(event.type)) return;
    const packet = JSON.stringify({ ...event, serverAt: Date.now() });
    for (const peer of this.state.getWebSockets()) if (peer !== socket) {
      try { peer.send(packet); } catch { /* disconnected peer */ }
    }
  }
  async webSocketClose(socket: WebSocket) { try { socket.close(); } catch {} }
  async webSocketError(socket: WebSocket) { try { socket.close(1011,"socket error"); } catch {} }
}