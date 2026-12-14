import { handle } from "../_shared/handler.ts";
Deno.serve((request) => handle(request, "comment-action"));
