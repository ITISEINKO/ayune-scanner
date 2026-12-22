import { createHash } from "node:crypto";
import {
	listTrialModels,
	readTrialModel,
	roomGeometry,
} from "@/lib/trialPublicModels";

export const runtime = "nodejs";

let cached:
	| { key: string; snapshot: ReturnType<typeof readTrialModel> }
	| undefined;

export async function GET(request: Request) {
	const params = new URL(request.url).searchParams;
	const id = params.get("id"),
		revision = params.get("revision"),
		room = params.get("room"),
		texture = params.get("texture");
	if (
		!id ||
		!/^\d{1,30}$/.test(id) ||
		!revision ||
		!/^[a-f0-9]{64}$/.test(revision) ||
		Boolean(room) === Boolean(texture)
	)
		return new Response(null, { status: 400 });
	if (
		!(await listTrialModels()).some(
			(model) => model.id === id && model.activeRevision === revision,
		)
	)
		return new Response(null, { status: 404 });
	const etag = `"${createHash("sha256")
		.update(JSON.stringify([id, revision, room, texture, 3]))
		.digest("hex")}"`;
	const headers = {
		"Cache-Control": "private, no-cache",
		ETag: etag,
		"X-Content-Type-Options": "nosniff",
	};
	// Only a 200 for this exact URL hands out the ETag, so a match proves the item exists: answer before loading the snapshot.
	if (request.headers.get("if-none-match") === etag)
		return new Response(null, { status: 304, headers });
	const key = `${id}:${revision}`;
	if (cached?.key !== key) {
		const entry = { key, snapshot: readTrialModel(id, revision) };
		cached = entry;
		entry.snapshot.catch(() => {
			if (cached === entry) cached = undefined;
		});
	}
	const snapshot = await cached.snapshot;
	if (!snapshot) return new Response(null, { status: 404 });
	if (room) {
		const item = snapshot.rooms.find((entry) => entry.id === room);
		return item
			? Response.json(roomGeometry(item), { headers })
			: new Response(null, { status: 404 });
	}
	const item = snapshot.textures.find((entry) => entry.id === texture);
	return item
		? new Response(new Uint8Array(Buffer.from(item.image, "base64")), {
				headers: { ...headers, "Content-Type": item.mime },
			})
		: new Response(null, { status: 404 });
}
