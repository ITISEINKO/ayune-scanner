const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { gzipSync } = require('node:zlib');
const { randomBytes } = require('node:crypto');
const { createClient } = require('@libsql/client');
const ts = require('typescript');

(async () => {
	const db = createClient({ url: 'file::memory:' });
	try {
		const module = { exports: {} };
		runInNewContext(ts.transpileModule(readFileSync('src/lib/trialPublicModels.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module, exports: module.exports, Buffer, Date, JSON, Map, require: (id) => id === 'server-only' ? {} : id === '@/lib/db' ? { db } : require(id) });
		const store = module.exports;
		const { prepare } = await import('../scripts/fetchPublicModel.mjs');
		const hardware = { id: 'h', className: 'BasePlankHardwareModel', name: 'CASING MINIFIX 15MM', hardwareFuncFlag: 'N' };
		const hole = { id: 'hole', className: 'BasePlankHardwareHoleModel', plankHardwareModelId: 'h', plankId: 'p', processInfo: { start: [1, 2, 3], dim: 15.5, depth: 13 }, startPos: [1, 2, 3], holeDir: [0, 0, -1], instanceMatrix: [-7.75, 0, 0, 0, 0, 7.75, 0, 0, 0, 0, -13, 0, -3330.5547, -1794.6906, 860, 1] };
		const imported = prepare({ value: { orderId: '123', docs: [{ houseId: 'room', models: [hardware, hole], renderModels: [] }] } }, '123');
		const stored = await store.saveTrialModel('999', 'ZZZ Hardware', imported, []);
		assert.deepEqual(JSON.parse(JSON.stringify((await store.readTrialModel('999', stored.revision)).rooms[0].hardware)), [hardware, hole]);
		const markerRoom = { data: gzipSync('[{"id":"p"},{"id":"other"}]').toString('base64'), hardware: [hardware, hole, { ...hole, instanceMatrix: [1] }, { ...hole, plankId: 'missing' }] };
		const markers = store.roomGeometry(markerRoom);
		assert.equal(store.roomGeometry({ data: markerRoom.data, matches: [{ id: 'p', serial: '000123' }] })[0].serial, '000123');
		assert.deepEqual(JSON.parse(JSON.stringify(markers[0].holeMatrices)), [hole.instanceMatrix]);
		assert.equal(markers[1].holeMatrices, undefined);
		assert.equal(store.roomGeometry({ data: markerRoom.data })[0].holeMatrices, undefined);
		const companionHole = { ...hole, processInfo: { dim: 8, depth: 28 }, instanceMatrix: [0, 0, 4, 0, 0, 4, 0, 0, -28, 0, 0, 0, -3302.5547, -1794.6906, 850.5, 1] };
		const partnerHole = { ...hole, plankId: 'other', processInfo: { dim: 10, depth: 11 }, instanceMatrix: [0, 0, -5, 0, 0, 5, 0, 0, 11, 0, 0, 0, -3302.5547, -1794.6906, 850.5, 1] };
		const cabinet = store.roomGeometry({ ...markerRoom, hardware: [
			...markerRoom.hardware, companionHole, partnerHole,
			{ ...hole, plankHardwareModelId: 'unrelated' },
			{ ...hole, plankId: 'other', instanceMatrix: Array(16).fill(1) },
		] });
		assert.deepEqual(JSON.parse(JSON.stringify(cabinet[0].minifix)), [
			[-3330.5547, -1794.6906, 860, 0, 0, -13, 7.75],
			[-3302.5547, -1794.6906, 850.5, -28, 0, 0, 4],
		]);
		assert.deepEqual(JSON.parse(JSON.stringify(cabinet[1].minifix)), [[-3302.5547, -1794.6906, 850.5, 11, 0, 0, 5]]);
		const fiordiniHole = { ...hole, processInfo: { dim: 15, depth: 13 }, instanceMatrix: [-7.5, 0, 0, 0, 0, 7.5, 0, 0, 0, 0, -13, 0, -3330.5547, -1794.6906, 860, 1] };
		const fiordini = store.roomGeometry({ ...markerRoom, hardware: [{ ...hardware, name: 'MINIFIX fixture' }, fiordiniHole] });
		assert.deepEqual(JSON.parse(JSON.stringify(fiordini[0].minifix)), [[-3330.5547, -1794.6906, 860, 0, 0, -13, 7.5]]);
		const namedHole = store.roomGeometry({ ...markerRoom, hardware: [{ ...partnerHole, name: 'CASING MINIFIX 15MM孔', processInfo: undefined }] });
		assert.deepEqual(JSON.parse(JSON.stringify(namedHole[1].minifix)), [[-3302.5547, -1794.6906, 850.5, 11, 0, 0, 5]]);
		assert.equal(store.roomGeometry({ data: markerRoom.data })[0].minifix, undefined);
		const rooms = [{ id: 'r', name: 'Room', data: gzipSync('[{"id":"p"}]'), matches: [{ id: 'p', serial: '001', number: '1' }] }];
		const textures = [{ id: '1', mime: 'image/png', image: Buffer.from('first') }];
		const one = await store.saveTrialModel('123', 'Model', rooms, textures, true);
		assert.equal(one.created, true);
		assert.equal((await store.saveTrialModel('123', 'Model', rooms, textures, true)).created, false);
		assert.equal(await store.activateTrialModel('123', one.revision, null), true);
		assert.equal((await store.searchTrialPanels('001')).length, 1);
		assert.equal((await store.searchTrialPanels('001', true)).length, 1);
		assert.equal((await store.searchTrialPanels('001', true))[0].revision, one.revision);
		assert.equal((await store.searchTrialPanels('1')).length, 1);
		assert.equal((await store.searchTrialPanels('1', true)).length, 0);
		const two = await store.saveTrialModel('123', 'Model', rooms, [{ ...textures[0], image: Buffer.from('changed') }], true);
		assert.notEqual(two.revision, one.revision);
		assert.equal(await store.activateTrialModel('123', two.revision, null), false);
		assert.equal(await store.activateTrialModel('123', two.revision, one.revision), true);
		assert.equal(await store.activateTrialModel('123', one.revision, two.revision), true);
		const renamed = await store.saveTrialModel('123', 'Model', [{ ...rooms[0], matches: [{ ...rooms[0].matches[0], serial: '002' }] }], textures, true);
		assert.equal(await store.activateTrialModel('123', renamed.revision, one.revision), true);
		assert.equal((await store.searchTrialPanels('001')).length, 0);
		assert.equal((await store.searchTrialPanels('002')).length, 1);
		assert.equal(await store.activateTrialModel('123', one.revision, renamed.revision), true);
		assert.equal(await store.activateTrialModel('123', null, renamed.revision), false);
		assert.equal(await store.activateTrialModel('123', null, one.revision), true);
		assert.equal((await store.searchTrialPanels('001')).length, 0);
		assert.equal(await store.activateTrialModel('123', one.revision, null), true);
		const unverified = await store.saveTrialModel('123', 'Model', rooms, textures);
		await assert.rejects(store.activateTrialModel('123', unverified.revision, one.revision), /SERIAL_COVERAGE_UNVERIFIED/);
		const models = await store.listTrialModels();
		assert.equal(models[0].activeRevision, one.revision);
		assert.equal(models[0].versions.length, 4);
		const smallStats = (await store.listTrialModels(true))[0].versions.find((version) => version.revision === one.revision);
		assert.equal(smallStats.panelCount, 1);
		assert.equal(smallStats.groupCount, 1);
		assert.equal((await store.searchTrialPanels('001')).length, 1);
		assert.equal(Buffer.from((await store.readTrialModel('123', one.revision)).textures[0].image, 'base64').toString(), 'first');
		const largeTexture = randomBytes(2 * 1024 * 1024);
		const large = await store.saveTrialModel('123', 'Model', rooms, [{ id: '1', mime: 'image/png', image: largeTexture }], true);
		assert.equal(large.created, true);
		assert((await db.execute({ sql: 'SELECT count(*) AS n FROM ppic_trial_revision_chunk WHERE model_id = ? AND revision = ?', args: ['123', large.revision] })).rows[0].n > 1);
		assert.deepEqual(Buffer.from((await store.readTrialModel('123', large.revision)).textures[0].image, 'base64'), largeTexture);
		assert.equal((await store.saveTrialModel('123', 'Model', rooms, [{ id: '1', mime: 'image/png', image: largeTexture }], true)).created, false);
		await db.execute({ sql: 'DELETE FROM ppic_trial_revision_chunk WHERE model_id = ? AND revision = ? AND chunk_number = 0', args: ['123', large.revision] });
		await assert.rejects(store.readTrialModel('123', large.revision), /MISSING_CHUNK/);
		assert.equal((await db.execute("SELECT name FROM sqlite_master WHERE name LIKE 'ppic_public_%'")).rows.length, 0);
		console.log('Trial versions: duplicate, texture change, activation conflict, rollback and table isolation passed');
	} finally { db.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
