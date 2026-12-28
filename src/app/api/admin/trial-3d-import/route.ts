import { NextResponse } from "next/server";
import { gunzipSync } from "node:zlib";
import { canImportLby } from "@/lib/db";
import { clickUpToken, getAppSession } from "@/lib/session";
import { parseShareLink } from "../../../../../scripts/import-lby-project.cjs";
import { fetchPublicModel } from "../../../../../scripts/fetchPublicModel.mjs";
import { TRIAL_MODEL_PAGE_SIZE } from "@/types/publicModel";
import {
	activateTrialModel,
	countTrialModels,
	listTrialModels,
	readTrialModel,
	roomGeometry,
	saveTrialModel,
	searchTrialPanels,
} from "@/lib/trialPublicModels";

export const runtime = "nodejs";
export const maxDuration = 300;

async function allowed() {
	const session = await getAppSession();
	return Boolean(
		session && (await clickUpToken()) && (await canImportLby(session.user_id)),
	);
}

export async function GET(request: Request) {
	if (!(await allowed()))
		return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
	const params = new URL(request.url).searchParams;
	const serial = params.get("serial");
	if (serial !== null) {
		if (!serial.trim() || serial.length > 100)
			return new Response(null, { status: 400 });
		const matches = await searchTrialPanels(serial.trim(), true);
		const models = await listTrialModels();
		const results = await Promise.all(
			matches.map(async (item) => {
				const revision = models.find(
					(model) =>
						model.id === item.modelId && model.activeRevision === item.revision,
				)?.activeRevision;
				const snapshot = revision
					? await readTrialModel(item.modelId, revision)
					: null;
				if (
					!snapshot ||
					!snapshot.rooms.some(
						(room) =>
							room.id === item.roomId &&
							room.matches.some(
								(panel) =>
									panel.id === item.panelId && panel.serial === serial.trim(),
							),
					)
				)
					throw new Error("ACTIVE_MODEL_CHANGED_OR_INVALID");
				return {
					...item,
					revision,
					rooms: snapshot.rooms.map(({ id, name }) => ({ id, name })),
				};
			}),
		);
		return NextResponse.json(
			{ results },
			{ headers: { "Cache-Control": "no-store" } },
		);
	}
	const id = params.get("id"),
		revision = params.get("revision");
	if (id || revision) {
		if (
			!id ||
			!/^\d{1,30}$/.test(id) ||
			!revision ||
			!/^[a-f0-9]{64}$/.test(revision)
		)
			return new Response(null, { status: 400 });
		const snapshot = await readTrialModel(id, revision);
		if (!snapshot) return new Response(null, { status: 404 });
		const texture = params.get("texture"),
			room = params.get("room");
		if (texture) {
			const image = snapshot.textures.find((item) => item.id === texture);
			return image
				? new Response(new Uint8Array(Buffer.from(image.image, "base64")), {
						headers: {
							"Content-Type": image.mime,
							"Cache-Control": "no-store",
							"X-Content-Type-Options": "nosniff",
						},
					})
				: new Response(null, { status: 404 });
		}
		if (room) {
			const item = snapshot.rooms.find((item) => item.id === room);
			return item
				? NextResponse.json(roomGeometry(item), {
						headers: { "Cache-Control": "no-store" },
					})
				: new Response(null, { status: 404 });
		}
		return NextResponse.json({
			name: snapshot.name,
			rooms: snapshot.rooms.map(({ id, name }) => ({ id, name })),
		});
	}
	const offset = Number(params.get("offset") ?? 0),
		limit = Number(params.get("limit") ?? TRIAL_MODEL_PAGE_SIZE),
		search = (params.get("search") ?? "").trim();
	if (
		!Number.isSafeInteger(offset) ||
		offset < 0 ||
		!Number.isSafeInteger(limit) ||
		limit < 1 ||
		limit > 100 ||
		search.length > 100
	)
		return new Response(null, { status: 400 });
	const [models, total] = await Promise.all([
		listTrialModels(true, { search, limit, offset }),
		countTrialModels(search),
	]);
	return NextResponse.json(
		{ models, total },
		{ headers: { "Cache-Control": "no-store" } },
	);
}

export async function POST(request: Request) {
	if (!(await allowed()))
		return importAccessDenied();
	if (!request.headers.get("accept")?.includes("application/x-ndjson"))
		return importModel(request, () => {}, request.signal);
	const cancellation = new AbortController();
	const encoder = new TextEncoder();
	const stream = new ReadableStream({
		async start(controller) {
			const send = (value: unknown) => {
				if (!cancellation.signal.aborted && !request.signal.aborted)
					controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
			};
			try {
				const result = await importModel(
					request,
					(stage) => send({ stage }),
					AbortSignal.any([request.signal, cancellation.signal]),
				);
				send(await result.json());
			} finally {
				if (!cancellation.signal.aborted) controller.close();
			}
		},
		cancel() {
			cancellation.abort();
		},
	});
	return new Response(stream, {
		headers: {
			"Content-Type": "application/x-ndjson",
			"Cache-Control": "no-store, no-transform",
			"X-Accel-Buffering": "no",
		},
	});
}

function importAccessDenied() {
	return NextResponse.json(
		{
			error:
				"Akses import tidak tersedia. Masuk kembali dan hubungi admin jika akses import masih ditolak.",
		},
		{ status: 403 },
	);
}

async function importModel(
	request: Request,
	progress: (stage: string) => void,
	signal: AbortSignal,
) {
	let stage = "link";
	const downloadTimeout = AbortSignal.timeout(240000);
	try {
		if (Number(request.headers.get("content-length")) > 24576)
			throw new Error("Request too large");
		const raw = await request.text();
		if (Buffer.byteLength(raw) > 24576) throw new Error("Request too large");
		const body = JSON.parse(raw);
		if (typeof body?.url !== "string" || body.url.length > 20000)
			throw new Error("Invalid link");
		const source = parseShareLink(body.url);
		const { rooms, textures } = await fetchPublicModel(
			source,
			AbortSignal.any([signal, downloadTimeout]),
			() => false,
			(nextStage) => {
				if (!nextStage) return;
				stage = nextStage;
				progress(stage);
			},
		);
		stage = "validation";
		const textureIds = new Set(
			textures.map((texture: { id: string }) => texture.id),
		);
		const referencedTextures = new Set(
			rooms.flatMap((room: { data: Buffer }) =>
				JSON.parse(
					gunzipSync(room.data, { maxOutputLength: 64 * 1024 * 1024 }).toString(
						"utf8",
					),
				)
					.map((part: { texture?: string }) => part.texture)
					.filter(Boolean),
			),
		);
		if (
			!rooms.some((room: { matches: { serial: string }[] }) =>
				room.matches.some((panel) => panel.serial),
			)
		)
			throw new Error("NO_PANEL_SERIAL");
		if ([...referencedTextures].some((id) => !textureIds.has(String(id))))
			throw new Error("INCOMPLETE_MODEL");
		if (!(await allowed()))
			return importAccessDenied();
		signal.throwIfAborted();
		stage = "saving";
		progress(stage);
		const result = await saveTrialModel(
			source.orderId,
			source.name,
			rooms,
			textures,
			true,
		);
		return NextResponse.json({
			ok: true,
			id: source.orderId,
			name: source.name,
			...result,
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : "";
		const fail = (status: number, error: string) =>
			NextResponse.json({ error }, { status });
		if (message === "Request too large")
			return fail(413, "Link terlalu panjang. Salin satu link share langsung dari LBY dan tempel tanpa teks tambahan.");
		if (message === "Share link expired")
			return fail(400, "Link share LBY sudah kedaluwarsa. Buat atau minta link share baru, lalu tempel link tersebut.");
		if (stage === "link")
			return fail(400, "Link share LBY tidak valid. Salin link share lengkap dari menu Bagikan di LBY, termasuk bagian setelah tanda #.");
		if (downloadTimeout.aborted && stage !== "saving")
			return fail(504, "Pengambilan data dari LBY melewati batas waktu. Pastikan model bisa dibuka dari link share di LBY, lalu coba import kembali.");
		if (message === "NO_PANEL_SERIAL")
			return fail(422, "Serial panel belum tersedia untuk model ini. Lengkapi serial panel di LBY, lalu coba import kembali.");
		if (message === "MODEL_TOO_LARGE" || message === "Response too large")
			return fail(413, "Data model melebihi batas ukuran import Ver2. Minta drafter menyiapkan model yang lebih ringan, lalu gunakan link share model tersebut.");
		const missingPanels = /^MISSING_RENDER_MAPPING:(\d+)$/.exec(message)?.[1];
		if (missingPanels)
			return fail(422, `${missingPanels} serial tidak memiliki panel 3D. Cocokkan serial tersebut dengan panel pada model di LBY, lalu bagikan dan import ulang model.`);
		if (
			message === "DUPLICATE_SERIAL_MAPPING" ||
			message === "DUPLICATE_RENDER_MAPPING" ||
			message === "DUPLICATE_MODEL_ID"
		)
			return fail(422, "Data ruang, serial, atau panel 3D terduplikasi. Minta drafter memperbaiki data model di LBY, lalu bagikan dan import ulang model.");
		if (message === "INCOMPLETE_MODEL")
			return fail(422, "Tekstur yang dipakai model tidak lengkap. Pastikan semua tekstur tersedia di LBY, lalu bagikan dan import ulang model.");
		if (message === "Unsupported or oversized texture")
			return fail(422, "Ada tekstur yang formatnya tidak didukung atau lebih dari 8 MiB. Gunakan PNG, JPEG, atau WebP dengan ukuran maksimal 8 MiB per tekstur.");
		if (message === "Invalid panel mapping")
			return fail(422, "Data serial panel tidak cocok dengan model 3D. Periksa serial dan pasangan panelnya di LBY sebelum import ulang.");
		switch (stage) {
			case "downloading":
				return fail(502, "Model 3D gagal diunduh dari LBY. Buka link share di LBY. Jika model tidak terbuka, minta link baru. Jika terbuka, coba import lagi.");
			case "panels":
				return fail(502, "Daftar panel gagal diambil dari LBY. Pastikan daftar panel tersedia di LBY, lalu coba lagi.");
			case "rooms":
				return fail(422, "Data ruang atau geometri panel tidak bisa diproses. Minta drafter memeriksa model 3D di LBY, lalu bagikan dan import ulang model.");
			case "textures":
				return fail(502, "Tekstur gagal diunduh dari LBY. Pastikan tekstur tampil di model LBY, lalu coba import kembali.");
			case "saving":
				return fail(500, "Penyimpanan versi belum bisa dikonfirmasi. Muat ulang daftar model sebelum mencoba lagi. Hubungi admin jika masalah berulang.");
			default:
				return fail(500, "Pemeriksaan akhir model gagal. Coba import kembali dan hubungi admin jika masalah berulang.");
		}
	}
}

export async function PATCH(request: Request) {
	if (!(await allowed()))
		return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
	try {
		if (Number(request.headers.get("content-length")) > 2048)
			return NextResponse.json(
				{ error: "Permintaan terlalu besar." },
				{ status: 413 },
			);
		const raw = await request.text();
		if (Buffer.byteLength(raw) > 2048)
			return NextResponse.json(
				{ error: "Permintaan terlalu besar." },
				{ status: 413 },
			);
		const body = JSON.parse(raw);
		if (
			typeof body.id !== "string" ||
			!/^\d{1,30}$/.test(body.id) ||
			!(
				body.revision === null ||
				(typeof body.revision === "string" &&
					/^[a-f0-9]{64}$/.test(body.revision))
			) ||
			!(
				body.expected === null ||
				(typeof body.expected === "string" &&
					/^[a-f0-9]{64}$/.test(body.expected))
			)
		)
			return NextResponse.json(
				{ error: "Permintaan tidak valid." },
				{ status: 400 },
			);
		if (
			body.revision !== null &&
			!(await readTrialModel(body.id, body.revision))
		)
			return NextResponse.json(
				{ error: "Versi tidak ditemukan." },
				{ status: 404 },
			);
		if (!(await activateTrialModel(body.id, body.revision, body.expected)))
			return NextResponse.json(
				{ error: "Versi aktif berubah. Muat ulang halaman." },
				{ status: 409 },
			);
		return NextResponse.json({ ok: true });
	} catch (error) {
		if (
			error instanceof Error &&
			error.message === "SERIAL_COVERAGE_UNVERIFIED"
		)
			return NextResponse.json(
				{
					error:
						"Mapping serial versi ini belum diverifikasi. Import ulang model sebelum aktivasi.",
				},
				{ status: 422 },
			);
		return NextResponse.json({ error: "Aktivasi gagal." }, { status: 500 });
	}
}
