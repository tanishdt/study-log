import type { Layout, Section, Session } from "./types";
import { ALL_SECTIONS } from "./types";
import { dayKey, localStamp, timeKey } from "./stats";

/** Migrate the old shipped title only; IDs, file paths and custom names keep their meaning. */
export function studyLogTitle(name: string): string {
	return /^(study dashboard|study-dashboard)$/i.test(name.trim()) ? "Study Log" : name;
}

export function studyLogPathName(name: string): string {
	return /^(study dashboard|study-dashboard)$/i.test(name) ? "Study Log"
		: name.replace(/^study-dashboard(?=-\d+$)/, "study-log");
}

export function studyLogSessionAlias(id: string, knownIds: readonly string[]): string {
	const next = id.replace(/^study-dashboard(?=$|-\d+$)/, "study-log");
	return next !== id && !knownIds.includes(next) ? next : id;
}

export function resolveStudyLogSessionId(id: string, knownIds: readonly string[]): string {
	if (knownIds.includes(id)) return id;
	return knownIds.find((old) => studyLogSessionAlias(old, knownIds) === id) ?? id;
}

/** Rewrite only the exact fences Study Log emitted, retaining IDs and unrelated Markdown. */
export function rebrandStudyLogNote(text: string, knownIds: readonly string[]): string {
	const old = /^(`{3})study-dashboard([ \t]*)(\r?\n[ \t]*id[ \t]*:[ \t]*["']?([A-Za-z0-9_-]+)["']?[ \t]*\r?\n`{3})(?=[ \t]*\r?$)/gm;
	return text.replace(old, (whole, fence: string, spaces: string, body: string, id: string) =>
		knownIds.includes(id) ? `${fence}study-log${spaces}${body}` : whole);
}

export function greetingName(value: unknown): string {
	return typeof value === "string" ? value.trim().slice(0, 80) : "";
}

export interface EditInput {
	date: string; // YYYY-MM-DD
	startTime: string; // HH:MM
	endTime: string; // HH:MM or "" for still running
	subject: string;
	activity?: string;
	note: string;
}

export interface EditPlan {
	start: Date;
	end: Date | null;
	subject: string;
	activity: string;
	note: string;
	dateChanged: boolean;
	changes: string[];
}

const sameMinute = (a: Date, b: Date): boolean =>
	Math.floor(a.getTime() / 60000) === Math.floor(b.getTime() / 60000);

const clip = (s: string): string => {
	const t = s.trim();
	if (!t) return "(empty)";
	return `"${t.length > 40 ? t.slice(0, 37) + "..." : t}"`;
};

export function planEdit(
	s: Pick<Session, "start" | "end" | "subject" | "activity" | "note">,
	c: EditInput
): EditPlan {
	const [y, mo, d] = c.date.split("-").map(Number);
	const [sh, sm] = c.startTime.split(":").map(Number);
	let start = new Date(y, mo - 1, d, sh, sm, 0);
	if (sameMinute(start, s.start)) start = s.start; // keep the original seconds

	let end: Date | null = null;
	if (c.endTime) {
		const [eh, em] = c.endTime.split(":").map(Number);
		end = new Date(y, mo - 1, d, eh, em, 0);
		if (end.getTime() <= start.getTime()) end = new Date(y, mo - 1, d + 1, eh, em, 0);
		if (s.end && sameMinute(end, s.end)) end = s.end;
	}

	const changes: string[] = [];
	const dateChanged = dayKey(start) !== dayKey(s.start);
	if (dateChanged) changes.push(`date: ${dayKey(s.start)} → ${dayKey(start)}`);
	if (timeKey(start) !== timeKey(s.start)) {
		changes.push(`start: ${timeKey(s.start)} → ${timeKey(start)}`);
	}
	const oldEnd = s.end ? timeKey(s.end) : "running";
	const newEnd = end ? timeKey(end) : "running";
	if (oldEnd !== newEnd) changes.push(`end: ${oldEnd} → ${newEnd}`);
	if (c.subject !== s.subject) changes.push(`subject: ${clip(s.subject)} → ${clip(c.subject)}`);
	const activity = c.activity?.trim() ?? s.activity ?? "";
	if (activity !== (s.activity ?? "")) changes.push(`activity: ${clip(s.activity ?? "")} → ${clip(activity)}`);
	if (c.note !== s.note) changes.push(`note: ${clip(s.note)} → ${clip(c.note)}`);

	return { start, end, subject: c.subject, activity, note: c.note, dateChanged, changes };
}

export function minutesBetween(start: Date, end: Date): number {
	return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
}

export function buildContent(s: Omit<Session, "path">): string {
	const q = (v: string): string => JSON.stringify(v);
	return [
		"---",
		`dashboard: ${q(s.dashboardId)}`,
		`session: ${s.session}`,
		`date: ${dayKey(s.start)}`,
		`start: ${q(localStamp(s.start))}`,
		`end: ${s.end ? q(localStamp(s.end)) : '""'}`,
		`duration: ${s.end ? minutesBetween(s.start, s.end) : '""'}`,
		`subject: ${q(s.subject)}`,
		...(s.activity ? [`activity: ${q(s.activity)}`] : []),
		`note: ${q(s.note)}`,
		`edited: ${s.edited ? "true" : "false"}`,
		"---",
		"",
		"",
	].join("\n");
}

export function appendHistory(text: string, line: string): string {
	const heading = "## Edit history";
	const body = text.replace(/\s*$/, "");
	if (text.includes(heading)) return `${body}\n${line}\n`;
	return `${body}\n\n${heading}\n\n${line}\n`;
}

/** Next session number for one day: highest existing number + 1. */
export function nextSessionNumber(sessions: { start: Date; session: number }[], date: string): number {
	let max = 0;
	for (const s of sessions) if (dayKey(s.start) === date) max = Math.max(max, s.session);
	return max + 1;
}

// ---- dashboard layout helpers (text transforms) ----

const CUSTOM_TITLES: Record<Section, string> = {
	timer: "Timer",
	stats: "Overview",
	graph: "Study time",
	subjects: "Subjects",
	heatmap: "Activity",
	sessions: "Sessions",
	tasks: "Tasks",
	data: "Data",
};

export function blockText(kind: string, id: string): string {
	return "```" + kind + "\nid: " + id + "\n```";
}

export function customLayout(id: string, sections: Section[] = ALL_SECTIONS): string {
	return sections.map((sec) => `## ${CUSTOM_TITLES[sec]}\n\n${blockText("study-" + sec, id)}\n`).join("\n");
}

export function parseId(source: string): string | null {
	const m = source.match(/^\s*id\s*:\s*["']?([A-Za-z0-9_-]+)["']?\s*$/im);
	return m ? m[1] : null;
}

/** Replace both legacy and current all-in-one blocks with separate blocks. */
export function convertToCustom(text: string): { text: string; count: number } {
	let count = 0;
	const out = text.replace(/```study-(?:dashboard|log)[ \t]*\n([\s\S]*?)```/g, (whole, body: string) => {
		const id = parseId(body);
		if (!id) return whole;
		count++;
		return customLayout(id).replace(/\n+$/, "\n");
	});
	return { text: out, count };
}

/** For custom layouts: which standard blocks are missing for each dashboard id. */
export function findMissing(text: string): { id: string; missing: Section[] }[] {
	const present = new Map<string, Set<Section>>();
	const re = /```study-(timer|stats|graph|subjects|heatmap|sessions|tasks|data)[ \t]*\n([\s\S]*?)```/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(text)) !== null) {
		const id = parseId(m[2]);
		if (!id) continue;
		const set = present.get(id) ?? new Set<Section>();
		set.add(m[1] as Section);
		present.set(id, set);
	}
	const result: { id: string; missing: Section[] }[] = [];
	for (const [id, set] of present) {
		const missing = ALL_SECTIONS.filter((s) => !set.has(s));
		if (missing.length) result.push({ id, missing });
	}
	return result;
}

export function slugify(name: string): string {
	const s = name
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return s || "study";
}

// ---- dashboard layout (rearranging the all-in-one dashboard) ----

export const DEFAULT_HALF: Section[] = ["graph", "subjects"];

const uniq = (a: Section[]): Section[] => [...new Set(a)];

/**
 * Turns a saved (possibly old or partial) layout into a complete one.
 * Unknown sections are dropped. Sections added by a newer plugin version are
 * slotted in after the section that precedes them by default, so updates still
 * show up in a customized dashboard.
 */
export function resolveLayout(saved?: Partial<Layout>): Layout {
	const known = new Set<Section>(ALL_SECTIONS);
	const order = uniq((saved?.order ?? []).filter((s) => known.has(s)));
	const added = ALL_SECTIONS.filter((s) => !order.includes(s));
	for (const s of added) {
		const idx = ALL_SECTIONS.indexOf(s);
		const prev = idx > 0 ? ALL_SECTIONS[idx - 1] : null;
		const pos = prev ? order.indexOf(prev) : -1;
		if (prev && pos === -1) order.push(s);
		else order.splice(pos + 1, 0, s);
	}
	const hidden = uniq((saved?.hidden ?? []).filter((s) => known.has(s)));
	const half = saved?.half ? uniq(saved.half.filter((s) => known.has(s))) : [...DEFAULT_HALF];
	if (saved?.half) {
		for (const s of added) if (DEFAULT_HALF.includes(s) && !half.includes(s)) half.push(s);
	}
	const spans = {} as Record<Section, number>;
	for (const s of ALL_SECTIONS) {
		const own = saved?.spans?.[s];
		spans[s] = own !== undefined ? snapSpan(own) : half.includes(s) ? 6 : 12;
	}
	return { order, hidden, half: ALL_SECTIONS.filter((s) => spans[s] === 6 && order.includes(s)), spans };
}

/** Sizes a block can take, in twelfths of the row. */
export const SPAN_CHOICES = [3, 4, 6, 8, 9, 12];

export function snapSpan(n: number): number {
	let best = 12;
	for (const c of SPAN_CHOICES) if (Math.abs(c - n) < Math.abs(best - n)) best = c;
	return best;
}

export function setSpan(l: Layout, s: Section, n: number): Layout {
	const span = snapSpan(n);
	const spans = { ...l.spans, [s]: span };
	return { ...l, spans, half: ALL_SECTIONS.filter((x) => spans[x] === 6) };
}

/** Move one step up or down, jumping over hidden sections. */
export function moveSection(l: Layout, s: Section, delta: -1 | 1): Layout {
	const order = [...l.order];
	const i = order.indexOf(s);
	if (i < 0) return l;
	let j = i + delta;
	while (j >= 0 && j < order.length && l.hidden.includes(order[j])) j += delta;
	if (j < 0 || j >= order.length) return l;
	[order[i], order[j]] = [order[j], order[i]];
	return { ...l, order };
}

/** Drag and drop: `from` takes the place of `target`. */
export function moveTo(l: Layout, from: Section, target: Section): Layout {
	const order = [...l.order];
	const fromIdx = order.indexOf(from);
	const toIdx = order.indexOf(target);
	if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return l;
	order.splice(fromIdx, 1);
	order.splice(toIdx, 0, from);
	return { ...l, order };
}

const toggle = (list: Section[], s: Section): Section[] =>
	list.includes(s) ? list.filter((x) => x !== s) : [...list, s];

export function toggleHidden(l: Layout, s: Section): Layout {
	return { ...l, hidden: toggle(l.hidden, s) };
}

export function toggleHalf(l: Layout, s: Section): Layout {
	return setSpan(l, s, l.spans[s] === 6 ? 12 : 6);
}

// ---- CSV export ----

const csvCell = (v: string | number): string => {
	const s = String(v);
	return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const CSV_HEADER = ["date", "session", "start", "end", "duration_min", "subject", "note", "edited", "activity"];

/** Every session as CSV (oldest first when the caller sorts that way). */
export function sessionsToCsv(
	sessions: Pick<Session, "start" | "end" | "session" | "subject" | "note" | "edited" | "activity">[]
): string {
	const lines = [CSV_HEADER.join(",")];
	for (const s of sessions) {
		lines.push(
			[
				dayKey(s.start),
				s.session,
				localStamp(s.start),
				s.end ? localStamp(s.end) : "",
				s.end ? minutesBetween(s.start, s.end) : "",
				s.subject,
				s.note,
				s.edited ? "true" : "false",
				s.activity ?? "",
			]
				.map(csvCell)
				.join(",")
		);
	}
	return lines.join("\n") + "\n";
}
