// Chart preferences affect presentation only; session records are not modified.
export const CHART_HEIGHT = { min: 100, max: 420, step: 10, default: 200 } as const;
const HOUR_MS = 3_600_000;

export function chartHeight(value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) return CHART_HEIGHT.default;
	return Math.min(CHART_HEIGHT.max, Math.max(CHART_HEIGHT.min,
		Math.round(value / CHART_HEIGHT.step) * CHART_HEIGHT.step));
}

/** At most five grid marks, with whole-hour labels and space for the highest bar or goal. */
export function hoursAxis(peakMs: number): { maxMs: number; hours: number[] } {
	const peakHours = Number.isFinite(peakMs) ? Math.max(1, peakMs / HOUR_MS) : 1;
	const step = Math.ceil(peakHours / 4);
	const intervals = Math.ceil(peakHours / step);
	return { maxMs: step * intervals * HOUR_MS, hours: Array.from({ length: intervals + 1 }, (_, i) => i * step) };
}

export type ChartLine = "goal" | "average";
export type ChartLines = Record<ChartLine, boolean>;

export function chartLines(saved?: Partial<ChartLines>): ChartLines {
	return { goal: saved?.goal !== false, average: saved?.average !== false };
}
