/** A display preference only: never changes any date's recorded goal or study time. */
export interface HeatBand {
	minPercent: number;
	color: string;
}

export const DEFAULT_HEAT_BANDS: readonly Readonly<HeatBand>[] = [
	{ minPercent: 0, color: "#951818" },
	{ minPercent: 25, color: "#ea4a3e" },
	{ minPercent: 50, color: "#f6bb09" },
	{ minPercent: 75, color: "#25b159" },
	{ minPercent: 100, color: "#116940" },
];

export function validHeatBands(value: unknown): value is HeatBand[] {
	return Array.isArray(value) && value.length === DEFAULT_HEAT_BANDS.length &&
		Array.from(value).every((band, i) => band && Number.isSafeInteger(band.minPercent) &&
			(i === 0 ? band.minPercent === 0 : band.minPercent > value[i - 1].minPercent) &&
			typeof band.color === "string" && /^#[a-f0-9]{6}$/i.test(band.color));
}

export function heatBands(value?: unknown): HeatBand[] {
	return (validHeatBands(value) ? value : DEFAULT_HEAT_BANDS).map((band) => ({ ...band }));
}

export function bandLabel(first: number, next?: number): string {
	return next === undefined ? `${first}%+` : first === 0 ? `<${next}%` : `${first}–${next - 1}%`;
}
