import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";

export function toNodeListener(handler: (request: Request) => Promise<Response>) {
  return async function listener(request: IncomingMessage, response: ServerResponse) {
    const host = request.headers.host ?? "localhost";
    const url = `http://${host}${request.url ?? "/"}`;
    const body = request.method === "GET" || request.method === "HEAD" ? undefined : Readable.toWeb(request) as ReadableStream;
    const fetchRequest = new Request(url, { method: request.method, headers: request.headers as HeadersInit, body, duplex: "half" } as RequestInit);
    const fetchResponse = await handler(fetchRequest);
    response.statusCode = fetchResponse.status;
    fetchResponse.headers.forEach((value, key) => response.setHeader(key, value));
    if (fetchResponse.body) {
      for await (const chunk of fetchResponse.body) response.write(chunk);
    }
    response.end();
  };
}
