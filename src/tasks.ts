import type { StudyTask } from "./types";

export type TaskFilter = "open" | "done" | "all";
export type TaskInput = Pick<StudyTask, "title" | "subject" | "due" | "note">;
export const TASK_TITLE_MAX = 180;
export const TASK_NOTE_MAX = 4000;

export function cleanTaskInput(input: Partial<TaskInput>): TaskInput {
	const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
	const due = text(input.due);
	const stamp = /^\d{4}-\d{2}-\d{2}$/.test(due) ? Date.parse(due + "T00:00:00Z") : NaN;
	return {
		title: text(input.title).slice(0, TASK_TITLE_MAX),
		subject: text(input.subject),
		due: Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === due ? due : "",
		note: text(input.note).slice(0, TASK_NOTE_MAX),
	};
}

export function normalizeTasks(value: unknown): StudyTask[] {
	if (!Array.isArray(value)) return [];
	const out: StudyTask[] = [];
	const ids = new Set<string>();
	const timestamp = (x: unknown): x is string => typeof x === "string" && Number.isFinite(Date.parse(x));
	for (const row of value) {
		if (!row || typeof row !== "object" || typeof row.id !== "string" || !row.id || ids.has(row.id)) continue;
		const input = cleanTaskInput(row);
		if (!input.title) continue;
		ids.add(row.id);
		out.push({
			...input, id: row.id,
			createdAt: timestamp(row.createdAt) ? row.createdAt : "",
			completedAt: timestamp(row.completedAt) ? row.completedAt : null,
		});
	}
	return out;
}

export function visibleTasks(tasks: StudyTask[], filter: TaskFilter): StudyTask[] {
	return tasks.filter((t) => filter === "all" || Boolean(t.completedAt) === (filter === "done")).sort((a, b) => {
		if (a.completedAt && b.completedAt) return Date.parse(b.completedAt) - Date.parse(a.completedAt);
		if (a.completedAt || b.completedAt) return a.completedAt ? 1 : -1;
		return (a.due || "9999-99-99").localeCompare(b.due || "9999-99-99") ||
			(Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
	});
}
