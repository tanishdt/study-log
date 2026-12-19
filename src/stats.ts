import { DEFAULT_HEAT_BANDS, type HeatBand } from "./heatmap";
import type { Session } from "./types";
import { NO_ACTIVITY, NO_SUBJECT } from "./types";

type S = Pick<Session, "start" | "end" | "subject">;

const pad = (n: number): string => String(n).padStart(2, "0");

export function dayKey(d: Date): string {
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function timeKey(d: Date): string {
	return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Local time stamp without a time zone, e.g. 2026-12-09T18:30:00 */
export function localStamp(d: Date): string {
	return `${dayKey(d)}T${timeKey(d)}:${pad(d.getSeconds())}`;
}

export function parseStamp(v: unknown): Date | null {
	if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
	if (typeof v !== "string") return null;
	const m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
	if (!m) return null;
	return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
}

export function startOfDay(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

export function startOfWeek(d: Date, weekStart: 0 | 1): Date {
	const diff = (d.getDay() - weekStart + 7) % 7;
	return addDays(d, -diff);
}

function ordinal(key: string): number {
	const [y, m, d] = key.split("-").map(Number);
	return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

export function sessionMs(s: Pick<Session, "start" | "end">, now: Date): number {
	return Math.max(0, (s.end ?? now).getTime() - s.start.getTime());
}

/** Completed sessions assigned to the local day they started, like the daily totals. */
export function completedSessionAverage(sessions: Pick<Session, "start" | "end">[], now: Date): { count: number; ms: number } {
	const today = dayKey(now);
	let count = 0, total = 0;
	for (const s of sessions) {
		if (!s.end || dayKey(s.start) !== today || !(s.end > s.start) || s.end > now) continue;
		count++;
		total += sessionMs(s, now);
	}
	return { count, ms: count ? total / count : 0 };
}

/** Total milliseconds per local day. A session counts on the day it started. */
export function totalsByDay(sessions: S[], now: Date): Map<string, number> {
	const totals = new Map<string, number>();
	for (const s of sessions) {
		const k = dayKey(s.start);
		totals.set(k, (totals.get(k) ?? 0) + sessionMs(s, now));
	}
	return totals;
}

/** Sum of days from..to inclusive. null means unbounded. */
export function sumRange(totals: Map<string, number>, from: Date | null, to: Date | null): number {
	const f = from ? dayKey(from) : "";
	const t = to ? dayKey(to) : "9999-99-99";
	let sum = 0;
	for (const [k, v] of totals) if (k >= f && k <= t) sum += v;
	return sum;
}

export function streaks(
	totals: Map<string, number>,
	today: Date,
	minMs: number
): { current: number; best: number } {
	const days = [...totals.entries()]
		.filter(([, ms]) => ms >= minMs && ms > 0)
		.map(([k]) => ordinal(k))
		.sort((a, b) => a - b);
	const set = new Set(days);

	let t = ordinal(dayKey(today));
	if (!set.has(t)) t -= 1; // today isn't done yet: don't break the streak
	let current = 0;
	while (set.has(t - current)) current++;

	let best = 0;
	let run = 0;
	let prev = -Infinity;
	for (const d of days) {
		run = d === prev + 1 ? run + 1 : 1;
		if (run > best) best = run;
		prev = d;
	}
	return { current, best };
}

export interface SubjectRow {
	subject: string;
	ms: number;
	days: number;
	sessions: number;
}

export function subjectBreakdown(
	sessions: S[],
	from: Date | null,
	now: Date,
	/** Exclusive upper day: sessions that started on or after this day are left out. */
	to: Date | null = null
): SubjectRow[] {
	return studyBreakdown(sessions, from, to, now, "subject", { subject: null, activity: null })
		.map(({ label, ms, days, sessions }) => ({ subject: label, ms, days, sessions }));
}

export type BreakdownMode = "subject" | "activity" | "both";
export function normalizeBreakdownMode(value: unknown): BreakdownMode {
	return value === "activity" || value === "both" ? value : "subject";
}
type BreakdownSession = S & Pick<Session, "activity">;
export const breakdownSubject = (s: S): string => s.subject.trim() || NO_SUBJECT;
export const breakdownActivity = (s: BreakdownSession): string => s.activity?.trim() || NO_ACTIVITY;

export interface BreakdownRow {
	label: string;
	ms: number;
	days: number;
	sessions: number;
	children: BreakdownRow[];
}

/** The breakdown uses the same start-date attribution as the rest of the dashboard. */
export function studyBreakdown(
	sessions: BreakdownSession[],
	from: Date | null,
	to: Date | null,
	now: Date,
	mode: BreakdownMode,
	filter: { subject: string | null; activity: string | null }
): BreakdownRow[] {
	interface Bin {
		ms: number;
		days: Set<string>;
		sessions: number;
		children: Map<string, Bin>;
	}
	const first = from ? dayKey(from) : "";
	const end = to ? dayKey(to) : "9999-99-99";
	const bins = new Map<string, Bin>();
	const add = (map: Map<string, Bin>, label: string, day: string, ms: number) => {
		let row = map.get(label);
		if (!row) {
			row = { ms: 0, days: new Set(), sessions: 0, children: new Map() };
			map.set(label, row);
		}
		row.ms += ms;
		row.days.add(day);
		row.sessions++;
		return row;
	};
	for (const session of sessions) {
		const day = dayKey(session.start);
		if (day < first || day >= end) continue;
		const subject = breakdownSubject(session);
		const activity = breakdownActivity(session);
		if (filter.subject !== null && filter.subject !== subject) continue;
		if (filter.activity !== null && filter.activity !== activity) continue;
		const ms = sessionMs(session, now);
		const row = add(bins, mode === "activity" ? activity : subject, day, ms);
		// Untagged time still counts toward the subject total, without an empty activity row.
		if (mode === "both" && session.activity?.trim()) add(row.children, activity, day, ms);
	}
	const rows = (map: Map<string, Bin>): BreakdownRow[] => [...map].map(([label, bin]) => ({
		label,
		ms: bin.ms,
		days: bin.days.size,
		sessions: bin.sessions,
		children: rows(bin.children),
	})).sort((a, b) => b.ms - a.ms);
	return rows(bins);
}

export function lastNDays(
	totals: Map<string, number>,
	n: number,
	today: Date
): { key: string; date: Date; ms: number }[] {
	const out: { key: string; date: Date; ms: number }[] = [];
	for (let i = n - 1; i >= 0; i--) {
		const date = addDays(today, -i);
		const key = dayKey(date);
		out.push({ key, date, ms: totals.get(key) ?? 0 });
	}
	return out;
}

export function formatDuration(ms: number): string {
	const minutes = Math.round(ms / 60000);
	if (ms > 0 && minutes === 0) return "<1m";
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return h > 0 ? `${h}h ${pad(m)}m` : `${m}m`;
}

export function formatClock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

// ---------- colors, comparisons, heatmap ----------

const HUES = [217, 262, 340, 25, 142, 188, 48, 290, 8, 165];

/** Stable hue for a subject (case-insensitive). null = no subject. */
export function subjectHue(name: string): number | null {
	const n = name.trim().toLowerCase();
	if (!n) return null;
	let h = 0;
	for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
	return HUES[h % HUES.length];
}

export function subjectColor(name: string): string {
	const h = subjectHue(name);
	return h === null ? "var(--text-faint)" : `hsl(${h} 68% 56%)`;
}

/** Color for a display label, where NO_SUBJECT means "no subject". */
export function labelColor(label: string): string {
	return label === NO_SUBJECT ? subjectColor("") : subjectColor(label);
}

/** day -> (subject label -> ms) */
export function daySubjectMs(sessions: S[], now: Date): Map<string, Map<string, number>> {
	const out = new Map<string, Map<string, number>>();
	for (const s of sessions) {
		const k = dayKey(s.start);
		const name = s.subject.trim() || NO_SUBJECT;
		const m = out.get(k) ?? new Map<string, number>();
		m.set(name, (m.get(name) ?? 0) + sessionMs(s, now));
		out.set(k, m);
	}
	return out;
}

/** This week so far versus the same stretch of last week. */
export function weekToDate(
	totals: Map<string, number>,
	now: Date,
	weekStart: 0 | 1
): { cur: number; prev: number } {
	const ws = startOfWeek(now, weekStart);
	const elapsed = ordinal(dayKey(now)) - ordinal(dayKey(ws)) + 1;
	const prevFrom = addDays(ws, -7);
	const prevTo = addDays(prevFrom, elapsed - 1);
	return { cur: sumRange(totals, ws, now), prev: sumRange(totals, prevFrom, prevTo) };
}

/** This month so far versus the same stretch of last month. */
export function monthToDate(totals: Map<string, number>, now: Date): { cur: number; prev: number } {
	const first = new Date(now.getFullYear(), now.getMonth(), 1);
	const prevFirst = new Date(now.getFullYear(), now.getMonth() - 1, 1);
	const prevDays = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
	const prevTo = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), prevDays));
	return { cur: sumRange(totals, first, now), prev: sumRange(totals, prevFirst, prevTo) };
}

/** Percent change, or null when there is nothing to compare with. */
export function pctChange(cur: number, prev: number): number | null {
	if (prev <= 0) return null;
	return Math.round(((cur - prev) / prev) * 100);
}

/** 0 = nothing, 1..5 = share of the daily goal reached. */
export function heatLevel(ms: number, goalMs: number, bands: readonly Readonly<HeatBand>[] = DEFAULT_HEAT_BANDS): number {
	if (ms <= 0) return 0;
	for (let i = bands.length - 1; i > 0; i--) {
		if (ms * 100 >= Math.max(1, goalMs) * bands[i].minPercent) return i + 1;
	}
	return 1;
}

/** Counts each local date once; blank and zero-duration dates do not dilute the average. */
export function loggedDayStats(totals: Map<string, number>, from: Date, to: Date) {
	const first = dayKey(from), last = dayKey(to);
	let days = 0, sum = 0;
	for (const [day, ms] of totals) {
		if (day < first || day > last || ms <= 0) continue;
		days++;
		sum += ms;
	}
	return { days, averageMs: days ? sum / days : null };
}

/** The last recorded recurring goal in force on a local calendar day. */
export function goalOnOrBefore(history: Record<string, number> | undefined, key: string): number | null {
	let last = "";
	let minutes: number | null = null;
	for (const [date, goal] of Object.entries(history ?? {})) {
		if (date <= key && date > last && isGoalMinutes(goal)) {
			last = date;
			minutes = goal;
		}
	}
	return minutes;
}

export function isGoalMinutes(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Zero is a saved day off; null means no historical goal is known. */
export function goalForDay(
	key: string,
	daily: Record<string, number> | undefined,
	dashboard: Record<string, number> | undefined,
	global: Record<string, number>,
): number | null {
	const oneDay = daily?.[key];
	return isGoalMinutes(oneDay) ? oneDay : goalOnOrBefore(dashboard, key) ?? goalOnOrBefore(global, key);
}

export function dailyGoalProgress(ms: number, goalMinutes: number | null, bands: readonly Readonly<HeatBand>[] = DEFAULT_HEAT_BANDS) {
	if (!goalMinutes || goalMinutes < 0) return { level: 0, percent: null } as const;
	const goalMs = goalMinutes * 60000;
	// Truncate to a decimal so an unmet target does not display as 100%.
	return { level: heatLevel(ms, goalMs, bands), percent: Math.floor((ms / goalMs) * 1000) / 10 };
}

/** Convert the hours editor to the whole minutes used in stored goals. */
export function goalMinutesFromHours(input: string): number | null {
	const value = input.trim().replace(",", ".");
	if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null;
	const minutes = Math.round(Number(value) * 60);
	return isGoalMinutes(minutes) ? minutes : null;
}

/** Two decimal places round-trip existing whole-minute goals. */
export function goalHoursInput(minutes: number | null): string {
	return minutes === null ? "" : String(Number((minutes / 60).toFixed(2)));
}
