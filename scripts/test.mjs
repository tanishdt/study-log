// Tests for the pure logic (stats + edit/layout helpers). Run: npm test
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import esbuild from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = mkdtempSync(join(tmpdir(), "sd-test-"));

async function load(name) {
	const outfile = join(out, name + ".mjs");
	await esbuild.build({
		entryPoints: [join(root, "src", name + ".ts")],
		bundle: true,
		format: "esm",
		platform: "node",
		outfile,
		logLevel: "silent",
	});
	return import(pathToFileURL(outfile).href);
}

const stats = await load("stats");
const logic = await load("logic");
const tasks = await load("tasks");

let passed = 0;
const test = (name, fn) => {
	try {
		fn();
		passed++;
		console.log("ok  - " + name);
	} catch (e) {
		console.error("FAIL - " + name + "\n" + e.stack);
		process.exitCode = 1;
	}
};

const D = (y, m, d, h = 0, mi = 0, s = 0) => new Date(y, m - 1, d, h, mi, s);
const sess = (start, end, subject = "") => ({ start, end, subject, session: 1, note: "" });
const HOUR = 3600000;

const chart = await load("chart");

test("Study Log storage aliases preserve legacy references without colliding", () => {
	assert.equal(logic.studyLogSessionAlias("study-dashboard", ["study-dashboard"]), "study-log");
	assert.equal(logic.resolveStudyLogSessionId("study-log", ["study-dashboard"]), "study-dashboard");
	assert.equal(logic.studyLogSessionAlias("study-dashboard", ["study-dashboard", "study-log"]), "study-dashboard");
	assert.equal(logic.resolveStudyLogSessionId("study-log", ["study-dashboard", "study-log"]), "study-log");
	assert.equal(logic.studyLogPathName("Study Dashboard"), "Study Log");
	const original = "Heading\r\n```study-dashboard\r\nid: study-dashboard\r\n```\r\nTail";
	const changed = original.replace("```study-dashboard", "```study-log");
	assert.equal(logic.rebrandStudyLogNote(original, ["study-dashboard"]), changed);
	assert.equal(logic.rebrandStudyLogNote(original, ["other"]), original);
	assert.equal(logic.convertToCustom(changed.replaceAll("\r\n","\n")).count, 1);
});

test("Study Log updates only the old default title and cleans personal greetings", () => {
	assert.equal(logic.studyLogTitle("Study Dashboard"), "Study Log");
	assert.equal(logic.studyLogTitle("study-dashboard"), "Study Log");
	assert.equal(logic.studyLogTitle("My Study Dashboard"), "My Study Dashboard");
	assert.equal(logic.studyLogTitle("CFA revision"), "CFA revision");
	assert.equal(logic.greetingName("  Tanish "), "Tanish");
	assert.equal(logic.greetingName(undefined), "");
	assert.equal(logic.greetingName("  "), "");
});

test("study breakdown loads each persisted grouping and safely defaults", () => {
	for (const mode of ["subject", "activity", "both"]) assert.equal(stats.normalizeBreakdownMode(mode), mode);
	assert.equal(stats.normalizeBreakdownMode(undefined), "subject");
	assert.equal(stats.normalizeBreakdownMode("unknown"), "subject");
});

test("graph lines default on and saved choices are independent", () => {
	assert.deepEqual(chart.chartLines(), { goal: true, average: true });
	assert.deepEqual(chart.chartLines({ goal: false }), { goal: false, average: true });
	assert.deepEqual(chart.chartLines({ average: false }), { goal: true, average: false });
	assert.deepEqual(chart.chartLines({ goal: false, average: false }), { goal: false, average: false });
});

test("chart height defaults taller, clamps saved values, and uses slider steps", () => {
	assert.equal(chart.chartHeight(undefined), 200);
	assert.equal(chart.chartHeight(Number.NaN), 200);
	assert.equal(chart.chartHeight(-5), 100);
	assert.equal(chart.chartHeight(900), 420);
	assert.equal(chart.chartHeight(267), 270);
});

test("hours axis shows whole-hour ticks and covers the longest day or goal", () => {
	assert.deepEqual(chart.hoursAxis(0), { maxMs: HOUR, hours: [0, 1] });
	assert.deepEqual(chart.hoursAxis(10 * HOUR), { maxMs: 12 * HOUR, hours: [0, 3, 6, 9, 12] });
	assert.deepEqual(chart.hoursAxis(4.5 * HOUR), { maxMs: 6 * HOUR, hours: [0, 2, 4, 6] });
	assert.equal(chart.hoursAxis(25 * HOUR).maxMs >= 25 * HOUR, true);
});

test("today's average uses only completed sessions that started today", () => {
	const now = D(2026, 12, 9, 16);
	const first = sess(D(2026, 12, 9, 9), D(2026, 12, 9, 10));
	const second = sess(D(2026, 12, 9, 12), D(2026, 12, 9, 12, 30));
	const running = sess(D(2026, 12, 9, 15), null);
	const overnight = sess(D(2026, 12, 8, 23), D(2026, 12, 9, 2));
	const futureEnd = sess(D(2026, 12, 9, 15), D(2026, 12, 9, 17));
	assert.deepEqual(stats.completedSessionAverage([first, second, running, overnight, futureEnd], now), { count: 2, ms: 45 * 60_000 });
	assert.deepEqual(stats.completedSessionAverage([running, overnight], now), { count: 0, ms: 0 });
});

test("stamp round trip is local and exact", () => {
	const d = D(2026, 12, 9, 18, 30, 15);
	assert.equal(stats.localStamp(d), "2026-12-09T18:30:15");
	assert.equal(stats.parseStamp("2026-12-09T18:30:15").getTime(), d.getTime());
	assert.equal(stats.parseStamp("2026-12-09T18:30").getHours(), 18);
	assert.equal(stats.parseStamp(""), null);
	assert.equal(stats.parseStamp(null), null);
});

test("totals per day group by the start date", () => {
	const now = D(2026, 12, 9, 20);
	const totals = stats.totalsByDay(
		[
			sess(D(2026, 12, 9, 9), D(2026, 12, 9, 10)),
			sess(D(2026, 12, 9, 11), D(2026, 12, 9, 12, 30)),
			sess(D(2026, 12, 8, 23), D(2026, 12, 9, 1)),
		],
		now
	);
	assert.equal(totals.get("2026-12-09"), 2.5 * HOUR);
	assert.equal(totals.get("2026-12-08"), 2 * HOUR);
});

test("a running session counts up to now", () => {
	const now = D(2026, 12, 9, 10, 30);
	const totals = stats.totalsByDay([sess(D(2026, 12, 9, 10), null)], now);
	assert.equal(totals.get("2026-12-09"), 30 * 60000);
});

test("week starts on Monday or Sunday", () => {
	const wed = D(2026, 12, 9, 15); // Wednesday
	assert.equal(stats.dayKey(stats.startOfWeek(wed, 1)), "2026-12-07");
	assert.equal(stats.dayKey(stats.startOfWeek(wed, 0)), "2026-12-06");
	const sun = D(2026, 12, 13);
	assert.equal(stats.dayKey(stats.startOfWeek(sun, 1)), "2026-12-07");
});

test("sumRange is inclusive and supports open ends", () => {
	const totals = new Map([
		["2026-12-01", 1],
		["2026-12-05", 2],
		["2026-12-09", 4],
	]);
	assert.equal(stats.sumRange(totals, D(2026, 12, 5), null), 6);
	assert.equal(stats.sumRange(totals, D(2026, 12, 9), D(2026, 12, 9)), 4);
	assert.equal(stats.sumRange(totals, null, null), 7);
});

test("streak: continues through today, survives an unfinished today, breaks on gaps", () => {
	const min = 30 * 60000;
	const day = (d) => [`2026-12-${String(d).padStart(2, "0")}`, HOUR];
	const today = D(2026, 12, 9, 12);

	assert.deepEqual(stats.streaks(new Map([day(7), day(8), day(9)]), today, min), { current: 3, best: 3 });
	// nothing logged yet today: streak from yesterday stays alive
	assert.deepEqual(stats.streaks(new Map([day(7), day(8)]), today, min), { current: 2, best: 2 });
	// missed yesterday: streak is over
	assert.deepEqual(stats.streaks(new Map([day(5), day(6), day(7), day(9)]), today, min), { current: 1, best: 3 });
	assert.deepEqual(stats.streaks(new Map([day(5), day(6)]), today, min), { current: 0, best: 2 });
	// below the minimum doesn't count
	assert.deepEqual(stats.streaks(new Map([["2026-12-09", 10 * 60000]]), today, min), { current: 0, best: 0 });
	// month boundary
	const t2 = D(2027, 1, 2, 9);
	assert.equal(
		stats.streaks(new Map([["2026-12-31", HOUR], ["2027-01-01", HOUR], ["2027-01-02", HOUR]]), t2, min).current,
		3
	);
});

test("subject breakdown: totals, distinct days, range filter, no-subject bucket", () => {
	const now = D(2026, 12, 9, 20);
	const rows = stats.subjectBreakdown(
		[
			sess(D(2026, 12, 9, 9), D(2026, 12, 9, 10), "Ethics"),
			sess(D(2026, 12, 9, 11), D(2026, 12, 9, 12), "Ethics"),
			sess(D(2026, 12, 8, 9), D(2026, 12, 8, 9, 30), "FRA"),
			sess(D(2026, 12, 8, 14), D(2026, 12, 8, 15), ""),
			sess(D(2026, 11, 1, 9), D(2026, 11, 1, 10), "Ethics"),
		],
		D(2026, 12, 1),
		now
	);
	assert.deepEqual(
		rows.map((r) => [r.subject, r.ms / 60000, r.days, r.sessions]),
		[
			["Ethics", 120, 1, 2],
			["No subject", 60, 1, 1],
			["FRA", 30, 1, 1],
		]
	);
	const allTime = stats.subjectBreakdown([sess(D(2026, 11, 1, 9), D(2026, 11, 1, 10), "Ethics")], null, now);
	assert.equal(allTime.length, 1);
});

test("lastNDays has n entries ending today", () => {
	const days = stats.lastNDays(new Map([["2026-12-09", 5]]), 14, D(2026, 12, 9, 12));
	assert.equal(days.length, 14);
	assert.equal(days[13].key, "2026-12-09");
	assert.equal(days[13].ms, 5);
	assert.equal(days[0].key, "2026-11-26");
});

test("formatting", () => {
	assert.equal(stats.formatDuration(0), "0m");
	assert.equal(stats.formatDuration(10000), "<1m");
	assert.equal(stats.formatDuration(45 * 60000), "45m");
	assert.equal(stats.formatDuration(65 * 60000), "1h 05m");
	assert.equal(stats.formatClock(3725000), "01:02:05");
});

test("session numbering restarts each day and fills from the highest number", () => {
	const existing = [
		{ start: D(2026, 12, 9, 9), session: 1 },
		{ start: D(2026, 12, 9, 11), session: 2 },
		{ start: D(2026, 12, 8, 9), session: 5 },
	];
	assert.equal(logic.nextSessionNumber(existing, "2026-12-09"), 3);
	assert.equal(logic.nextSessionNumber(existing, "2026-12-10"), 1);
	assert.equal(logic.nextSessionNumber(existing, "2026-12-08"), 6);
});

test("edit plan: no changes", () => {
	const s = sess(D(2026, 12, 9, 18, 0, 20), D(2026, 12, 9, 19, 0, 40), "Ethics");
	s.note = "ch 1";
	const p = logic.planEdit(s, { date: "2026-12-09", startTime: "18:00", endTime: "19:00", subject: "Ethics", note: "ch 1" });
	assert.deepEqual(p.changes, []);
	assert.equal(p.start, s.start); // seconds preserved
	assert.equal(p.end, s.end);
});

test("edit plan: time change records old and new", () => {
	const s = sess(D(2026, 12, 9, 18, 0), D(2026, 12, 9, 19, 0), "Ethics");
	s.note = "";
	const p = logic.planEdit(s, { date: "2026-12-09", startTime: "18:15", endTime: "19:30", subject: "Ethics", note: "" });
	assert.deepEqual(p.changes, ["start: 18:00 → 18:15", "end: 19:00 → 19:30"]);
	assert.equal(p.dateChanged, false);
});

test("edit plan: date change, midnight crossing, running session, stopping", () => {
	const s = sess(D(2026, 12, 9, 22, 0), D(2026, 12, 9, 23, 0), "A");
	s.note = "";
	const moved = logic.planEdit(s, { date: "2026-12-08", startTime: "22:00", endTime: "01:00", subject: "A", note: "" });
	assert.equal(moved.dateChanged, true);
	assert.equal(stats.dayKey(moved.end), "2026-12-09"); // ends after midnight
	assert.ok(moved.changes[0].startsWith("date: 2026-12-09 → 2026-12-08"));

	const running = sess(D(2026, 12, 9, 22, 0), null, "A");
	running.note = "";
	const stopped = logic.planEdit(running, { date: "2026-12-09", startTime: "22:00", endTime: "23:10", subject: "A", note: "" });
	assert.deepEqual(stopped.changes, ["end: running → 23:10"]);
	const back = logic.planEdit(s, { date: "2026-12-09", startTime: "22:00", endTime: "", subject: "A", note: "" });
	assert.equal(back.end, null);
});

test("edit plan: subject and note changes", () => {
	const s = sess(D(2026, 12, 9, 9), D(2026, 12, 9, 10), "");
	s.note = "old";
	const p = logic.planEdit(s, { date: "2026-12-09", startTime: "09:00", endTime: "10:00", subject: "FRA", note: "new" });
	assert.deepEqual(p.changes, ['subject: (empty) → "FRA"', 'note: "old" → "new"']);
});

test("edit history is appended under one heading", () => {
	const a = logic.appendHistory("---\nx: 1\n---\n\n", "- one");
	assert.ok(a.endsWith("## Edit history\n\n- one\n"));
	const b = logic.appendHistory(a, "- two");
	assert.equal(b.split("## Edit history").length, 2);
	assert.ok(b.endsWith("- one\n- two\n"));
});

test("session note frontmatter is valid and quotes user text", () => {
	const text = logic.buildContent({
		dashboardId: "cfa",
		session: 2,
		start: D(2026, 12, 9, 18, 0),
		end: null,
		subject: 'Ethics: "Part" 1',
		note: "line # with: colon",
		edited: false,
	});
	assert.ok(text.startsWith("---\ndashboard: \"cfa\"\nsession: 2\ndate: 2026-12-09\n"));
	assert.ok(text.includes('subject: "Ethics: \\"Part\\" 1"'));
	assert.ok(text.includes('end: ""'));
	assert.ok(text.includes('start: "2026-12-09T18:00:00"'));
});

test("convert to custom blocks and add missing ones later", () => {
	const note = "# Dash\n\n```study-dashboard\nid: cfa\n```\n\nafter";
	const conv = logic.convertToCustom(note);
	assert.equal(conv.count, 1);
	assert.ok(!conv.text.includes("study-dashboard"));
	for (const k of ["timer", "stats", "graph", "subjects", "heatmap", "sessions", "tasks", "data"]) {
		assert.ok(conv.text.includes("```study-" + k + "\nid: cfa\n```"), k);
	}
	assert.ok(conv.text.endsWith("after"));
	assert.deepEqual(logic.findMissing(conv.text), []);

	// simulate an older custom layout that lacks the graph block
	const old = conv.text.replace(/## Study time\n\n```study-graph\nid: cfa\n```\n/, "");
	assert.deepEqual(logic.findMissing(old), [{ id: "cfa", missing: ["graph"] }]);
	// untouched when no id
	assert.equal(logic.convertToCustom("```study-dashboard\n```").count, 0);
});

test("ids and slugs", () => {
	assert.equal(logic.parseId("id: cfa-l1\n"), "cfa-l1");
	assert.equal(logic.parseId('ID: "ca_final"'), "ca_final");
	assert.equal(logic.parseId("nothing"), null);
	assert.equal(logic.slugify("CA Finals 2027!"), "ca-finals-2027");
	assert.equal(logic.slugify("???"), "study");
});


test("subject colors are stable, case-insensitive and empty means none", () => {
	assert.equal(stats.subjectHue(""), null);
	assert.equal(stats.subjectHue("  "), null);
	assert.equal(stats.subjectHue("Ethics"), stats.subjectHue("ethics"));
	assert.equal(stats.subjectColor("Ethics"), stats.subjectColor("ETHICS"));
	assert.match(stats.subjectColor("FRA"), /^hsl\(\d+ 68% 56%\)$/);
	assert.equal(stats.subjectColor(""), "var(--text-faint)");
	assert.equal(stats.labelColor("No subject"), "var(--text-faint)");
});

test("per-day per-subject totals", () => {
	const now = D(2026, 12, 9, 20);
	const m = stats.daySubjectMs(
		[
			sess(D(2026, 12, 9, 9), D(2026, 12, 9, 10), "Ethics"),
			sess(D(2026, 12, 9, 11), D(2026, 12, 9, 11, 30), "Ethics"),
			sess(D(2026, 12, 9, 12), D(2026, 12, 9, 13), ""),
		],
		now
	);
	const day = m.get("2026-12-09");
	assert.equal(day.get("Ethics"), 1.5 * HOUR);
	assert.equal(day.get("No subject"), HOUR);
});

test("week and month comparisons use the same stretch of the previous period", () => {
	const wed = D(2026, 12, 9, 12); // Monday-start week => Mon, Tue, Wed elapsed
	const totals = new Map([
		["2026-12-07", HOUR],
		["2026-12-08", HOUR],
		["2026-12-09", HOUR],
		["2026-11-30", 2 * HOUR],
		["2026-12-01", HOUR],
		["2026-12-02", HOUR],
		["2026-12-03", 5 * HOUR], // later in the previous week: must not count
	]);
	const w = stats.weekToDate(totals, wed, 1);
	assert.equal(w.cur, 3 * HOUR);
	assert.equal(w.prev, 4 * HOUR);
	assert.equal(stats.pctChange(w.cur, w.prev), -25);

	// 31 March compared with all of February (28 days in 2026)
	const mar31 = D(2026, 3, 31, 12);
	const mt = new Map([
		["2026-02-28", HOUR],
		["2026-03-01", HOUR],
		["2026-03-31", 2 * HOUR],
	]);
	const m = stats.monthToDate(mt, mar31);
	assert.equal(m.cur, 3 * HOUR);
	assert.equal(m.prev, HOUR);
	assert.equal(stats.pctChange(m.cur, m.prev), 200);
	assert.equal(stats.pctChange(5, 0), null);
});

test("heatmap levels follow the daily goal", () => {
	const goal = 2 * HOUR;
	assert.equal(stats.heatLevel(0, goal), 0);
	assert.equal(stats.heatLevel(10 * 60000, goal), 1);
	assert.equal(stats.heatLevel(45 * 60000, goal), 2);
	assert.equal(stats.heatLevel(60 * 60000, goal), 3);
	assert.equal(stats.heatLevel(90 * 60000, goal), 4);
	assert.equal(stats.heatLevel(2 * HOUR, goal), 5);
	assert.equal(stats.heatLevel(5 * HOUR, goal), 5);
});


test("tasks: legacy custom layout can append only the task block", () => {
	const complete = logic.customLayout("cfa");
	const old = complete.replace(/## Tasks\n\n```study-tasks\nid: cfa\n```\n/, "");
	assert.deepEqual(logic.findMissing(old), [{ id: "cfa", missing: ["tasks"] }]);
	assert.deepEqual(logic.findMissing(old + logic.customLayout("cfa", ["tasks"])), []);
});

test("tasks: trim inputs, validate calendar day and retain optional fields", () => {
	assert.deepEqual(tasks.cleanTaskInput({ title: "  Quant  ", subject: " Maths ", note: " Chap 1 ", due: "2028-02-29" }),
		{ title: "Quant", subject: "Maths", note: "Chap 1", due: "2028-02-29" });
	assert.equal(tasks.cleanTaskInput({ title: "x", due: "2027-02-29" }).due, "");
	assert.equal(tasks.cleanTaskInput({ title: "   " }).title, "");
	assert.equal(tasks.cleanTaskInput({ title: "a".repeat(200) }).title.length, 180);
});

test("tasks: invalid records do not break old dashboards and ids are stable", () => {
	const current = { id: "t1", title: "A", createdAt: "2026-12-19T00:00:00Z", completedAt: null };
	assert.deepEqual(tasks.normalizeTasks(undefined), []);
	const res = tasks.normalizeTasks([null, current, { ...current, title: "duplicate" }, { id: "t2", title: " " }]);
	assert.deepEqual(res, [{ ...current, subject: "", note: "", due: "" }]);
});

test("tasks: task filters and due order do not mutate the saved list", () => {
	const a = { id: "a", title: "No due", createdAt: "2026-12-19T00:00:00Z", completedAt: null, due: "" };
	const b = { ...a, id: "b", title: "Tomorrow", due: "2026-12-20" };
	const c = { ...a, id: "c", title: "Done", completedAt: "2026-12-19T12:00:00Z" };
	const d = { ...a, id: "d", title: "Today", due: "2026-12-19" };
	assert.deepEqual(tasks.visibleTasks([a, b, c, d], "open").map((t) => t.id), ["d","b","a"]);
	assert.deepEqual(tasks.visibleTasks([a, b, c, d], "done").map((t) => t.id), ["c"]);
	assert.deepEqual(tasks.visibleTasks([a, b, c, d], "all").map((t) => t.id), ["d","b","a","c"]);
});

test("layout: defaults, old layouts get new sections in a sensible place, unknown ones dropped", () => {
	const d = logic.resolveLayout(undefined);
	assert.deepEqual(d.order, ["timer", "stats", "graph", "subjects", "heatmap", "sessions", "tasks", "data"]);
	assert.deepEqual(d.hidden, []);
	assert.deepEqual(d.half, ["graph", "subjects"]);

	// a layout saved before the heatmap existed, with a junk entry
	const old = logic.resolveLayout({
		order: ["sessions", "timer", "stats", "graph", "subjects", "bogus"],
		hidden: ["bogus", "stats"],
		half: ["graph"],
	});
	assert.deepEqual(old.order, ["sessions", "tasks", "data", "timer", "stats", "graph", "subjects", "heatmap"]);
	assert.deepEqual(old.hidden, ["stats"]);
	assert.deepEqual(old.half, ["graph"]); // user's own choice kept
});

test("layout: move up/down skips hidden sections, drag moves to the target slot", () => {
	const base = logic.resolveLayout(undefined);
	const l = { ...base, hidden: ["graph"] };
	assert.deepEqual(logic.moveSection(l, "stats", 1).order, ["timer", "subjects", "graph", "stats", "heatmap", "sessions", "tasks", "data"]);
	assert.equal(logic.moveSection(base, "timer", -1), base); // already first
	assert.equal(logic.moveSection(base, "data", 1), base); // already last
	assert.deepEqual(logic.moveTo(base, "timer", "graph").order, ["stats", "graph", "timer", "subjects", "heatmap", "sessions", "tasks", "data"]);
	assert.deepEqual(logic.moveTo(base, "sessions", "stats").order, ["timer", "sessions", "stats", "graph", "subjects", "heatmap", "tasks", "data"]);
});

test("layout: hide and half-width toggles", () => {
	let l = logic.resolveLayout(undefined);
	l = logic.toggleHidden(l, "heatmap");
	assert.deepEqual(l.hidden, ["heatmap"]);
	l = logic.toggleHidden(l, "heatmap");
	assert.deepEqual(l.hidden, []);
	l = logic.toggleHalf(l, "heatmap");
	assert.ok(l.half.includes("heatmap"));
	l = logic.toggleHalf(l, "graph");
	assert.ok(!l.half.includes("graph"));
});

test("CSV export quotes commas, quotes and newlines; running sessions have no end", () => {
	const mk = (o) => ({ session: 1, start: new Date(2026, 11, 9, 9, 0), end: new Date(2026, 11, 9, 10, 30), subject: "Quants", note: "", edited: false, ...o });
	const csv = logic.sessionsToCsv([
		mk({ note: 'ratios, "hard" ones\nretry', edited: true }),
		mk({ session: 2, end: null, subject: "" }),
	]);
	const lines = csv.split("\n");
	assert.equal(lines[0], "date,session,start,end,duration_min,subject,note,edited,activity");
	assert.ok(csv.includes('"ratios, ""hard"" ones\nretry"'));
	assert.ok(csv.includes("2026-12-09,1,2026-12-09T09:00:00,2026-12-09T10:30:00,90,Quants"));
	assert.ok(csv.includes("2026-12-09,2,2026-12-09T09:00:00,,,,,false"));
	assert.ok(csv.endsWith("\n"));
});

test("layout: block sizes snap to allowed widths and stay in sync with half", () => {
	let l = logic.resolveLayout(undefined);
	assert.equal(l.spans.graph, 6);
	assert.equal(l.spans.sessions, 12);
	l = logic.setSpan(l, "sessions", 7); // between 6 and 8, nearest is 6 or 8
	assert.ok([6, 8].includes(l.spans.sessions));
	l = logic.setSpan(l, "stats", 5);
	assert.ok([4, 6].includes(l.spans.stats));
	l = logic.setSpan(l, "stats", 100);
	assert.equal(l.spans.stats, 12);
	l = logic.setSpan(l, "stats", 4);
	assert.equal(l.spans.stats, 4);
	assert.ok(!l.half.includes("stats"));
	l = logic.setSpan(l, "stats", 6);
	assert.ok(l.half.includes("stats"));
	// saved layouts round-trip, and old ones without spans fall back to half
	const re = logic.resolveLayout(l);
	assert.deepEqual(re.spans, l.spans);
	assert.equal(logic.resolveLayout({ half: ["heatmap"] }).spans.heatmap, 6);
});

test("subject breakdown: today and yesterday windows", () => {
	const now = new Date(2026, 11, 11, 15, 0);
	const mk = (d, h, subject, mins) => ({ start: new Date(2026, 11, d, h, 0), end: new Date(2026, 11, d, h, mins), subject, note: "", session: 1, edited: false });
	const list = [mk(11, 9, "Quants", 60), mk(11, 11, "Quants", 30), mk(11, 13, "Ethics", 15), mk(10, 9, "Equity", 45), mk(9, 9, "Equity", 20)];
	const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
	const t0 = startOfDay(now), y0 = new Date(2026, 11, 10);
	const today = stats.subjectBreakdown(list, t0, now);
	assert.deepEqual(today.map((r) => [r.subject, r.ms / 60000, r.sessions]), [["Quants", 90, 2], ["Ethics", 15, 1]]);
	const yest = stats.subjectBreakdown(list, y0, now, t0);
	assert.deepEqual(yest.map((r) => [r.subject, r.ms / 60000]), [["Equity", 45]]);
	assert.equal(stats.subjectBreakdown(list, null, now).length, 3);
});

test("dated recurring study goals and a one-day override preserve history", () => {
	const defaults = { "2026-01-01": 300, "2026-03-01": 480, "2026-05-01": 600 };
	const overrides = { "2026-04-12": 120 };
	const goal = (day) => stats.goalForDay(day, overrides, undefined, defaults);
	assert.equal(goal("2026-02-28"), 300);
	assert.equal(goal("2026-03-01"), 480);
	assert.equal(goal("2026-04-12"), 120);
	assert.equal(goal("2026-04-13"), 480);
	assert.equal(goal("2026-05-01"), 600);
	assert.equal(goal("2025-12-31"), null);
	const before = stats.dailyGoalProgress(4.5 * HOUR, goal("2026-04-11"));
	overrides["2026-04-12"] = 60;
	assert.deepEqual(stats.dailyGoalProgress(4.5 * HOUR, goal("2026-04-11")), { level: 3, percent: 56.2 });
	assert.deepEqual(stats.dailyGoalProgress(4.5 * HOUR, goal("2026-04-11")), before);
});

test("dashboard default, date overrides, unscored dates, and actual percentages", () => {
	const global = { "2026-03-01": 480, "2026-05-01": 720 };
	const own = { "2026-04-01": 300 };
	const daily = { "2026-05-02": 0 };
	assert.equal(stats.goalForDay("2026-03-31", daily, own, global), 480);
	assert.equal(stats.goalForDay("2026-05-01", daily, own, global), 300);
	assert.equal(stats.goalForDay("2026-05-02", daily, own, global), 0);
	assert.equal(stats.goalForDay("2026-05-03", daily, own, global), 300);
	assert.deepEqual(stats.dailyGoalProgress(5 * HOUR, 0), { level: 0, percent: null });
	assert.deepEqual(stats.dailyGoalProgress(5 * HOUR, null), { level: 0, percent: null });
	assert.deepEqual(stats.dailyGoalProgress(0, 480), { level: 0, percent: 0 });
	assert.deepEqual(stats.dailyGoalProgress(3 * HOUR, 120), { level: 5, percent: 150 });
	assert.deepEqual(stats.dailyGoalProgress(8 * HOUR - 1000, 480), { level: 4, percent: 99.9 });
});

test("goal hour inputs preserve stored minutes and support fractional hours", () => {
	for (let minutes = 0; minutes <= 1500; minutes++) {
		assert.equal(stats.goalMinutesFromHours(stats.goalHoursInput(minutes)), minutes);
	}
	assert.equal(stats.goalMinutesFromHours("7.5"), 450);
	assert.equal(stats.goalMinutesFromHours(" 7,5 "), 450);
	assert.equal(stats.goalMinutesFromHours(".25"), 15);
	assert.equal(stats.goalMinutesFromHours("0"), 0);
	for (const invalid of ["", "-1", "NaN", "2h", "1.2.3", "1e2", "0x1", "9007199254740991"]) {
		assert.equal(stats.goalMinutesFromHours(invalid), null);
	}
});

const heatmap = await load("heatmap");
test("heatmap uses the original defaults and validates custom cutoffs and colors", () => {
	const bands = heatmap.heatBands();
	assert.deepEqual(bands.map(b => b.minPercent), [0, 25, 50, 75, 100]);
	bands[2] = { minPercent: 60, color: "#123ABC" };
	assert.equal(heatmap.validHeatBands(bands), true);
	assert.deepEqual(stats.dailyGoalProgress(3 * HOUR, 360, bands), { level: 2, percent: 50 });
	assert.deepEqual(stats.dailyGoalProgress(3.6 * HOUR, 360, bands), { level: 3, percent: 60 });
	assert.deepEqual(stats.dailyGoalProgress(3 * HOUR, null, bands), { level: 0, percent: null });
	assert.equal(heatmap.bandLabel(25, 60), "25–59%");
	assert.equal(heatmap.bandLabel(100), "100%+");
	assert.equal(heatmap.heatBands()[2].minPercent, 50);
	bands[2].minPercent = 25;
	assert.equal(heatmap.validHeatBands(bands), false);
	bands[2] = { minPercent: 60, color: "red" };
	assert.equal(heatmap.validHeatBands(bands), false);
	assert.deepEqual(heatmap.heatBands(bands), heatmap.heatBands());
	assert.equal(heatmap.validHeatBands(Array(5)), false);
});

test("overview averages only distinct dates with time in the chosen period", () => {
	const today = D(2026, 12, 9, 18);
	const totals = stats.totalsByDay([
		sess(D(2026, 11, 30, 9), D(2026, 11, 30, 10)),
		sess(D(2026, 12, 1, 9), D(2026, 12, 1, 11)),
		sess(D(2026, 12, 7, 9), D(2026, 12, 7, 10)),
		sess(D(2026, 12, 7, 11), D(2026, 12, 7, 14)),
		sess(D(2026, 12, 8, 9), D(2026, 12, 8, 9)),
		sess(D(2026, 12, 10, 9), D(2026, 12, 10, 12)),
	], today);
	assert.deepEqual(stats.loggedDayStats(totals, stats.startOfWeek(today, 1), today), { days: 1, averageMs: 4 * HOUR });
	assert.deepEqual(stats.loggedDayStats(totals, D(2026, 12, 1), today), { days: 2, averageMs: 3 * HOUR });
	assert.deepEqual(stats.loggedDayStats(totals, D(2026, 12, 8), today), { days: 0, averageMs: null });
});




test("session activity is optional and can be changed or cleared without touching dates or subjects", () => {
 const s = sess(D(2026, 12, 9, 9), D(2026, 12, 9, 10), "Quant");
 s.note = "";
 const input = {date:"2026-12-09",startTime:"09:00",endTime:"10:00",subject:"Quant",note:""};
 assert.deepEqual(logic.planEdit(s,input).changes,[]);
 const plan = logic.planEdit(s,{...input,activity:"  Solved questions  "});
 assert.equal(plan.start,s.start);
 assert.equal(plan.subject,"Quant");
 assert.equal(plan.activity,"Solved questions");
 assert.deepEqual(plan.changes,['activity: (empty) → "Solved questions"']);
 s.activity=plan.activity;
 assert.equal(logic.planEdit(s,input).activity,"Solved questions");
 assert.equal(logic.planEdit(s,{...input,activity:""}).activity,"");
 assert.ok(logic.buildContent({...s,dashboardId:"cfa",session:1,edited:false}).includes('activity: "Solved questions"'));
 assert.ok(logic.sessionsToCsv([{...s,session:1,edited:false}]).includes('false,Solved questions'));
 assert.ok(!logic.buildContent({...s,activity:"",dashboardId:"cfa",session:1,edited:false}).includes("activity:"));
});

const breakdownNow = D(2026, 12, 19, 12);
const breakdownDay = D(2026, 12, 19);
const breakdownEnd = D(2026, 12, 20);
const breakdownInput = [
	{ ...sess(D(2026, 12, 19, 8), D(2026, 12, 19, 9), "Quant"), activity: " Lectures " },
	{ ...sess(D(2026, 12, 19, 9), D(2026, 12, 19, 9, 30), "Quant"), activity: "Questions" },
	{ ...sess(D(2026, 12, 19, 10), D(2026, 12, 19, 10, 30), "Ethics"), activity: "Lectures" },
	sess(D(2026, 12, 19, 11, 45), null, "Ethics"),
	{ ...sess(D(2026, 12, 18, 23), D(2026, 12, 19, 1), "Quant"), activity: "Questions" },
	{ ...sess(D(2026, 12, 20, 9), D(2026, 12, 20, 10), "Quant"), activity: "Lectures" },
];
const view = (mode, subject = null, activity = null) =>
	stats.studyBreakdown(breakdownInput, breakdownDay, breakdownEnd, breakdownNow, mode, { subject, activity });
const pairs = (rows) => rows.map(({ label, ms }) => [label, ms / 60000]);

test("activity totals combine subjects and include older untagged sessions", () => {
	assert.deepEqual(pairs(view("activity")), [["Lectures", 90], ["Questions", 30], ["No activity", 15]]);
	assert.deepEqual(pairs(view("subject")), [["Quant", 90], ["Ethics", 45]]);
});

test("combined view nests the activity totals and does not double-count", () => {
	const rows = view("both");
	assert.deepEqual(pairs(rows), [["Quant", 90], ["Ethics", 45]]);
	assert.deepEqual(pairs(rows[0].children), [["Lectures", 60], ["Questions", 30]]);
	assert.deepEqual(pairs(rows[1].children), [["Lectures", 30]]);
	assert.equal(rows[1].sessions, 2);
	assert.equal(rows.reduce((sum, row) => sum + row.ms, 0) / 60000, 135);
});

test("subjects with only untagged time have no children, including under the no-activity filter", () => {
	const readings = stats.studyBreakdown([
		{ ...sess(D(2026, 12, 19, 10), D(2026, 12, 19, 10, 20), "Reading"), activity: "   " },
		sess(D(2026, 12, 19, 10, 20), D(2026, 12, 19, 10, 35), "Reading"),
	], breakdownDay, breakdownEnd, breakdownNow, "both", { subject: null, activity: null });
	assert.deepEqual(pairs(readings), [["Reading", 35]]);
	assert.deepEqual(readings[0].children, []);
	assert.deepEqual(view("both", "Ethics", "No activity")[0].children, []);
});

test("subject and activity filters work independently and intersect", () => {
	assert.deepEqual(pairs(view("activity", "Ethics")), [["Lectures", 30], ["No activity", 15]]);
	assert.deepEqual(pairs(view("subject", null, "Lectures")), [["Quant", 60], ["Ethics", 30]]);
	assert.deepEqual(pairs(view("both", "Quant", "Lectures")), [["Quant", 60]]);
	assert.deepEqual(pairs(view("both", "Ethics", "No activity")), [["Ethics", 15]]);
	assert.deepEqual(view("both", "Ethics", "Questions"), []);
	const yesterday = stats.studyBreakdown(breakdownInput, D(2026, 12, 18), breakdownDay, breakdownNow, "both", { subject: null, activity: null });
	assert.deepEqual(pairs(yesterday[0].children), [["Questions", 120]]);
});

console.log(`\n${passed} passed`);
