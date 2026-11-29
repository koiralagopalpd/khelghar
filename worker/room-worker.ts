import { GameRoomHub } from "./room";
export { GameRoomHub };

interface Env { GAME_ROOMS: DurableObjectNamespace; }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const id = env.GAME_ROOMS.idFromName(url.pathname.replace(/^\/+/, "") || "default");
    return env.GAME_ROOMS.get(id).fetch(request);
  },
};
