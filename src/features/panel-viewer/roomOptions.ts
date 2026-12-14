export function roomOptions(rooms: { id: string; name: string }[], selectedId: string) {
	const byId = new Map(rooms.map((room) => [room.id, room]));
	const base = (room: { id: string; name: string }) => {
		const match = /^(.*)#([1-9]\d*)$/.exec(room.id);
		const parent = match && byId.get(match[1]);
		return parent && room.name === `${parent.name}#${match![2]}` ? parent : room;
	};
	const selected = byId.get(selectedId);
	return { options: rooms.filter((room) => base(room) === room), selected: selected ? base(selected) : undefined };
}
