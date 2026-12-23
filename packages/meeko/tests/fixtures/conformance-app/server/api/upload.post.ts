import { defineApiRoute } from "@meekojs/meeko/server";
import { upload } from "../../shared/schemas";

export default defineApiRoute({
  body: upload,
  contentType: "response",
  form: { files: { note: { accept: ["text/plain"] } } },
  handler: ({ body }) => Response.json({ files: body.note ? [body.note.name] : [] }),
});
