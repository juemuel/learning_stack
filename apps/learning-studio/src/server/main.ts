import { buildServer } from "./app.js";

const app = buildServer({ logger: true });

const port = Number.parseInt(process.env.LEARNING_STUDIO_PORT ?? "4310", 10);

app.listen({ port: Number.isFinite(port) ? port : 4310, host: "127.0.0.1" }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
