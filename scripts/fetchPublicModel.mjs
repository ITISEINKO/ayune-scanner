import assert from "node:assert/strict";
import { gzipSync, gunzipSync } from "node:zlib";
import * as THREE from "three";
import importLbyProject from "./import-lby-project.cjs";
import panelGeometry from "./lby-panel-geometry.cjs";

const { unzipModel } = importLbyProject;
const { isHinge } = panelGeometry;

function worldMatrix(model, models) {
	const world = new THREE.Matrix4();
	const seen = new Set();
	let item = model;
	while (item) {
		if (seen.has(item.id) || !['position', 'quaternion', 'scale'].every((key) => Array.isArray(item[key]) && item[key].length === (key === 'quaternion' ? 4 : 3) && item[key].every(Number.isFinite)) || item.scale.some((value) => value === 0) || Math.hypot(...item.quaternion) < 1e-8) return null;
		seen.add(item.id);
		world.premultiply(new THREE.Matrix4().compose(new THREE.Vector3().fromArray(item.position), new THREE.Quaternion().fromArray(item.quaternion).normalize(), new THREE.Vector3().fromArray(item.scale)));
		if (item.parentId && !models.has(item.parentId)) return null;
		item = item.parentId ? models.get(item.parentId) : null;
	}
	return world;
}

function doorMotion(model, models, opening, hinges = []) {
	if (!model || !opening) return null;
	const world = worldMatrix(model, models);
	if (!world) return null;
	// shortcut: only correct axis-aligned X mirrors without hinge anchors; use verified hinge data for rotated mirrors.
	if (!hinges.length && world.determinant() < 0 && new THREE.Vector3(1, 0, 0).transformDirection(world).x < -0.999999 && (opening === 'left' || opening === 'right')) opening = opening === 'left' ? 'right' : 'left';
	const horizontal = opening === 'left' || opening === 'right';
	const width = horizontal ? model.sizeX : model.sizeZ;
	let mountDepth = 0;
	if (hinges.length) {
		const inverse = world.clone().invert();
		const mounts = hinges.map((hinge) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(hinge.matrix)).applyMatrix4(inverse));
		const coordinate = horizontal ? 'x' : 'z';
		if (Number.isFinite(width) && width > 0) {
			const atStart = mounts.every((mount) => Math.abs(mount[coordinate]) <= width * 0.25);
			const atEnd = mounts.every((mount) => Math.abs(mount[coordinate] - width) <= width * 0.25);
			if (atStart || atEnd) {
				opening = horizontal ? (atStart ? 'left' : 'right') : (atStart ? 'bottom' : 'up');
				// shortcut: mounting origins approximate the hinge plane; use joint data when available.
				mountDepth = mounts.reduce((sum, mount) => sum + mount.y, 0) / mounts.length;
			}
		}
	}
	const dimension = opening === 'right' || opening === 'up' ? width : 0;
	if (!Number.isFinite(dimension) || dimension < 0) return null;
	const localPivot = new THREE.Vector3(opening === 'right' ? dimension : 0, mountDepth, opening === 'up' ? dimension : 0);
	const pivot = localPivot.applyMatrix4(world);
	const axis = new THREE.Vector3(opening === 'up' || opening === 'bottom' ? 1 : 0, 0, opening === 'left' || opening === 'right' ? 1 : 0).applyMatrix3(new THREE.Matrix3().getNormalMatrix(world)).multiplyScalar(Math.sign(world.determinant())).normalize();
	return { pivot: pivot.toArray(), axis: axis.toArray(), opening };
}

async function read(url, signal) {
	const response = await fetch(url, { signal, redirect: 'error' });
	assert(response.ok, `HTTP ${response.status}`);
	const chunks = []; let size = 0;
	for await (const chunk of response.body) { size += chunk.length; assert(size <= 64 * 1024 * 1024, 'Response too large'); chunks.push(chunk); }
	return Buffer.concat(chunks);
}

function prepare(model, orderId, panels = []) {
	assert(String(model.value?.orderId) === orderId && !model.value._V_ && Array.isArray(model.value.docs), 'Unsupported or mismatched model');
	const serials = new Map();
	const panelRecords = new Map();
	const seenSerials = new Set();
	for (const panel of panels) {
		assert(String(panel.orderId) === orderId && typeof panel.laberNumber === 'string' && panel.laberNumber.trim() && typeof panel.splitId === 'string' && panel.splitId && !serials.has(panel.splitId), 'Invalid panel mapping');
		const serial = panel.laberNumber.trim();
		assert(!seenSerials.has(serial), 'DUPLICATE_SERIAL_MAPPING');
		seenSerials.add(serial);
		serials.set(panel.splitId, serial);
		panelRecords.set(panel.splitId, panel);
	}
	const matched = new Set();
	const rooms = model.value.docs.flatMap((doc) => {
		assert(typeof doc.houseId === 'string' && doc.houseId && Array.isArray(doc.renderModels), 'Invalid room');
		const models = new Map((doc.models || []).map((item) => [item.id, item]));
		const hingeMeshes = new Map((doc.renderHoleModels || []).map((mesh) => [mesh.geometryType, mesh.geometry]));
		const doorBounds = new Map();
		for (const { modelId, geometry } of doc.renderModels) {
			if (!['left', 'right', 'up', 'bottom'].includes(models.get(modelId)?.doorOpenType) || !Array.isArray(geometry?.position)) continue;
			const box = new THREE.Box3();
			for (let i = 0; i + 2 < geometry.position.length; i += 3) box.expandByPoint(new THREE.Vector3(...geometry.position.slice(i, i + 3)));
			if (!box.isEmpty()) doorBounds.set(modelId, box);
		}
		const hingesByDoor = new Map();
		let unresolvedHinges = false;
		for (const hinge of (doc.models || []).filter(isHinge)) {
			const matrix = hinge.instanceMatrix;
			if (!Array.isArray(matrix) || matrix.length !== 16 || !matrix.every(Number.isFinite)) { unresolvedHinges = true; continue; }
			const point = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(matrix));
			// shortcut: 50 mm proximity and 1 mm separation are heuristics; replace with validated vendor mounting links.
			const nearby = [...doorBounds].map(([id, box]) => ({ id, distance: box.distanceToPoint(point) })).filter(({ distance }) => distance <= 50).sort((a, b) => a.distance - b.distance);
			const door = nearby.length && (!nearby[1] || nearby[1].distance - nearby[0].distance > 1) ? nearby[0].id : undefined;
			if (!door) { unresolvedHinges = true; continue; }
			if (!hingesByDoor.has(door)) hingesByDoor.set(door, []);
			hingesByDoor.get(door).push(hinge);
		}
		const drawerParts = new Map();
		for (const { modelId } of doc.renderModels) {
			const item = models.get(modelId);
			const seen = new Set();
			let parent = item;
			while (parent && !seen.has(parent.id)) {
				seen.add(parent.id);
				if (parent.className === 'BaseModuleGroupModel' && parent.moduleType === '06') {
					const world = worldMatrix(item, models);
					if (world) {
						const rotation = new THREE.Quaternion();
						world.decompose(new THREE.Vector3(), rotation, new THREE.Vector3());
						drawerParts.set(modelId, new THREE.Vector3(0, -300, 0).applyQuaternion(rotation).toArray());
					}
					break;
				}
				parent = models.get(parent.parentId);
			}
		}
		const drawerRails = new Map();
		for (const item of doc.models || []) {
			if (item.className !== 'BasePlankHardwareModel' || !(item.funcType === '03' || /rail|slide|三节轨/i.test(item.name || ''))) continue;
			const panelId = Array.isArray(item.relaPlankIds) && item.relaPlankIds.find((id) => drawerParts.has(id));
			if (!panelId) continue;
			const mesh = hingeMeshes.get(item.objFileId);
			const index = Array.isArray(mesh?.index) ? mesh.index : Object.values(mesh?.index || {});
			if (!Array.isArray(mesh?.position) || !mesh.position.length || mesh.position.length % 3 || !mesh.position.every(Number.isFinite) || index.length % 3 || !index.every((n) => Number.isInteger(n) && n >= 0 && n < mesh.position.length / 3) || !Array.isArray(item.instanceMatrix) || item.instanceMatrix.length !== 16 || !item.instanceMatrix.every(Number.isFinite)) continue;
			if (!drawerRails.has(panelId)) drawerRails.set(panelId, []);
			drawerRails.get(panelId).push({ position: mesh.position, index, matrix: item.instanceMatrix });
		}
		const matches = [];
		const geometry = doc.renderModels.map(({ modelId, geometry: g }) => {
			assert(Array.isArray(g?.position) && g.position.length % 3 === 0 && g.position.every(Number.isFinite), 'Invalid positions');
			const index = Array.isArray(g.index) ? g.index : Object.values(g.index || {});
			assert(index.length % 3 === 0 && index.every((n) => Number.isInteger(n) && n >= 0 && n < g.position.length / 3), 'Invalid indices');
			if (serials.has(modelId)) {
				assert(!matched.has(modelId), 'DUPLICATE_RENDER_MAPPING');
				if (g.position.length && index.length) matched.add(modelId);
			}
			const model = models.get(modelId);
			if (typeof modelId === 'string') matches.push({ id: modelId, serial: serials.get(modelId) || '', number: String(model?.roomPlankIdx || '') });
			let doorOpenType = ['left', 'right', 'up', 'bottom'].includes(model?.doorOpenType) ? model.doorOpenType : null;
			const hingeModels = hingesByDoor.get(modelId) || [];
			const hinges = hingeModels.flatMap((item) => {
				const mesh = hingeMeshes.get(item.objFileId);
				if (!Array.isArray(mesh?.position) || !mesh.position.length || mesh.position.length % 3 || !mesh.position.every(Number.isFinite) || !Array.isArray(item.instanceMatrix) || item.instanceMatrix.length !== 16 || !item.instanceMatrix.every(Number.isFinite)) return [];
				const indices = Array.isArray(mesh.index) ? mesh.index : Object.values(mesh.index || {});
				if (indices.length % 3 || !indices.every((n) => Number.isInteger(n) && n >= 0 && n < mesh.position.length / 3)) return [];
				return [{ position: mesh.position, index: indices, matrix: item.instanceMatrix }];
			});
			const uv = Array.isArray(g.uv) && g.uv.length === g.position.length / 3 * 2 && g.uv.every(Number.isFinite) ? g.uv : [];
			const motion = doorMotion(model, models, doorOpenType, hinges);
			if (motion) doorOpenType = motion.opening;
			const texture = uv.length && typeof model?.textureImage === 'string' && /^\d{1,30}$/.test(model.textureImage) ? model.textureImage : null;
			const color = Number.isInteger(model?.color) && model.color >= 0 && model.color <= 0xffffff ? model.color : null;
			const faceAxis = { '00': [0, 0, 1], '01': [1, 0, 0], '02': [0, -1, 0] }[model?.plankType];
			const world = faceAxis && worldMatrix(model, models);
			// Same rule as LBY's double-face view: plankComposeKind '01' puts side 1 on the back, '99' or missing means either side (empty array).
			const eitherSide = !['00', '01'].includes(model?.plankComposeKind);
			let hplFrontNormal = faceAxis && eitherSide ? [] : undefined;
			if (world && !eitherSide) {
				const direction = new THREE.Vector3().fromArray(faceAxis);
				if (model.plankComposeKind === '01') direction.negate();
				if (world.determinant() < 0) direction.applyMatrix3(new THREE.Matrix3().setFromMatrix4(world)).normalize();
				else { const rotation = new THREE.Quaternion(); world.decompose(new THREE.Vector3(), rotation, new THREE.Vector3()); direction.applyQuaternion(rotation).normalize(); }
				hplFrontNormal = direction.toArray();
			}
			const record = panelRecords.get(modelId);
			// Finished size as LBY shows it (规格): length, width, thickness in mm.
			const size = [record?.endLength, record?.endWidth, record?.endThickness];
			return { id: modelId, position: g.position, index, uv, texture, color, number: String(model?.roomPlankIdx || ''), doorOpenType, doorMotion: motion && { pivot: motion.pivot, axis: motion.axis }, isDoor: Boolean(doorOpenType || /门板|門板|\bdoor\b|\bpintu\b/i.test(model?.name || '')), hinges, ...(['Y', 'N'].includes(model?.plankMateriel?.doubleFaceFlag) ? { doubleFace: model.plankMateriel.doubleFaceFlag === 'Y' } : {}), ...(hplFrontNormal ? { hplFrontNormal } : {}), ...(size.every((n) => Number.isFinite(n) && n > 0) ? { size } : {}), ...(doorOpenType && unresolvedHinges ? {} : { hingeCount: hingeModels.length }), ...(drawerParts.has(modelId) ? { drawerOffset: drawerParts.get(modelId), drawerRails: drawerRails.get(modelId) || [] } : {}) };
		});
		const hardware = (doc.models || []).filter((item) => item.className === 'BasePlankHardwareModel' || item.className === 'BasePlankHardwareHoleModel');
		const room = { id: doc.houseId, name: String(doc.houseName || doc.houseId), data: gzipSync(JSON.stringify(geometry)), matches, hardware };
		const copies = [];
		for (let copy = 1; copy < Math.min(Number(doc.houseNumber) || 1, panels.length + 1); copy++) {
			const copyMatches = matches.map((part) => {
				const splitId = `${part.id[0]}#${copy}${part.id.slice(1)}`;
				const panel = panelRecords.get(splitId);
				if (!panel || !part.serial || !matched.has(part.id) || panel.roomName !== `${doc.houseName}#${copy}`) return { ...part, serial: '' };
				assert(!matched.has(splitId), 'DUPLICATE_RENDER_MAPPING');
				matched.add(splitId);
				return { ...part, serial: serials.get(splitId), number: String(panel.roomPlankIdx || '') };
			});
			if (copyMatches.some((part) => part.serial)) copies.push({ ...room, id: `${doc.houseId}#${copy}`, name: `${room.name}#${copy}`, matches: copyMatches });
		}
		return [room, ...copies];
	});
	assert(matched.size === serials.size, `MISSING_RENDER_MAPPING:${serials.size - matched.size}`);
	return rooms;
}

async function fetchPublicModel(source, signal, hasTexture = () => false, onProgress = (_stage = '') => {}) {
	const id = source.orderId;
	onProgress('downloading');
	const result = JSON.parse(await read(`https://www.lbyerp.com/api/cd/anyTenant/app/getByOrderId/${id}`, signal));
	assert(result.code === 0 && result.data && Object.keys(result.data).length === 1, 'Invalid model response');
	const value = Object.values(result.data)[0]; assert(typeof value === 'string', 'Invalid model value');
	let raw;
	if (value.trimStart().startsWith('{')) raw = value;
	else { const url = new URL(value); assert(url.protocol === 'https:' && !url.username && !url.password && ['www.lbyerp.com', 'ali-oss-lby.oss-cn-hangzhou.aliyuncs.com'].includes(url.hostname), 'Unexpected download host'); raw = unzipModel(await read(url, signal), id); }
	onProgress('panels');
	const panelResponse = JSON.parse(await read(`https://www.lbyerp.com/api/erp/anyTenant/app/getPlankByOrderId/${id}`, signal));
	assert(panelResponse.code === 0 && Array.isArray(panelResponse.data), 'Invalid panel response');
	assert(panelResponse.data.length, 'NO_PANEL_SERIAL');
	onProgress('rooms');
	const rooms = prepare(JSON.parse(raw), id, panelResponse.data);
	assert(rooms.length && rooms.some((room) => JSON.parse(gunzipSync(room.data)).length), 'No panel geometry');
	const ids = [...new Set(rooms.flatMap((room) => JSON.parse(gunzipSync(room.data)).map((part) => part.texture).filter(Boolean)))];
	const missing = ids.filter((texture) => !hasTexture(texture));
	const textures = [];
	onProgress('textures');
	if (missing.length) {
		const response = await fetch('https://www.lbyerp.com/api/base/file/anyTenant/findUrlById', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(missing), signal, redirect: 'error' });
		assert(response.ok, `Texture lookup: HTTP ${response.status}`);
		const lookup = await response.json(); assert(lookup.code === 0 && lookup.data && typeof lookup.data === 'object', 'Texture lookup failed');
		for (const texture of missing) {
			if (!lookup.data[texture]) { console.warn(`Texture unavailable: ${texture}`); continue; }
			const url = new URL(lookup.data[texture]);
			assert(url.protocol === 'https:' && !url.username && !url.password && ['www.lbyerp.com', 'ali-oss-lby.oss-cn-hangzhou.aliyuncs.com'].includes(url.hostname), 'Unexpected texture host');
			const image = await read(url, signal);
			const mime = image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png' : image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff ? 'image/jpeg' : image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
			assert(mime && image.length <= 8 * 1024 * 1024, 'Unsupported or oversized texture'); textures.push({ id: texture, mime, image });
		}
	}
	return { rooms, textures };
}

export { prepare, doorMotion, fetchPublicModel };
