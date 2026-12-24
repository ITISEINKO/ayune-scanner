const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { gzipSync } = require("node:zlib");
const ts = require("typescript");

(async () => {
	const revision = "a".repeat(64);
	let active = revision,
		allowed = true,
		verified = true;
	let linkError, saveError;
	let fetchFailure = { stage: "panels", message: "NO_PANEL_SERIAL" };
	const modules = {
		"next/server": {
			NextResponse: { json: (body, init) => Response.json(body, init) },
		},
		"@/lib/db": { canImportLby: async () => allowed },
		"@/lib/session": {
			getAppSession: async () => ({ user_id: "user" }),
			clickUpToken: async () => "token",
		},
		"@/types/publicModel": { TRIAL_MODEL_PAGE_SIZE: 20 },
		"../../../../../scripts/import-lby-project.cjs": {
			parseShareLink: () => {
				if (linkError) throw new Error(linkError);
				return { orderId: "123", name: "Example" };
			},
		},
		"../../../../../scripts/fetchPublicModel.mjs": {
			fetchPublicModel: async (_source, _signal, _hasTexture, progress) => {
				if (fetchFailure) {
					progress(fetchFailure.stage);
					throw new Error(fetchFailure.message);
				}
				return {
					rooms: [{ data: gzipSync("[]"), matches: [{ serial: "1" }] }],
					textures: [],
				};
			},
		},
		"@/lib/trialPublicModels": {
			saveTrialModel: async () => {
				if (saveError) throw new Error(saveError);
				return { revision, created: true };
			},
			readTrialModel: async () => ({}),
			activateTrialModel: async (_id, next, expected) => {
				if (next && !verified) throw new Error("SERIAL_COVERAGE_UNVERIFIED");
				if (expected !== active) return false;
				active = next;
				return true;
			},
		},
	};
	const moduleResult = { exports: {} };
	runInNewContext(
		ts.transpileModule(
			readFileSync("src/app/api/admin/trial-3d-import/route.ts", "utf8"),
			{
				compilerOptions: {
					module: ts.ModuleKind.CommonJS,
					target: ts.ScriptTarget.ES2020,
				},
			},
		).outputText,
		{
			module: moduleResult,
			exports: moduleResult.exports,
			Buffer,
			Error,
			Response,
			URL,
			AbortSignal,
			AbortController,
			ReadableStream,
			TextEncoder,
			require: (id) => modules[id] || require(id),
		},
	);
	const patch = (body) =>
		moduleResult.exports.PATCH(
			new Request("http://localhost/api/admin/trial-3d-import", {
				method: "PATCH",
				body: JSON.stringify(body),
			}),
		);
	const post = (accept = "application/json") =>
		moduleResult.exports.POST(
			new Request("http://localhost/api/admin/trial-3d-import", {
				method: "POST",
				headers: { accept },
				body: JSON.stringify({ url: "example" }),
			}),
		);
	const noSerial = await post();
	assert.equal(noSerial.status, 422);
	assert.match((await noSerial.json()).error, /Serial panel belum tersedia/);
	linkError = "Share link expired";
	const expired = await post();
	assert.equal(expired.status, 400);
	assert.match((await expired.json()).error, /kedaluwarsa.*link share baru/);
	linkError = "Missing or duplicate share token";
	assert.match(
		(await (await post()).json()).error,
		/tidak valid.*link share lengkap/,
	);
	linkError = undefined;
	fetchFailure = { stage: "rooms", message: "MISSING_RENDER_MAPPING:3" };
	const stream = await post("application/x-ndjson");
	const [progress, failure] = (await stream.text())
		.trim()
		.split("\n")
		.map(JSON.parse);
	assert.deepEqual(progress, { stage: "rooms" });
	assert.match(failure.error, /3 serial.*Cocokkan/);
	fetchFailure = { stage: "textures", message: "private vendor error" };
	const textures = await post();
	assert.equal(textures.status, 502);
	assert.match(
		(await textures.json()).error,
		/^Tekstur gagal diunduh.*model LBY/,
	);
	fetchFailure = undefined;
	saveError = "private storage error";
	const storage = await post();
	assert.equal(storage.status, 500);
	assert.match((await storage.json()).error, /^Penyimpanan versi.*Muat ulang/);
	saveError = undefined;
	assert.equal((await (await post()).json()).ok, true);
	assert.equal(active, revision);
	assert.equal(
		(await patch({ id: "123", revision: null, expected: "b".repeat(64) }))
			.status,
		409,
	);
	assert.equal(active, revision);
	assert.equal(
		(await patch({ id: "123", revision: null, expected: revision })).status,
		200,
	);
	assert.equal(active, null);
	verified = false;
	assert.equal(
		(await patch({ id: "123", revision, expected: null })).status,
		422,
	);
	assert.equal(active, null);
	verified = true;
	assert.equal(
		(await patch({ id: "123", revision, expected: null })).status,
		200,
	);
	allowed = false;
	assert.equal(
		(await patch({ id: "123", revision: null, expected: revision })).status,
		403,
	);
	assert.equal(active, revision);
	console.log(
		"Trial import and activation API: actionable errors, streamed result, success, and activation guards passed",
	);
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
