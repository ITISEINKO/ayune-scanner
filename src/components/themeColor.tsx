"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";

export function ThemeColor({ color }: { color: string }) {
	const { resolvedTheme } = useTheme();
	useEffect(() => {
		const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
		if (!meta) return;
		const previous = meta.content;
		const sample = document.createElement("span");
		sample.style.backgroundColor = color;
		sample.hidden = true;
		document.body.append(sample);
		meta.content = getComputedStyle(sample).backgroundColor;
		sample.remove();
		return () => { meta.content = previous; };
	}, [color, resolvedTheme]);
	return null;
}
