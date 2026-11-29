import { GameRoomHub } from "./room";
export { GameRoomHub };

export default {
  async fetch(_request: Request): Promise<Response> {
    return new Response("Not found", { status: 404 });
  },
};
