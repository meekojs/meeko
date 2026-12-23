import { defineSocketChannel } from "@meekojs/meeko/server";
import { text } from "../../shared/schemas";

// Tells the `room` channel's room of the same name when each connection opens and closes.
export default defineSocketChannel({
  clientToServer: { say: text },
  serverToClient: { said: text },
  onOpen: ({ roomId, connectionId }) => socket.room.broadcast(roomId ?? "", "said", { text: `open ${connectionId}` }),
  onClose: ({ roomId, connectionId }) => socket.room.broadcast(roomId ?? "", "said", { text: `close ${connectionId}` }),
  handlers: { say: ({ payload, emit }) => emit("said", payload) },
});
