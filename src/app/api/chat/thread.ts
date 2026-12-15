import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { checkpoints } from "@/lib/agent/checkpoints";

export const storageUnavailable = "Chat memory is unavailable. Check the database configuration and run npm run chat:setup for PostgreSQL.";

export function owner(request: Request) {
  const existing = request.headers.get("cookie")?.match(/(?:^|;\s*)weroad_owner=([a-f0-9]{64})(?:;|$)/)?.[1];
  const secret = existing ?? randomBytes(32).toString("hex");
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (!existing) {
    const secure = new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
    headers.set("Set-Cookie", `weroad_owner=${secret}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`);
  }
  return { secret, headers, existing };
}

export function sameOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const url = new URL(request.url);
  const protocol = request.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
  return origin === protocol + "://" + (request.headers.get("host") ?? url.host);
}

export async function openThread(request: Request, session: unknown, elapsedMs: number, continuation = false) {
  const sessionId = z.uuidv4().safeParse(session).data;
  if (!sessionId) return Response.json({ message: "Invalid chat session." }, { status: 400 });
  const { secret, headers, existing } = owner(request);
  if (!existing && request.method === "DELETE") {
    return Response.json({ message: "The original browser session is missing." }, { status: 403 });
  }
  const id = createHash("sha256").update([process.env.VERCEL_ENV ?? "local", secret, sessionId].join(":")).digest("hex");
  try {
    const store = await checkpoints();
    const release = await store.acquire(id, elapsedMs);
    if (!release) return Response.json({ message: "Another reply is finishing. Please try again." }, { status: 409 });
    if (continuation) {
      try {
        if (!await store.saver.getTuple({ configurable: { thread_id: id } })) {
          await release();
          return Response.json({ message: "This conversation is no longer available. Choose New chat to keep your search and start again." }, { status: 410, headers });
        }
      } catch (error) {
        await release();
        throw error;
      }
    }
    return { sessionId, headers, thread: { id, saver: store.saver }, release };
  } catch {
    return Response.json({ message: storageUnavailable }, { status: 503 });
  }
}
