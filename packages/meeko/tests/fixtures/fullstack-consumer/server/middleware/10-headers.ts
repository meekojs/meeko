import { defineServerMiddleware } from "@meekojs/meeko/server";

// On the same Response: wrapping it in another one would count as the cost of every benchmarked request.
export default defineServerMiddleware(async (_request, next) => {
  const response = await next();
  response.headers.set("x-meeko-fixture-middleware", "active");
  return response;
});
