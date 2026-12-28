import "server-only";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import type { PublicRoomGeometry, TrialPublicModel } from "@/types/publicModel";

// Trial tables are deliberately separate from the live ppic_public_* tables.
let schema: Promise<unknown> | undefined;
export function ensureTrialSchema() {
	return (schema ??= db
		.batch(
			[
				"CREATE TABLE IF NOT EXISTS ppic_trial_model (id TEXT PRIMARY KEY, name TEXT NOT NULL, active_revision TEXT)",
				"CREATE TABLE IF NOT EXISTS ppic_trial_revision (model_id TEXT NOT NULL, revision TEXT NOT NULL, version_number INTEGER NOT NULL, imported_at TEXT NOT NULL, snapshot BLOB NOT NULL, PRIMARY KEY (model_id, revision), UNIQUE (model_id, version_number))",
				"CREATE TABLE IF NOT EXISTS ppic_trial_revision_chunk (model_id TEXT NOT NULL, revision TEXT NOT NULL, chunk_number INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (model_id, revision, chunk_number))",
				"CREATE TABLE IF NOT EXISTS ppic_trial_panel_search (model_id TEXT NOT NULL, revision TEXT NOT NULL, room_id TEXT NOT NULL, panel_id TEXT NOT NULL, serial TEXT NOT NULL, number TEXT NOT NULL, PRIMARY KEY (model_id, revision, room_id, panel_id))",
				"CREATE INDEX IF NOT EXISTS ppic_trial_serial ON ppic_trial_panel_search (serial)",
				"CREATE INDEX IF NOT EXISTS ppic_trial_number ON ppic_trial_panel_search (number)",
			],
			"write",
		)
		.catch((error) => {
			schema = undefined;
			throw error;
		}));
}

const TRIAL_MODEL_NAME_FILTER = "instr(lower(name), lower(?)) > 0";

export async function countTrialModels(search: string) {
	await ensureTrialSchema();
	const result = await db.execute({
		sql: `SELECT count(*) AS total FROM ppic_trial_model WHERE ${TRIAL_MODEL_NAME_FILTER}`,
		args: [search],
	});
	return Number(result.rows[0].total);
}

export async function listTrialModels(
	includeStats = false,
	page?: { search: string; limit: number; offset: number },
) {
	await ensureTrialSchema();
	const result = await db.execute({
		sql: `SELECT m.id, m.name, m.active_revision, r.revision, r.version_number, r.imported_at${
			includeStats
				? `,
		(SELECT count(*) FROM ppic_trial_panel_search p WHERE p.model_id = r.model_id AND p.revision = r.revision) AS panel_count,
		(SELECT count(DISTINCT p.room_id) FROM ppic_trial_panel_search p WHERE p.model_id = r.model_id AND p.revision = r.revision) AS group_count`
				: ""
		}
		FROM ${
			page
				? `(SELECT * FROM ppic_trial_model WHERE ${TRIAL_MODEL_NAME_FILTER} ORDER BY name, id LIMIT ? OFFSET ?)`
				: "ppic_trial_model"
		} m LEFT JOIN ppic_trial_revision r ON r.model_id = m.id ORDER BY m.name, m.id, r.version_number DESC`,
		args: page ? [page.search, page.limit, page.offset] : [],
	});
	const models = new Map<string, TrialPublicModel>();
	for (const row of result.rows) {
		const id = String(row.id);
		if (!models.has(id))
			models.set(id, {
				id,
				name: String(row.name),
				activeRevision: row.active_revision
					? String(row.active_revision)
					: null,
				versions: [],
			});
		if (row.revision)
			models
				.get(id)!
				.versions.push({
					revision: String(row.revision),
					number: Number(row.version_number),
					importedAt: String(row.imported_at),
					...(includeStats
						? {
								panelCount: Number(row.panel_count),
								groupCount: Number(row.group_count),
							}
						: {}),
				});
	}
	return [...models.values()];
}

export async function saveTrialModel(
	id: string,
	name: string,
	rooms: {
		id: string;
		name: string;
		data: Buffer;
		matches: { id: string; serial: string; number: string }[];
		hardware?: Record<string, unknown>[];
	}[],
	textures: { id: string; mime: string; image: Buffer }[],
	serialCoverageValidated = false,
) {
	await ensureTrialSchema();
	if (
		new Set(rooms.map((room) => room.id)).size !== rooms.length ||
		rooms.some(
			(room) =>
				new Set(room.matches.map((panel) => panel.id)).size !==
				room.matches.length,
		)
	)
		throw new Error("DUPLICATE_MODEL_ID");
	const payload = JSON.stringify({
		name,
		serialCoverageValidated,
		rooms: rooms
			.map((room) => ({
				...room,
				data: room.data.toString("base64"),
				matches: [...room.matches].sort((a, b) => a.id.localeCompare(b.id)),
			}))
			.sort((a, b) => a.id.localeCompare(b.id)),
		textures: textures
			.map((texture) => ({
				...texture,
				image: texture.image.toString("base64"),
			}))
			.sort((a, b) => a.id.localeCompare(b.id)),
	});
	const revision = createHash("sha256").update(payload).digest("hex");
	if (Buffer.byteLength(payload) > 64 * 1024 * 1024)
		throw new Error("MODEL_TOO_LARGE");
	const compressed = gzipSync(payload);
	const chunks: Buffer[] = [];
	if (compressed.length > 1024 * 1024)
		for (let offset = 0; offset < compressed.length; offset += 512 * 1024)
			chunks.push(compressed.subarray(offset, offset + 512 * 1024));
	const result = await db.batch(
		[
			{
				sql: "INSERT OR IGNORE INTO ppic_trial_model (id, name) VALUES (?, ?)",
				args: [id, name],
			},
			{
				sql: "INSERT OR IGNORE INTO ppic_trial_revision (model_id, revision, version_number, imported_at, snapshot) SELECT ?, ?, COALESCE(MAX(version_number), 0) + 1, ?, ? FROM ppic_trial_revision WHERE model_id = ?",
				args: [
					id,
					revision,
					new Date().toISOString(),
					chunks.length ? Buffer.alloc(0) : compressed,
					id,
				],
			},
			...chunks.map((chunk, index) => ({
				sql: "INSERT OR IGNORE INTO ppic_trial_revision_chunk (model_id, revision, chunk_number, data) VALUES (?, ?, ?, ?)",
				args: [id, revision, index, chunk],
			})),
			...rooms.flatMap((room) =>
				room.matches.map((panel) => ({
					sql: "INSERT OR IGNORE INTO ppic_trial_panel_search (model_id, revision, room_id, panel_id, serial, number) VALUES (?, ?, ?, ?, ?, ?)",
					args: [id, revision, room.id, panel.id, panel.serial, panel.number],
				})),
			),
		],
		"write",
	);
	return { revision, created: result[1].rowsAffected > 0 };
}

export async function searchTrialPanels(code: string, serialOnly = false) {
	await ensureTrialSchema();
	if (!code || code.length > 100) return [];
	const result = await db.execute({
		sql: "SELECT p.model_id, p.revision, p.room_id, p.panel_id, p.serial, p.number, m.name FROM ppic_trial_panel_search p JOIN ppic_trial_model m ON m.id = p.model_id AND m.active_revision = p.revision WHERE p.serial = ? OR (p.number = ? AND ? = 0) ORDER BY m.name LIMIT 100",
		args: [code, code, Number(serialOnly)],
	});
	return result.rows.map((row) => ({
		modelId: String(row.model_id),
		revision: String(row.revision),
		roomId: String(row.room_id),
		panelId: String(row.panel_id),
		serial: String(row.serial),
		number: String(row.number),
		name: String(row.name),
	}));
}

export async function readTrialModel(id: string, revision: string) {
	await ensureTrialSchema();
	const result = await db.execute({
		sql: "SELECT snapshot FROM ppic_trial_revision WHERE model_id = ? AND revision = ?",
		args: [id, revision],
	});
	if (!result.rows.length) return null;
	let compressed = Buffer.from(result.rows[0].snapshot as ArrayBuffer);
	if (!compressed.length) {
		const chunks = await db.execute({
			sql: "SELECT chunk_number, data FROM ppic_trial_revision_chunk WHERE model_id = ? AND revision = ? ORDER BY chunk_number",
			args: [id, revision],
		});
		if (
			!chunks.rows.length ||
			chunks.rows.some((chunk, index) => Number(chunk.chunk_number) !== index)
		)
			throw new Error("MISSING_CHUNK");
		compressed = Buffer.concat(
			chunks.rows.map((chunk) => Buffer.from(chunk.data as ArrayBuffer)),
		);
	}
	const payload = gunzipSync(compressed, {
		maxOutputLength: 64 * 1024 * 1024,
	}).toString("utf8");
	if (createHash("sha256").update(payload).digest("hex") !== revision)
		throw new Error("CHECKSUM_MISMATCH");
	return JSON.parse(payload) as {
		name: string;
		serialCoverageValidated?: boolean;
		rooms: {
			id: string;
			name: string;
			data: string;
			matches: { id: string; serial: string; number: string }[];
			hardware?: Record<string, unknown>[];
		}[];
		textures: { id: string; mime: string; image: string }[];
	};
}

// The revision is the snapshot's content hash, so the room index never goes stale.
// Pages use this instead of loading the whole snapshot (geometry + textures) for room names.
// Names only: with every room's panel list the entry could pass the 2 MB data-cache limit and never be stored.
export const readTrialRooms = unstable_cache(
	async (id: string, revision: string) => {
		const snapshot = await readTrialModel(id, revision);
		// Thrown, not returned: a cached null would outlive a later import of this revision.
		if (!snapshot) throw new Error("REVISION_NOT_FOUND");
		return snapshot.rooms.map(({ id, name }) => ({ id, name }));
	},
	["trial-model-room-names"],
	{ revalidate: false },
);

// Changing what this returns? Bump TRIAL_MODEL_FORMAT in src/types/publicModel.ts: browsers cache the result for a year.
export function roomGeometry(room: {
	data: string;
	matches?: { id: string; serial: string }[];
	hardware?: Record<string, unknown>[];
}) {
	const parts = JSON.parse(
		gunzipSync(Buffer.from(room.data, "base64"), {
			maxOutputLength: 64 * 1024 * 1024,
		}).toString("utf8"),
	) as PublicRoomGeometry;
	const byId = new Map(parts.map((part) => [part.id, part]));
	for (const match of room.matches ?? []) {
		const part = byId.get(match.id);
		if (part && match.serial) part.serial = match.serial;
	}
	const minifixIds = new Set(
		room.hardware?.flatMap((hardware) =>
			hardware.className === "BasePlankHardwareModel" &&
			typeof hardware.id === "string" &&
			(hardware.code === "SHY001" ||
				(typeof hardware.name === "string" && /minifix/i.test(hardware.name)))
				? [hardware.id]
				: [],
		),
	);
	for (const hole of room.hardware ?? []) {
		const matrix = hole.instanceMatrix;
		const part =
			typeof hole.plankId === "string" ? byId.get(hole.plankId) : undefined;
		if (
			hole.className !== "BasePlankHardwareHoleModel" ||
			!part ||
			!Array.isArray(matrix) ||
			matrix.length !== 16 ||
			!matrix.every(Number.isFinite)
		)
			continue;
		(part.holeMatrices ??= []).push(matrix);
		const hardwareId = hole.plankHardwareModelId;
		const isMinifix =
			(typeof hardwareId === "string" && minifixIds.has(hardwareId)) ||
			(typeof hole.name === "string" && /minifix/i.test(hole.name));
		if (!isMinifix) continue;
		// The world matrix encodes the radius in its X column and the drill direction in Z.
		const radius = Math.hypot(matrix[0], matrix[1], matrix[2]);
		const depth = Math.hypot(matrix[8], matrix[9], matrix[10]);
		if (
			matrix[3] !== 0 || matrix[7] !== 0 || matrix[11] !== 0 || matrix[15] !== 1 ||
			!Number.isFinite(radius) || radius === 0 || !Number.isFinite(depth) || depth === 0
		)
			continue;
		(part.minifix ??= []).push([
			matrix[12], matrix[13], matrix[14], matrix[8], matrix[9], matrix[10], radius,
		]);
	}
	return parts;
}

export async function activateTrialModel(
	id: string,
	revision: string | null,
	expected: string | null,
) {
	await ensureTrialSchema();
	if (revision === null) {
		const result = await db.execute({
			sql: "UPDATE ppic_trial_model SET active_revision = NULL WHERE id = ? AND active_revision IS ?",
			args: [id, expected],
		});
		return result.rowsAffected === 1;
	}
	const snapshot = await readTrialModel(id, revision);
	if (!snapshot) return false;
	if (!snapshot.serialCoverageValidated)
		throw new Error("SERIAL_COVERAGE_UNVERIFIED");
	const result = await db.execute({
		sql: "UPDATE ppic_trial_model SET active_revision = ?, name = ? WHERE id = ? AND active_revision IS ? AND EXISTS (SELECT 1 FROM ppic_trial_revision WHERE model_id = ? AND revision = ?)",
		args: [revision, snapshot.name, id, expected, id, revision],
	});
	return result.rowsAffected === 1;
}
