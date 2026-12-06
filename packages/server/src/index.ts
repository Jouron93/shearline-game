import { defineServer, defineRoom } from "colyseus";
import { MatchRoom } from "./MatchRoom.js";
import { ArenaRoom } from "./ArenaRoom.js";

const PORT = Number(process.env.PORT ?? 2567);
const HOST = process.env.HOST ?? "127.0.0.1";

// Rooms are matched by seed: a seeded test tower never swallows clients meant for another, and
// unseeded (lifetime) joins only match other unseeded rooms.
export const server = defineServer({
  rooms: {
    match: defineRoom(MatchRoom).filterBy(["seed"]),
    arena: defineRoom(ArenaRoom).filterBy(["seed"]),
  },
});

server.listen(PORT, HOST).then(() => {
  console.info(`shearline server listening on ${HOST}:${PORT}`);
});
