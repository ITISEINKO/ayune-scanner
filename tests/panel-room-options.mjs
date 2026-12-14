import assert from 'node:assert/strict';
import { roomOptions } from '../src/features/panel-viewer/roomOptions.ts';

const rooms = [{ id: 'room', name: 'Room' }, { id: 'room#1', name: 'Room#1' }, { id: 'other#1', name: 'Other#1' }, { id: 'room#2', name: 'Different' }];
const result = roomOptions(rooms, 'room#1');
assert.deepEqual(result.options.map((room) => room.id), ['room', 'other#1', 'room#2']);
assert.equal(result.selected.id, 'room');
assert.equal(roomOptions(rooms, 'room#2').selected.id, 'room#2');
