const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { gzipSync } = require("node:zlib");
const ts = require("typescript");
const publicModel = require("../src/types/publicModel.ts");

(async () => {
	const revision = "a".repeat(64);
	let reads = 0, activeRevision = revision, fail = false;
	const snapshot = { rooms: [{ id: "room", data: gzipSync('[{"id":"panel"}]').toString("base64") }], textures: [{ id: "texture", mime: "image/png", image: Buffer.from("image").toString("base64") }] };
	const modules = {
		"@/types/publicModel": publicModel,
		"@/lib/trialPublicModels": { listTrialModels: async () => [{ id: "123", activeRevision }], readTrialModel: async () => { reads++; if (fail) throw new Error("read failed"); return snapshot; }, roomGeometry: (room) => JSON.parse(require('node:zlib').gunzipSync(Buffer.from(room.data, 'base64'))) },
	};
	const module = { exports: {} };
	runInNewContext(ts.transpileModule(readFileSync("src/app/api/panel/trial-model/route.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module, exports: module.exports, Buffer, Uint8Array, Response, URL, require: (id) => modules[id] || require(id) });
	const get = (query, headers) => module.exports.GET(new Request(`http://localhost/api/panel/trial-model?${query}`, { headers }));
	const query = `id=123&revision=${revision}&v=${publicModel.TRIAL_MODEL_FORMAT}`;
	let response = await get(`${query}&room=room`);
	assert.equal(response.status, 200);
	assert.equal(await response.text(), '[{"id":"panel"}]');
	const etag = response.headers.get("etag");
	assert.ok(etag);
	assert.equal(response.headers.get("cache-control"), "private, max-age=31536000, immutable");
	assert.equal((await get(`id=123&revision=${revision}&room=room&v=5`)).headers.get("cache-control"), "no-store");
	assert.equal((await get(`${query}&room=room`, { "If-None-Match": etag })).status, 304, "unchanged rooms should reuse the browser cache");
	assert.equal((await get(`${query}&room=missing`, { "If-None-Match": etag })).status, 404);
	response = await get(`${query}&texture=texture`);
	assert.equal(response.status, 200);
	assert.equal(await response.text(), "image");
	assert.equal((await get(`${query}&texture=texture`, { "If-None-Match": response.headers.get("etag") })).status, 304);
	assert.equal((await get(`${query}&texture=texture`, { "If-None-Match": etag })).status, 200, "room and texture validators must differ");
	assert.equal(reads, 1, "room and texture requests should reuse the snapshot");
	activeRevision = null;
	assert.equal((await get(`${query}&room=room`, { "If-None-Match": etag })).status, 404, "cached rooms must still be active");
	assert.equal((await get(`${query}&texture=texture`)).status, 404, "cached revisions must still be active");
	activeRevision = "b".repeat(64);
	fail = true;
	await assert.rejects(get(`id=123&revision=${activeRevision}&room=room`), /read failed/);
	fail = false;
	assert.equal((await get(`id=123&revision=${activeRevision}&room=room`)).status, 200, "failed reads can be retried");
	activeRevision = revision;
	assert.equal((await get(`id=123&revision=${"b".repeat(64)}&room=room`)).status, 404);
	assert.equal((await get(`${query}&room=room&texture=texture`)).status, 400);
	assert.equal((await get(`${query}&room=missing`)).status, 404);
	console.log("Public trial location, active revision, room and texture checks passed");
})().catch((error) => { console.error(error); process.exitCode = 1; });
