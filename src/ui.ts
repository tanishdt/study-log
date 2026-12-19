import { CHART_HEIGHT, hoursAxis, type ChartLine } from "./chart";
import { bandLabel } from "./heatmap";
import { applyDashboardWidth, watchDashboardWidth } from "./pane-width";
import { MarkdownRenderChild, Notice, setIcon } from "obsidian";
import type StudyDashboardPlugin from "./main";
import type { Layout, Section, Session, StudyTask } from "./types";
import { NO_ACTIVITY, NO_SUBJECT } from "./types";
import { TASK_TITLE_MAX, visibleTasks, type TaskFilter } from "./tasks";
import {
	addDays,
	startOfDay,
	dayKey,
	daySubjectMs,
	formatClock,
	formatDuration,
	dailyGoalProgress,
	completedSessionAverage,
	labelColor,
	lastNDays,
	loggedDayStats,
	monthToDate,
	pctChange,
	sessionMs,
	startOfWeek,
	streaks,
	breakdownActivity,
	breakdownSubject,
	studyBreakdown,
	normalizeBreakdownMode,
	type BreakdownRow,
	subjectColor,
	totalsByDay,
	weekToDate,
} from "./stats";
import { greetingName, studyLogTitle, moveSection, moveTo, setSpan, toggleHidden } from "./logic";
import { ConfirmModal, DataModal, EditSessionModal, HeatmapModal, PromptModal, StudyGoalModal, StudyTaskModal, SubjectsModal } from "./modals";

type Range = "today" | "yesterday" | "week" | "month" | "all";
type GraphDays = 7 | 14 | 30;

const SVG_NS = "http://www.w3.org/2000/svg";
const SESSIONS_SHOWN = 10;
const HEATMAP_WEEKS = 26;
const SECTION_NAMES: Record<Section, string> = {
	timer: "Timer",
	stats: "Overview",
	graph: "Study time graph",
	subjects: "Study breakdown",
	heatmap: "Activity",
	sessions: "Sessions",
	tasks: "Tasks",
	data: "Data",
};

const goalLabel = (min: number): string =>
	min >= 60 && min % 60 === 0 ? `${min / 60}h` : min > 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`;

const snapSpanLocal = (n: number): number => [3, 4, 6, 8, 9, 12].reduce((b, c) => (Math.abs(c - n) < Math.abs(b - n) ? c : b), 12);

const fmtTime = (d: Date): string => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

function greeting(now: Date): string {
	const h = now.getHours();
	if (h < 5) return "Burning the midnight oil";
	if (h < 12) return "Good morning";
	if (h < 17) return "Good afternoon";
	return "Good evening";
}

function dayLabel(d: Date, now: Date): string {
	if (dayKey(d) === dayKey(now)) return "Today";
	if (dayKey(d) === dayKey(addDays(now, -1))) return "Yesterday";
	return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
}

function dateFromKey(key: string): Date {
	const [y, m, d] = key.split("-").map(Number);
	return new Date(y, m - 1, d);
}

export class DashboardBlock extends MarkdownRenderChild {
	private range: Range = "today";
	private breakdownFilters = { subject: null as string | null, activity: null as string | null };
	private graphDays: GraphDays = 14;
	private heatmapFocus: string | null = null;
	private showAll = false;
	private clockEl: HTMLElement | null = null;
	private runningStart: Date | null = null;
	private lastMinute = -1;
	private draftSubject: string;
	private draftActivity: string | undefined;
	private draftNote = "";
	private draftTask = "";
	private taskFilter: TaskFilter = "open";
	private addingTask = false;
	private pending = 0;
	private animate = true; // grow-in animation on the first draw only
	private editing = false; // layout editing mode (all-in-one dashboard only)
	private dragging: Section | null = null;
	private justChanged: Section | null = null; // gets a little "pop" after it is moved or resized

	constructor(
		el: HTMLElement,
		private plugin: StudyDashboardPlugin,
		private dashId: string,
		private sections: Section[],
		private full = false
	) {
		super(el);
		this.draftSubject = plugin.getDashboard(dashId).lastSubject;
	}

	onload(): void {
		this.render();
		this.register(this.plugin.onRefresh(() => this.schedule()));
		this.registerInterval(window.setInterval(() => this.tick(), 1000));
		this.register(() => window.clearTimeout(this.pending));
		if (this.full) {
			const width = watchDashboardWidth(this.containerEl, () => this.applyWidth());
			this.register(() => width.dispose());
			const workspace = this.plugin.app.workspace;
			if (typeof workspace.on === "function") {
				this.registerEvent(workspace.on("layout-change", width.queue));
				this.registerEvent(workspace.on("resize", width.queue));
			}
		}
	}

	/**
	 * On wide panes, make the dashboard use `widthPct` of the pane and centre it,
	 * even when Obsidian's readable line width would squeeze it into a narrow column.
	 */
	private applyWidth(pct = this.plugin.widthPct(this.dashId)): void {
		if (this.full) applyDashboardWidth(this.containerEl, pct);
	}

	private schedule(): void {
		window.clearTimeout(this.pending);
		this.pending = window.setTimeout(() => this.render(), 60);
	}

	private tick(): void {
		if (!this.runningStart || !this.containerEl.isConnected) return;
		const now = Date.now();
		this.clockEl?.setText(formatClock(now - this.runningStart.getTime()));
		const minute = Math.floor(now / 60000);
		if (minute !== this.lastMinute && !this.editing) {
			this.lastMinute = minute;
			this.render(); // keep totals, ring and graph fresh while a session runs
		}
	}

	// ---------- rearranging the dashboard ----------

	private change(fn: (l: Layout) => Layout): void {
		void this.plugin.updateLayout(this.dashId, fn);
	}

	private renderToolbar(root: HTMLElement): void {
		const bar = root.createDiv("sd-toolbar");
		if (this.editing) {
			bar.createSpan({
				cls: "sd-muted",
				text: "Drag the handle to move, drag the right edge or use ⅓ ½ ⅔ Full to resize. Saved automatically.",
			});
			const reset = bar.createEl("button", { cls: "sd-link", text: "Reset layout" });
			reset.addEventListener("click", () => void this.plugin.resetLayout(this.dashId));
			const done = bar.createEl("button", { cls: "mod-cta sd-done", text: "Done" });
			done.addEventListener("click", () => {
				this.editing = false;
				this.render();
			});
		} else {
			const w = bar.createDiv("sd-width");
			w.setAttribute("title", "How much of the window the dashboard uses on wide screens");
			setIcon(w.createSpan("sd-customize-icon"), "move-horizontal");
			w.createSpan({ cls: "sd-muted", text: "Width" });
			const commit = (n: number) => {
				if (!Number.isFinite(n)) return;
				const v = Math.min(100, Math.max(50, Math.round(n)));
				if (v !== this.plugin.widthPct(this.dashId)) void this.plugin.setWidthPct(this.dashId, v);
			};
			const minus = w.createEl("button", { cls: "sd-step", text: "−", attr: { "aria-label": "Narrower" } });
			const field = w.createEl("input", {
				type: "text",
				cls: "sd-width-input",
				attr: { inputmode: "numeric", maxlength: "3", "aria-label": "Dashboard width in percent (50 to 100)" },
			});
			field.value = String(this.plugin.widthPct(this.dashId));
			w.createSpan({ cls: "sd-muted", text: "%" });
			const plus = w.createEl("button", { cls: "sd-step", text: "+", attr: { "aria-label": "Wider" } });
			// type a number and press Enter (or click away); nothing changes while you type
			field.addEventListener("change", () => {
				const n = Number(field.value.replace(/[^0-9]/g, ""));
				if (Number.isFinite(n) && n > 0) commit(n);
				else field.value = String(this.plugin.widthPct(this.dashId));
			});
			field.addEventListener("keydown", (e) => {
				if (e.key === "Escape") field.value = String(this.plugin.widthPct(this.dashId));
			});
			minus.addEventListener("click", () => commit(this.plugin.widthPct(this.dashId) - 5));
			plus.addEventListener("click", () => commit(this.plugin.widthPct(this.dashId) + 5));
			const b = bar.createEl("button", { cls: "sd-link sd-customize" });
			setIcon(b.createSpan("sd-customize-icon"), "layout-dashboard");
			b.createSpan({ text: "Customize layout" });
			b.addEventListener("click", () => {
				this.editing = true;
				this.render();
			});
		}
	}

	private renderEditBar(el: HTMLElement, sec: Section, layout: Layout): void {
		const hidden = layout.hidden.includes(sec);
		const span = layout.spans[sec];
		const bar = el.createDiv("sd-edit-bar");

		const handle = bar.createSpan({ cls: "sd-grip", attr: { draggable: "true", title: "Drag to move" } });
		setIcon(handle, "grip-vertical");
		handle.addEventListener("dragstart", (e) => {
			this.dragging = sec;
			window.setTimeout(() => el.addClass("is-dragging"), 0);
			if (e.dataTransfer) {
				e.dataTransfer.setData("text/plain", sec);
				e.dataTransfer.effectAllowed = "move";
			}
		});
		handle.addEventListener("dragend", () => {
			this.dragging = null;
			el.removeClass("is-dragging");
		});
		bar.createSpan({ cls: "sd-edit-name", text: SECTION_NAMES[sec] + (hidden ? " (hidden)" : "") });

		const sizes = bar.createDiv({ cls: "sd-sizes", attr: { role: "group", "aria-label": "Block width" } });
		for (const [n, label] of [[4, "⅓"], [6, "½"], [8, "⅔"], [12, "Full"]] as [number, string][]) {
			const b = sizes.createEl("button", {
				cls: "sd-size" + (span === n ? " is-on" : ""),
				text: label,
				attr: { title: `Width: ${label}`, "aria-pressed": String(span === n) },
			});
			b.addEventListener("click", () => {
				this.justChanged = sec;
				this.change((l) => setSpan(l, sec, n));
			});
		}

		const btns = bar.createDiv("sd-edit-btns");
		const mk = (icon: string, label: string, fn: () => void) => {
			const b = btns.createEl("button", { cls: "sd-icon-btn", attr: { "aria-label": label, title: label } });
			setIcon(b, icon);
			b.addEventListener("click", fn);
		};
		mk("chevron-up", "Move up", () => {
			this.justChanged = sec;
			this.change((l) => moveSection(l, sec, -1));
		});
		mk("chevron-down", "Move down", () => {
			this.justChanged = sec;
			this.change((l) => moveSection(l, sec, 1));
		});
		mk(hidden ? "eye" : "eye-off", hidden ? "Show" : "Hide", () => this.change((l) => toggleHidden(l, sec)));

		el.addEventListener("dragover", (e) => {
			if (this.dragging && this.dragging !== sec) {
				e.preventDefault();
				el.addClass("is-drop");
			}
		});
		el.addEventListener("dragleave", () => el.removeClass("is-drop"));
		el.addEventListener("drop", (e) => {
			e.preventDefault();
			el.removeClass("is-drop");
			const from = this.dragging;
			this.dragging = null;
			if (from && from !== sec) {
				this.justChanged = from;
				this.change((l) => moveTo(l, from, sec));
			}
		});

		// drag the right edge to resize; snaps to thirds, halves, two thirds, full
		const grip = el.createDiv({ cls: "sd-resize", attr: { title: "Drag to resize", "aria-label": "Resize block" } });
		const badge = grip.createSpan("sd-resize-badge");
		grip.addEventListener("pointerdown", (e) => {
			e.preventDefault();
			grip.setPointerCapture(e.pointerId);
			const rootW = this.containerEl.clientWidth;
			const left = el.getBoundingClientRect().left;
			let chosen = layout.spans[sec];
			el.addClass("is-resizing");
			const move = (ev: PointerEvent) => {
				const cols = ((ev.clientX - left) / rootW) * 12;
				chosen = snapSpanLocal(cols);
				el.style.setProperty("--span", String(chosen));
				badge.setText(`${Math.round((chosen / 12) * 100)}%`);
			};
			const up = () => {
				grip.removeEventListener("pointermove", move);
				grip.removeEventListener("pointerup", up);
				grip.removeEventListener("pointercancel", up);
				el.removeClass("is-resizing");
				if (chosen !== layout.spans[sec]) {
					this.justChanged = sec;
					this.change((l) => setSpan(l, sec, chosen));
				}
			};
			grip.addEventListener("pointermove", move);
			grip.addEventListener("pointerup", up);
			grip.addEventListener("pointercancel", up);
			move(e);
		});
	}

	// ---------- small builders ----------

	private chip(parent: HTMLElement, text: string, color: string): HTMLElement {
		const c = parent.createSpan("sd-chip");
		c.style.setProperty("--c", color);
		c.createSpan("sd-dot").style.background = color;
		c.createSpan({ text });
		return c;
	}

	private ring(frac: number): SVGElement {
		const r = 26;
		const circ = 2 * Math.PI * r;
		const clamped = Math.max(0, Math.min(1, frac));
		const svg = document.createElementNS(SVG_NS, "svg");
		svg.setAttribute("viewBox", "0 0 64 64");
		svg.setAttribute("class", "sd-ring" + (frac >= 1 ? " is-done" : ""));
		svg.setAttribute("role", "img");
		svg.setAttribute("aria-label", `${Math.round(frac * 100)}% of today's goal`);
		const mk = (cls: string): SVGCircleElement => {
			const c = document.createElementNS(SVG_NS, "circle");
			c.setAttribute("cx", "32");
			c.setAttribute("cy", "32");
			c.setAttribute("r", String(r));
			c.setAttribute("class", cls);
			return c;
		};
		svg.appendChild(mk("sd-ring-track"));
		const bar = mk("sd-ring-bar");
		bar.setAttribute("stroke-dasharray", String(circ));
		bar.setAttribute("stroke-dashoffset", String(circ * (1 - clamped)));
		bar.setAttribute("transform", "rotate(-90 32 32)");
		svg.appendChild(bar);
		const text = document.createElementNS(SVG_NS, "text");
		text.setAttribute("x", "32");
		text.setAttribute("y", "37");
		text.setAttribute("text-anchor", "middle");
		text.setAttribute("class", "sd-ring-text");
		text.textContent = `${Math.min(100, Math.round(frac * 100))}%`;
		svg.appendChild(text);
		return svg;
	}

	// ---------- rendering ----------

	private render(): void {
		const root = this.containerEl;
		const before = this.editing ? this.sectionRects() : null;
		const active = root.ownerDocument.activeElement as HTMLInputElement | null;
		const breakdownFocus = active && root.contains(active) ? active.dataset.breakdown : undefined;
		const graphLineFocus = active && root.contains(active) ? active.dataset.chartLine : undefined;
		const chartFocus = active && root.contains(active) && active.classList.contains("sd-chart-height-input");
		const taskFocus = active && root.contains(active) ? active.dataset.taskFocus : undefined;
		const caret = taskFocus === "title" && active ? [active.selectionStart, active.selectionEnd] : null;
		root.empty();
		root.addClass("sd-root");
		root.toggleClass("sd-full", this.full);
		root.toggleClass("sd-anim", this.animate);
		this.clockEl = null;
		this.runningStart = null;

		const all = this.plugin.store.list(this.dashId);
		const now = new Date();
		this.lastMinute = Math.floor(now.getTime() / 60000);
		const running = all.find((s) => !s.end) ?? null;
		const filter = this.plugin.getFilter(this.dashId);

		const layout = this.full ? this.plugin.getLayout(this.dashId) : null;
		this.applyWidth();
		if (layout) this.renderToolbar(root);
		for (const sec of layout ? layout.order : this.sections) {
			const hidden = layout?.hidden.includes(sec) ?? false;
			if (hidden && !this.editing) continue;
			const el = root.createDiv({
				cls:
					`sd-section sd-${sec}` +
					(layout && this.editing ? " is-editing" : "") +
					(hidden ? " is-hidden" : ""),
			});
			el.dataset.sec = sec;
			if (layout) el.style.setProperty("--span", String(layout.spans[sec]));
			if (layout && this.editing) this.renderEditBar(el, sec, layout);
			if (hidden) continue;
			switch (sec) {
				case "timer":
					this.renderTimer(el, running, all, now);
					break;
				case "stats":
					this.renderStats(el, all, now);
					break;
				case "graph":
					this.renderGraph(el, all, now, filter.day);
					break;
				case "subjects":
					this.renderSubjects(el, all, now, filter.subject);
					break;
				case "heatmap":
					this.renderHeatmap(el, all, now, filter.day);
					break;
				case "sessions":
					this.renderSessions(el, all, now, filter);
					break;
				case "tasks":
					this.renderTasks(el, now);
					break;
				case "data":
					this.renderData(el, all, now);
					break;
			}
		}
		if (breakdownFocus) Array.from(root.querySelectorAll<HTMLElement>("[data-breakdown]")).find(el => el.dataset.breakdown === breakdownFocus)?.focus({ preventScroll: true });
		if (graphLineFocus) root.querySelector<HTMLButtonElement>(`[data-chart-line="${graphLineFocus}"]`)?.focus({ preventScroll: true });
		if (chartFocus) root.querySelector<HTMLInputElement>(".sd-chart-height-input")?.focus({ preventScroll: true });
		if (taskFocus) {
			const replacement = Array.from(root.querySelectorAll<HTMLElement>("[data-task-focus]"))
				.find((el) => el.dataset.taskFocus === taskFocus) ?? root.querySelector<HTMLElement>('[data-task-focus="title"]');
			replacement?.focus({ preventScroll: true });
			if (caret && replacement && caret[0] !== null && caret[1] !== null) {
				(replacement as HTMLInputElement).setSelectionRange(caret[0], caret[1]);
			}
		}
		this.animate = false;
		if (before) this.playMoves(before);
		this.justChanged = null;
	}

	private sectionRects(): Map<string, DOMRect> {
		const m = new Map<string, DOMRect>();
		this.containerEl.querySelectorAll<HTMLElement>(":scope > .sd-section").forEach((s) => {
			if (s.dataset.sec) m.set(s.dataset.sec, s.getBoundingClientRect());
		});
		return m;
	}

	/** FLIP: slide and stretch each block from where it was to where it is now. */
	private playMoves(before: Map<string, DOMRect>): void {
		if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
		this.containerEl.querySelectorAll<HTMLElement>(":scope > .sd-section").forEach((s) => {
			const key = s.dataset.sec;
			const old = key ? before.get(key) : undefined;
			if (!key || !old || typeof s.animate !== "function") return;
			const now = s.getBoundingClientRect();
			const dx = old.left - now.left;
			const dy = old.top - now.top;
			const sx = now.width ? old.width / now.width : 1;
			if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01) return;
			s.animate(
				[
					{ transform: `translate(${dx}px, ${dy}px) scaleX(${sx})`, transformOrigin: "0 0" },
					{ transform: "none", transformOrigin: "0 0" },
				],
				{ duration: 360, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
			);
		});
		const moved = this.justChanged
			? this.containerEl.querySelector<HTMLElement>(`:scope > .sd-section[data-sec="${this.justChanged}"]`)
			: null;
		if (moved && typeof moved.animate === "function") {
			moved.animate(
				[
					{ boxShadow: "0 0 0 0 hsl(217 91% 62% / 0.55)" },
					{ boxShadow: "0 0 0 10px hsl(217 91% 62% / 0)" },
				],
				{ duration: 600, easing: "ease-out" }
			);
		}
	}

	// ----- hero: ring, greeting, compact clock and the round start/stop button -----

	private renderTimer(el: HTMLElement, running: Session | null, all: Session[], now: Date): void {
		const settings = this.plugin.settings;
		const dash = this.plugin.getDashboard(this.dashId);
		const goalMs = (this.plugin.goalMinutes(this.dashId, dayKey(now)) ?? 0) * 60000;
		const totals = totalsByDay(all, now);
		const todayMs = totals.get(dayKey(now)) ?? 0;
		const { current } = streaks(totals, now, this.plugin.streakMinutes(this.dashId) * 60000);

		const card = el.createDiv({ cls: "sd-card sd-hero" + (running ? " is-running" : "") });
		const top = card.createDiv("sd-hero-top");

		// left: ring + text
		const main = top.createDiv("sd-hero-main");
		if (goalMs > 0) {
			const ringBtn = main.createEl("button", {
				cls: "sd-ring-btn",
				attr: {
					"aria-label": `Today: ${Math.round((todayMs / goalMs) * 100)}% of your ${formatDuration(goalMs)} daily goal. Open goal options.`,
					title: `${formatDuration(todayMs)} of ${formatDuration(goalMs)} studied today. Open goal options.`,
				},
			});
			ringBtn.appendChild(this.ring(todayMs / goalMs));
			ringBtn.addEventListener("click", () => new StudyGoalModal(this.plugin, this.dashId).open());
		}
		const text = main.createDiv("sd-hero-text");
		const name = greetingName(settings.greetingName);
		const hello = text.createDiv({ cls: "sd-greet" });
		hello.createSpan({ text: `${greeting(now)}, ${name || "Enter your name"}` });
		const pencil = hello.createEl("button", {
			cls: "sd-icon-btn sd-greet-edit",
			attr: { type: "button", "aria-label": "Edit greeting name", title: "Edit greeting name" },
		});
		setIcon(pencil, "pencil");
		pencil.addEventListener("click", () => new PromptModal(
			this.plugin.app, "Edit greeting name", "Your name", name, "Save", (value) => {
				void this.plugin.setGreetingName(value).catch(() => new Notice("Could not save your greeting name."));
			}
		).open());
		text.createDiv({ cls: "sd-title", text: studyLogTitle(dash.name) });
		let summary: string;
		if (running) summary = `Studying ${running.subject || "now"} since ${fmtTime(running.start)}`;
		else if (goalMs > 0 && todayMs >= goalMs) summary = `Daily goal reached · ${formatDuration(todayMs)} today`;
		else if (goalMs > 0 && todayMs > 0) summary = `${formatDuration(goalMs - todayMs)} left to hit today's goal`;
		else if (current > 0) summary = `${current}-day streak. Study today to keep it going.`;
		else summary = "Nothing logged yet today. Start when you're ready.";
		const sub = text.createDiv({ cls: "sd-sub", text: summary });
		const goalLink = sub.createEl("button", {
			cls: "sd-link sd-goal-link",
			text: goalMs > 0 ? `Goal · ${goalLabel(goalMs / 60000)} today` : "Goal options",
		});
		goalLink.addEventListener("click", () => new StudyGoalModal(this.plugin, this.dashId).open());

		const average = completedSessionAverage(all, now);
		const averageText = average.count ? formatDuration(average.ms) : "—";
		text.createDiv({
			cls: "sd-session-average",
			text: `Avg session today · ${averageText}`,
			attr: { title: average.count
				? `Based on ${average.count} completed session${average.count === 1 ? "" : "s"} started today.`
				: "No completed sessions started today." },
		});

		// right: compact clock + round button
		const side = top.createDiv("sd-hero-side");
		const clockWrap = side.createDiv("sd-clock-wrap");
		const next = this.plugin.store.nextNumber(this.dashId, dayKey(now));
		const label = clockWrap.createDiv({ cls: "sd-clock-label" });
		if (running) label.createSpan("sd-live");
		label.createSpan({ text: running ? `Session ${running.session}` : `Session ${next}` });
		if (running) this.runningStart = running.start;
		this.clockEl = clockWrap.createDiv({
			cls: "sd-clock" + (running ? "" : " is-idle"),
			text: running ? formatClock(now.getTime() - running.start.getTime()) : "00:00:00",
		});

		const play = side.createEl("button", {
			cls: "sd-play " + (running ? "is-stop" : "is-start"),
			attr: { "aria-label": running ? "Stop session" : "Start session" },
		});
		setIcon(play, running ? "square" : "play");
		play.addEventListener("click", () => {
			if (running) {
				void this.plugin.stopSession(running);
			} else {
				const subject = this.draftSubject;
				const note = this.draftNote;
				const activity = this.draftActivity ?? dash.lastActivity ?? "";
				this.draftNote = "";
				this.draftActivity = undefined;
				void this.plugin.startSession(this.dashId, subject, note, activity);
			}
		});

		// bottom row
		const bottom = card.createDiv("sd-hero-bottom");
		if (running) {
			this.chip(bottom, running.subject || NO_SUBJECT, subjectColor(running.subject));
			if (running.activity) this.chip(bottom, running.activity, subjectColor(running.activity));
			if (running.note) bottom.createSpan({ cls: "sd-session-note", text: running.note });
			const edit = bottom.createEl("button", { cls: "sd-link sd-push", text: "Edit session" });
			edit.addEventListener("click", () =>
				new EditSessionModal(this.plugin.app, this.plugin, running).open()
			);
			if ((now.getTime() - running.start.getTime()) / 3.6e6 >= 12) {
				card.createDiv({
					cls: "sd-warn",
					text: "This session started over 12 hours ago. Did you forget to stop it? Press stop to set the real end time.",
				});
			}
			return;
		}

		const selectors = bottom.createDiv("sd-session-selectors");
		this.renderSessionPicker(selectors, dash.subjects, "Subject", NO_SUBJECT,
			() => this.draftSubject, (value) => { this.draftSubject = value; });
		this.renderSessionPicker(selectors, dash.activities ?? [], "Activity", NO_ACTIVITY,
			() => this.draftActivity ?? dash.lastActivity ?? "", (value) => { this.draftActivity = value; });
		const note = bottom.createEl("input", { type: "text", cls: "sd-input" });
		note.placeholder = "Note (optional)";
		note.value = this.draftNote;
		note.addEventListener("input", () => (this.draftNote = note.value));
	}


	/** Shared searchable dropdown for subjects and session activities. */
	private renderSessionPicker(parent: HTMLElement, choices: string[], label: string, blank: string, get: () => string, set: (value: string) => void): void {
		const wrap = parent.createDiv("sd-combo");
		const dot = wrap.createSpan("sd-dot sd-dot-lg");
		dot.style.background = subjectColor(get());
		const input = wrap.createEl("input", { type: "text", cls: "sd-input sd-combo-input" });
		input.placeholder = label + " (type to search or add)";
		input.value = get();
		input.setAttribute("role", "combobox");
		input.setAttribute("aria-label", label);
		input.setAttribute("aria-expanded", "false");
		input.autocomplete = "off";
		const caret = wrap.createEl("button", {
			cls: "sd-combo-caret",
			attr: { type: "button", "aria-label": "Show all " + label.toLowerCase() + (label === "Activity" ? " options" : "s"), tabindex: "-1" },
		});
		setIcon(caret, "chevron-down");
		const list = wrap.createDiv("sd-combo-list");
		list.hide();
		let active = -1;
		// false until the user types: then the whole list is shown, not just the current subject
		let filtering = false;
		let options: { label: string; value: string; isNew: boolean }[] = [];

		const choose = (value: string) => {
			filtering = false;
			set(value);
			input.value = value;
			dot.style.background = subjectColor(value);
			close();
		};
		const close = () => {
			list.hide();
			input.setAttribute("aria-expanded", "false");
			active = -1;
		};
		const paint = () => {
			list.empty();
			options.forEach((o, i) => {
				const row = list.createDiv({ cls: "sd-combo-item" + (i === active ? " is-active" : "") });
				const d = row.createSpan("sd-dot");
				d.style.background = o.isNew ? "var(--text-faint)" : subjectColor(o.value);
				row.createSpan({ text: o.label });
				// pointerdown fires before the input loses focus, so the pick is not lost
				row.addEventListener("pointerdown", (e) => {
					e.preventDefault();
					choose(o.value);
				});
			});
		};
		const open = () => {
			const q = filtering ? input.value.trim().toLowerCase() : "";
			options = choices
				.filter((s) => !q || s.toLowerCase().includes(q))
				.map((s) => ({ label: s, value: s, isNew: false }));
			const typed = filtering ? input.value.trim() : "";
			if (typed && !choices.some((s) => s.toLowerCase() === typed.toLowerCase())) {
				options.push({ label: `Add “${typed}”`, value: typed, isNew: true });
			}
			if (!q) options.unshift({ label: blank, value: "", isNew: false });
			if (options.length === 0) return close();
			if (!filtering) active = options.findIndex((o) => o.value === get());
			active = Math.min(active, options.length - 1);
			paint();
			list.querySelector(".is-active")?.scrollIntoView({ block: "nearest" });
			list.show();
			input.setAttribute("aria-expanded", "true");
		};

		input.addEventListener("focus", () => {
			filtering = false;
			input.select();
			open();
		});
		// clicking a box that already has focus (after a pick or Escape) shows the full list again
		input.addEventListener("click", () => {
			if (!list.isShown()) {
				filtering = false;
				open();
			}
		});
		caret.addEventListener("pointerdown", (e) => {
			e.preventDefault();
			if (list.isShown()) return close();
			filtering = false;
			input.focus();
			open();
		});
		input.addEventListener("input", () => {
			filtering = true;
			set(input.value.trim());
			dot.style.background = subjectColor(get());
			active = -1;
			open();
		});
		input.addEventListener("keydown", (e) => {
			if (e.key === "ArrowDown" || e.key === "ArrowUp") {
				e.preventDefault();
				if (!list.isShown()) {
					filtering = false;
					open();
				}
				const n = options.length;
				if (n === 0) return;
				active = (active + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
				paint();
			} else if (e.key === "Enter") {
				if (active >= 0 && options[active]) {
					e.preventDefault();
					choose(options[active].value);
				} else close();
			} else if (e.key === "Escape") {
				close();
			}
		});
		input.addEventListener("blur", () => {
			set(input.value.trim());
			window.setTimeout(close, 0);
		});
	}

	// ----- colorful stat tiles -----

	private renderStats(el: HTMLElement, all: Session[], now: Date): void {
		const settings = this.plugin.settings;
		const totals = totalsByDay(all, now);
		const todayMs = totals.get(dayKey(now)) ?? 0;
		const sessionsToday = all.filter((s) => dayKey(s.start) === dayKey(now)).length;
		const week = weekToDate(totals, now, settings.weekStart);
		const month = monthToDate(totals, now);
		const streakMin = this.plugin.streakMinutes(this.dashId);
		const { current, best } = streaks(totals, now, streakMin * 60000);
		const weekStart = startOfWeek(now, settings.weekStart);

		const periodDetail = (from: Date): string => {
			const { days, averageMs } = loggedDayStats(totals, from, now);
			return `${days} day${days === 1 ? "" : "s"} logged · Avg ${averageMs === null ? "—" : formatDuration(averageMs) + "/logged day"}`;
		};
		const grid = el.createDiv("sd-tiles");
		this.tile(grid, {
			label: "Today",
			value: formatDuration(todayMs),
			sub: `${sessionsToday} session${sessionsToday === 1 ? "" : "s"}`,
			icon: "clock",
			color: "blue",
		});
		this.tile(grid, {
			label: "This week",
			value: formatDuration(week.cur),
			sub: `since ${weekStart.toLocaleDateString(undefined, { weekday: "long" })}`,
			icon: "calendar-range",
			color: "purple",
			delta: pctChange(week.cur, week.prev),
			deltaLabel: "vs last week",
			periodDetail: periodDetail(weekStart),
		});
		this.tile(grid, {
			label: "This month",
			value: formatDuration(month.cur),
			sub: now.toLocaleDateString(undefined, { month: "long" }),
			icon: "calendar-days",
			color: "teal",
			delta: pctChange(month.cur, month.prev),
			deltaLabel: "vs last month",
			periodDetail: periodDetail(new Date(now.getFullYear(), now.getMonth(), 1)),
		});
		this.tile(grid, {
			label: "Streak",
			value: `${current} day${current === 1 ? "" : "s"}`,
			sub: `best ${best} · ${formatDuration(streakMin * 60000)}/day to count`,
			icon: "flame",
			color: "orange",
			hot: current > 0,
			editLabel: "Change the daily minimum for your streak",
			onEdit: () =>
				new PromptModal(
					this.plugin.app,
					"Streak minimum",
					"Minutes per day",
					String(streakMin),
					"Save",
					(v) => void this.plugin.setStreakMinutes(this.dashId, Number(v))
				).open(),
		});
	}

	private tile(
		parent: HTMLElement,
		o: {
			label: string;
			value: string;
			sub: string;
			icon: string;
			color: string;
			delta?: number | null;
			deltaLabel?: string;
			periodDetail?: string;
			hot?: boolean;
			editLabel?: string;
			onEdit?: () => void;
		}
	): void {
		const t = parent.createDiv({ cls: `sd-card sd-tile sd-c-${o.color}` + (o.hot ? " is-hot" : "") });
		if (o.onEdit) {
			const edit = t.createEl("button", {
				cls: "sd-icon-btn sd-tile-edit",
				attr: { "aria-label": o.editLabel ?? "Edit" },
			});
			setIcon(edit, "pencil");
			edit.addEventListener("click", o.onEdit);
		}
		const head = t.createDiv("sd-tile-head");
		const ic = head.createSpan("sd-tile-icon");
		setIcon(ic, o.icon);
		head.createSpan({ cls: "sd-tile-label", text: o.label });
		t.createDiv({ cls: "sd-tile-value", text: o.value });
		const sub = t.createDiv("sd-tile-sub");
		if (o.delta !== undefined && o.delta !== null) {
			const up = o.delta >= 0;
			sub.createSpan({
				cls: "sd-delta " + (up ? "is-up" : "is-down"),
				text: `${up ? "▲" : "▼"} ${Math.abs(o.delta)}%`,
			});
			sub.createSpan({ text: ` ${o.deltaLabel ?? ""}` });
		} else {
			sub.setText(o.sub);
		}
		if (o.periodDetail) t.createDiv({ cls: "sd-tile-sub sd-period-detail", text: o.periodDetail });
	}

	// ----- stacked-by-subject bar graph with goal line; click a bar to filter sessions -----

	private renderGraph(el: HTMLElement, all: Session[], now: Date, selectedDay: string | null): void {
		const n = this.graphDays;
		const totals = totalsByDay(all, now);
		const perDay = daySubjectMs(all, now);
		const days = lastNDays(totals, n, now);
		const goals = new Map(days.map((d) => [d.key, this.plugin.goalMinutes(this.dashId, d.key)]));
		const { maxMs: max, hours } = hoursAxis(Math.max(0, ...days.map((d) => Math.max(d.ms, (goals.get(d.key) ?? 0) * 60000))));
		const average = days.reduce((a, d) => a + d.ms, 0) / n;
		const lineVisibility = this.plugin.graphLines(this.dashId);

		const card = el.createDiv("sd-card");
		const head = card.createDiv("sd-card-head");
		const titleBox = head.createDiv();
		titleBox.createDiv({ cls: "sd-card-title", text: "Study time" });
		titleBox.createDiv({ cls: "sd-muted", text: `avg ${formatDuration(average)} per day · last ${n} days` });
		const seg = head.createDiv("sd-seg");
		for (const v of [7, 14, 30] as GraphDays[]) {
			const b = seg.createEl("button", { text: `${v}d`, cls: this.graphDays === v ? "is-active" : "" });
			b.addEventListener("click", () => {
				this.graphDays = v;
				this.render();
			});
		}

		const describe = (key: string): string => {
			const date = dateFromKey(key);
			const ms = totals.get(key) ?? 0;
			const parts = [...(perDay.get(key) ?? new Map<string, number>()).entries()]
				.sort((a, b) => b[1] - a[1])
				.slice(0, 3)
				.map(([name, v]) => `${name} ${formatDuration(v)}`);
			const head = `${date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · ${formatDuration(ms)}`;
			const goal = goals.get(key) ?? this.plugin.goalMinutes(this.dashId, key);
			const context = `${head} · ${goal === null ? "Goal not recorded" : goal === 0 ? "No goal set" : `Goal ${goalLabel(goal)}`}`;
			return parts.length ? `${context} · ${parts.join(", ")}` : context;
		};
		const defaultText = selectedDay
			? describe(selectedDay)
			: "Tap or hover a bar for daily details.";
		const caption = card.createDiv({ cls: "sd-caption", text: defaultText });

		const options = card.createDiv("sd-graph-options");
		const legend = options.createDiv({ cls: "sd-graph-legend", attr: { role: "group", "aria-label": "Chart lines" } });
		const heightControl = options.createEl("label", { cls: "sd-chart-height" });
		heightControl.createSpan({ text: "Chart height" });
		const height = heightControl.createEl("input", { cls: "sd-chart-height-input", attr: {
			type: "range", "aria-label": "Chart height", min: String(CHART_HEIGHT.min),
			max: String(CHART_HEIGHT.max), step: String(CHART_HEIGHT.step),
		} });
		const heightText = heightControl.createSpan({ cls: "sd-chart-height-value", attr: { "aria-hidden": "true" } });

		const body = card.createDiv("sd-graph-body");
		const axis = body.createDiv({ cls: "sd-graph-axis", attr: { "aria-label": "Study time in hours" } });
		const scroller = body.createDiv("sd-graph-scroll");
		const columns = scroller.createDiv({ cls: n === 14 ? "sd-graph-columns sd-graph-all-days" : "sd-graph-columns" });
		const plot = columns.createDiv("sd-plot");
		for (const [line, title] of [["goal", "Goal"], ["average", "Average"]] as const satisfies readonly [ChartLine, string][]) {
			const toggle = legend.createEl("button", {
				cls: `sd-graph-toggle sd-graph-toggle-${line}`,
				attr: {
					type: "button", "aria-pressed": String(lineVisibility[line]), "data-chart-line": line,
					"aria-label": title,
					title: line === "goal" ? "Each date’s recorded goal" : `Daily average: ${formatDuration(average)} over all ${n} days`,
				},
			});
			toggle.createSpan({ cls: "sd-graph-swatch", attr: { "aria-hidden": "true" } });
			toggle.createSpan({ text: title });
			const apply = (visible: boolean) => {
				plot.toggleClass(`sd-hide-${line}`, !visible);
				toggle.setAttribute("aria-pressed", String(visible));
			};
			apply(lineVisibility[line]);
			toggle.addEventListener("click", () => {
				const visible = toggle.getAttribute("aria-pressed") !== "true";
				apply(visible);
				void this.plugin.setGraphLine(this.dashId, line, visible).catch(() => new Notice("Could not save the chart line setting."));
			});
		}
		const averageLine = plot.createDiv({ cls: "sd-average-line", attr: {
			role: "img", "aria-label": `Daily average: ${formatDuration(average)}`,
		} });
		averageLine.style.bottom = `${average / max * 100}%`;
		height.value = String(this.plugin.graphHeight(this.dashId));
		const previewHeight = () => {
			body.style.setProperty("--sd-chart-height", `${height.value}px`);
			heightText.setText(`${height.value} px`);
			height.setAttribute("aria-valuetext", `${height.value} pixels`);
		};
		previewHeight();
		height.addEventListener("input", previewHeight);
		height.addEventListener("change", () => {
			void this.plugin.setGraphHeight(this.dashId, height.valueAsNumber).catch(() => {
				new Notice("Could not save the chart height.");
			});
		});
		for (const h of hours) {
			const pos = `${(h * 3_600_000 / max) * 100}%`;
			const tick = axis.createDiv({ cls: "sd-graph-tick", text: `${h}h` });
			tick.style.bottom = pos;
			const line = plot.createDiv({ cls: "sd-graph-gridline", attr: { "aria-hidden": "true" } });
			line.style.bottom = pos;
		}
		const bars = plot.createDiv({ cls: "sd-bars" + (selectedDay ? " has-sel" : "") });
		bars.style.setProperty("--n", String(n));

		for (const d of days) {
			const col = bars.createDiv({
				cls: "sd-col" + (d.key === selectedDay ? " is-selected" : "") + (d.key === dayKey(now) ? " is-today" : ""),
				attr: { role: "button", tabindex: "0", "aria-label": describe(d.key) },
			});
			if (d.ms > 0) {
				const stack = col.createDiv("sd-stack");
				stack.style.height = `${(d.ms / max) * 100}%`;
				const parts = [...(perDay.get(d.key) ?? new Map<string, number>()).entries()].sort(
					(a, b) => b[1] - a[1]
				);
				for (const [name, v] of parts) {
					const seg = stack.createDiv("sd-seg-part");
					seg.style.flexGrow = String(v);
					seg.style.background = labelColor(name);
				}
			}
			const goal = goals.get(d.key);
			if (goal) {
				const marker = col.createDiv({ cls: "sd-goal-line", attr: { "aria-hidden": "true" } });
				marker.style.bottom = `${(goal * 60000 / max) * 100}%`;
			}

			const toggle = () =>
				this.plugin.setFilter(this.dashId, { day: selectedDay === d.key ? null : d.key });
			col.addEventListener("click", toggle);
			col.addEventListener("keydown", (e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					toggle();
				}
			});
			col.addEventListener("mouseenter", () => caption.setText(describe(d.key)));
			col.addEventListener("focus", () => caption.setText(describe(d.key)));
			col.addEventListener("blur", () => caption.setText(defaultText));
		}
		bars.addEventListener("mouseleave", () => caption.setText(defaultText));

		const step = n === 30 ? 5 : 1;
		const labels = columns.createDiv({ cls: "sd-labels", attr: { "aria-hidden": "true" } });
		labels.style.setProperty("--n", String(n));
		days.forEach((d, i) => {
			const l = labels.createDiv({ cls: "sd-lbl" + (d.key === dayKey(now) ? " is-today" : "") });
			if ((n - 1 - i) % step === 0) {
				l.createSpan({ text: d.date.toLocaleDateString(undefined, { weekday: "narrow" }) });
				l.createSpan({ cls: "sd-lbl-day", text: String(d.date.getDate()) });
			}
		});
	}

	// ----- subjects: colored bars, click a row to filter -----

	private renderSubjects(el: HTMLElement, all: Session[], now: Date, selected: string | null): void {
		const card = el.createDiv("sd-card");
		const head = card.createDiv("sd-card-head");
		head.createDiv({ cls: "sd-card-title", text: "Study breakdown" });

		const right = head.createDiv("sd-head-actions");
		const seg = right.createDiv("sd-seg");
		let rangeLabel = "Today";
		for (const [key, label] of [
			["today", "Today"],
			["yesterday", "Yesterday"],
			["week", "Week"],
			["month", "Month"],
			["all", "All"],
		] as [Range, string][]) {
			const active = this.range === key;
			if (active) rangeLabel = label;
			const b = seg.createEl("button", {
				text: label, cls: active ? "is-active" : "",
				attr: { type: "button", "aria-pressed": String(active) },
			});
			b.addEventListener("click", () => {
				this.range = key;
				this.render();
			});
		}
		const manage = right.createEl("button", { cls: "sd-icon-btn", attr: { "aria-label": "Manage subjects" } });
		setIcon(manage, "settings");
		manage.addEventListener("click", () => new SubjectsModal(this.plugin.app, this.plugin, this.dashId).open());

		const mode = normalizeBreakdownMode(this.plugin.getDashboard(this.dashId).breakdownMode);
		const controls = card.createDiv("sd-breakdown-controls");
		const renderControl = (label: string, values: [string, string][], value: string, onSelect: (next: string) => void) => {
			const group = controls.createEl("label", { cls: "sd-breakdown-control" });
			group.createSpan({ text: label });
			const input = group.createEl("select", { attr: { "data-breakdown": label, "aria-label": label } });
			for (const [key, title] of values) input.createEl("option", { text: title, attr: { value: key } });
			input.value = value;
			input.addEventListener("change", () => {
				onSelect(input.value);
				this.render();
				this.containerEl.querySelector<HTMLElement>(`[data-breakdown="${label}"]`)?.focus();
			});
		};
		renderControl("Group by", [["subject", "Subject"], ["activity", "Activity"], ["both", "Subject + activity"]],
			mode, (value) => {
				void this.plugin.setBreakdownMode(this.dashId, normalizeBreakdownMode(value))
					.catch(() => new Notice("Could not save the study breakdown grouping."));
			});
		for (const [key, label, getName] of [
			["subject", "Subject", breakdownSubject],
			["activity", "Activity", breakdownActivity],
		] as const) {
			const options = [...new Set(all.map(getName))].sort((a, b) => a.localeCompare(b));
			const current = this.breakdownFilters[key];
			// Preserve the filter across dates, even if no sessions match on the newly selected day.
			const available = current !== null && !options.includes(current) ? [...options, current] : options;
			renderControl(label, [["", `All ${key === "activity" ? "activities" : "subjects"}`],
				...available.map((name): [string, string] => [name, name])], current ?? "",
				(value) => { this.breakdownFilters[key] = value || null; });
		}

		const today0 = startOfDay(now);
		const yesterday0 = addDays(today0, -1);
		let from: Date | null = null;
		let to = addDays(today0, 1);
		if (this.range === "today") from = today0;
		else if (this.range === "yesterday") {
			from = yesterday0;
			to = today0;
		} else if (this.range === "week") from = startOfWeek(now, this.plugin.settings.weekStart);
		else if (this.range === "month") from = new Date(now.getFullYear(), now.getMonth(), 1);
		const dayView = this.range === "today" || this.range === "yesterday";
		const rows = studyBreakdown(all, from, to, now, mode, this.breakdownFilters);
		const total = rows.reduce((a, r) => a + r.ms, 0);
		const summary = card.createDiv({ cls: "sd-subj-total", attr: { role: "status" } });
		const isFiltered = this.breakdownFilters.subject !== null || this.breakdownFilters.activity !== null;
		summary.createSpan({ cls: "sd-muted", text: isFiltered ? `Filtered total · ${rangeLabel}` : rangeLabel === "All" ? "All-time total" : "Total · " + rangeLabel });
		summary.createEl("strong", { text: formatDuration(total) });
		if (rows.length === 0) {
			card.createDiv({
				cls: "sd-empty",
				text: isFiltered ? "No sessions match these filters in this period." : dayView ? `Nothing logged ${this.range} yet.` : "No sessions in this period yet.",
			});
			return;
		}
		const renderRow = (
			parent: HTMLElement, r: BreakdownRow, denominator: number, top: number, isSubject: boolean
		) => {
			const color = isSubject ? labelColor(r.label) : subjectColor(r.label === NO_ACTIVITY ? "" : r.label);
			const row = parent.createDiv({
				cls: "sd-subj" + (isSubject ? " sd-subj-clickable" : "") + (isSubject && selected === r.label ? " is-selected" : ""),
				attr: isSubject ? { role: "button", tabindex: "0", "aria-pressed": String(selected === r.label) } : undefined,
			});
			row.style.setProperty("--c", color);
			const name = row.createDiv("sd-subj-name");
			name.createSpan("sd-dot").style.background = color;
			name.createSpan({ text: r.label });
			name.createSpan({
				cls: "sd-muted",
				text: dayView
					? ` · ${r.sessions} session${r.sessions === 1 ? "" : "s"} · ${Math.round((r.ms / denominator) * 100)}%`
					: ` · ${r.days} day${r.days === 1 ? "" : "s"} · ${Math.round((r.ms / denominator) * 100)}%`,
			});
			row.createDiv({ cls: "sd-subj-time", text: formatDuration(r.ms) });
			const track = row.createDiv("sd-subj-bar");
			const fill = track.createSpan();
			fill.style.width = `${r.ms > 0 ? Math.max(2, (r.ms / top) * 100) : 0}%`;
			fill.style.background = color;
			if (!isSubject) return;
			const toggle = () => this.plugin.setFilter(this.dashId, { subject: selected === r.label ? null : r.label });
			row.addEventListener("click", toggle);
			row.addEventListener("keydown", (e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					toggle();
				}
			});
		};
		for (const row of rows) {
			renderRow(card, row, total || 1, rows[0].ms || 1, mode !== "activity");
			if (!row.children.length) continue;
			const children = card.createDiv({
				cls: "sd-breakdown-children",
				attr: { role: "group", "aria-label": `Activities for ${row.label}` },
			});
			for (const child of row.children) renderRow(children, child, row.ms || 1, row.ms || 1, false);
		}
	}

	// ----- activity heatmap (like a contribution calendar) -----

	private renderHeatmap(el: HTMLElement, all: Session[], now: Date, selectedDay: string | null): void {
		const settings = this.plugin.settings;
		const totals = totalsByDay(all, now);
		const first = addDays(startOfWeek(now, settings.weekStart), -(HEATMAP_WEEKS - 1) * 7);
		const todayKey = dayKey(now);

		const card = el.createDiv("sd-card");
		const head = card.createDiv("sd-card-head");
		let active = 0;
		for (const [k, v] of totals) if (v > 0 && k >= dayKey(first) && k <= todayKey) active++;
		const box = head.createDiv();
		box.createDiv({ cls: "sd-card-title", text: "Activity" });
		const gear = head.createEl("button", {
			cls: "sd-icon-btn sd-heat-gear",
			attr: { type: "button", title: "Heatmap settings", "aria-label": "Heatmap settings" },
		});
		setIcon(gear, "settings");
		gear.addEventListener("click", () => new HeatmapModal(this.plugin, this.dashId, () => this.containerEl.querySelector<HTMLButtonElement>(".sd-heat-gear")?.focus()).open());
		const bands = this.plugin.getHeatmapBands(this.dashId);
		box.createDiv({ cls: "sd-muted", text: `${active} active day${active === 1 ? "" : "s"} in the last ${HEATMAP_WEEKS} weeks` });

		box.createDiv({ cls: "sd-muted", text: "Colors show progress toward each day’s own goal." });
		const describe = (key: string) => {
			const minutes = this.plugin.goalMinutes(this.dashId, key);
			const ms = totals.get(key) ?? 0;
			const { level, percent } = dailyGoalProgress(ms, minutes, bands);
			const date = dateFromKey(key).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
			const goal = minutes === null ? "Goal not recorded" : minutes === 0 ? "Goal off" : `Goal: ${goalLabel(minutes)}`;
			const label = `${date} · Studied: ${formatDuration(ms)} · ${goal} · Achieved: ${percent === null ? "—" : `${percent}%`}`;
			return { label, level, unscored: ms > 0 && percent === null };
		};
		const selected = selectedDay ? describe(selectedDay).label : "Hover, focus or tap a day to see its goal and study time.";

		const grid = card.createDiv({ cls: "sd-heat", attr: { role: "group", "aria-label": "Daily study activity" } });
		const cells: HTMLButtonElement[] = [];
		const detail = card.createDiv("sd-heat-detail");
		const caption = detail.createDiv({ cls: "sd-caption sd-heat-caption", text: selected });
		if (selectedDay) {
			const edit = detail.createEl("button", { cls: "sd-link", text: "Edit selected day’s goal" });
			edit.addEventListener("click", () => new StudyGoalModal(this.plugin, this.dashId, "date", selectedDay).open());
		}
		for (let w = 0; w < HEATMAP_WEEKS; w++) {
			for (let d = 0; d < 7; d++) {
				const date = addDays(first, w * 7 + d);
				const key = dayKey(date);
				if (key > todayKey) {
					grid.createDiv({ cls: "sd-cell is-future", attr: { "aria-hidden": "true" } });
					continue;
				}
				const { label, level, unscored } = describe(key);
				const cell = grid.createEl("button", {
					cls: "sd-cell lv-" + level + (unscored ? " is-unscored" : "") + (key === todayKey ? " is-today" : "") +
						(key === selectedDay ? " is-selected" : ""),
					attr: {
						type: "button", title: label, "aria-label": label,
						"aria-pressed": String(key === selectedDay),
						tabindex: key === todayKey ? "0" : "-1",
					},
				});
				if (level > 0) cell.style.setProperty("--sd-cell-color", bands[level - 1].color);
				const index = cells.push(cell) - 1;
				cell.addEventListener("mouseenter", () => caption.setText(label));
				cell.addEventListener("focus", () => {
					caption.setText(label);
					for (const item of cells) item.tabIndex = item === cell ? 0 : -1;
				});
				cell.addEventListener("keydown", (event) => {
					const moves: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
					const next = event.key === "Home" ? 0 : event.key === "End" ? cells.length - 1
						: event.key in moves ? index + moves[event.key] : null;
					if (next === null) return;
					event.preventDefault();
					cells[next]?.focus();
				});
				cell.addEventListener("click", () => {
					this.heatmapFocus = cell.ownerDocument.activeElement === cell ? key : null;
					this.plugin.setFilter(this.dashId, { day: selectedDay === key ? null : key });
				});
				if (this.heatmapFocus === key) {
					this.heatmapFocus = null;
					window.requestAnimationFrame(() => {
						if (cell.isConnected && cell.ownerDocument.activeElement === cell.ownerDocument.body) cell.focus();
					});
				}
			}
		}

		grid.addEventListener("mouseleave", () => caption.setText(selected));
		grid.addEventListener("focusout", (event) => {
			if (!grid.contains(event.relatedTarget as Node | null)) caption.setText(selected);
		});

		const legend = card.createDiv({ cls: "sd-heat-legend", attr: { "aria-label": "Study activity color key" } });
		const keyItem = (text: string, title: string, level: number) => {
			const item = legend.createSpan({ cls: "sd-heat-key", attr: { title } });
			const swatch = item.createSpan({ cls: "sd-cell lv-" + level, attr: { "aria-hidden": "true" } });
			if (level > 0) swatch.style.setProperty("--sd-cell-color", bands[level - 1].color);
			item.createSpan({ text });
		};
		keyItem("None", "No study time", 0);
		bands.forEach((band, index) => {
			const next = bands[index + 1]?.minPercent;
			keyItem(bandLabel(band.minPercent, next), next === undefined ? `${band.minPercent}% or more`
				: `${band.minPercent}% to under ${next}%`, index + 1);
		});
		const unscored = legend.createSpan({ cls: "sd-heat-key", attr: { title: "Study time with no recorded target" } });
		unscored.createSpan({ cls: "sd-cell lv-0 is-unscored", attr: { "aria-hidden": "true" } });
		unscored.createSpan({ text: "Unscored" });
	}

	// ----- sessions, grouped by day, filtered by whatever you clicked -----

	private renderTasks(el: HTMLElement, now: Date): void {
		const dash = this.plugin.getDashboard(this.dashId);
		const tasks = dash.tasks ?? [];
		const done = tasks.filter((t) => t.completedAt).length;
		const card = el.createDiv("sd-card sd-task-card");
		const head = card.createDiv("sd-card-head sd-task-head");
		const heading = head.createDiv();
		heading.createDiv({ cls: "sd-card-title", text: "Study tasks" });
		heading.createDiv({ cls: "sd-muted", text: `${tasks.length - done} open · ${done} done`, attr: { role: "status" } });
		const controls = head.createDiv({ cls: "sd-seg", attr: { role: "group", "aria-label": "Show tasks" } });
		for (const [filter, title] of [["open", "Open"], ["done", "Done"], ["all", "All"]] as const) {
			const on = this.taskFilter === filter;
			const button = controls.createEl("button", {
				text: title, cls: on ? "is-active" : "", attr: { "aria-pressed": String(on), type: "button" },
			});
			button.dataset.taskFocus = filter;
			button.addEventListener("click", () => {
				this.taskFilter = filter;
				this.render();
			});
		}
		const form = card.createEl("form", { cls: "sd-task-add" });
		const input = form.createEl("input", { type: "text", cls: "sd-input", attr: { "aria-label": "New study task", placeholder: "Add a study task…" } });
		input.dataset.taskFocus = "title";
		input.maxLength = TASK_TITLE_MAX;
		input.value = this.draftTask;
		input.addEventListener("input", () => { this.draftTask = input.value; });
		const add = form.createEl("button", { text: "Add", cls: "mod-cta", attr: { type: "submit" } });
		add.disabled = this.addingTask;
		const details = form.createEl("button", { text: "Details", attr: { type: "button", title: "Add with a subject, due date or notes" } });
		details.dataset.taskFocus = "details";
		const finishAdd = (draft: string) => {
			if (draft === this.draftTask) this.draftTask = "";
			if (this.taskFilter === "done") this.taskFilter = "open";
		};
		details.addEventListener("click", () => {
			const draft = this.draftTask;
			new StudyTaskModal(this.plugin.app, { title: draft, subject: "", due: "", note: "" }, dash.subjects, true, async (data) => {
				const added = await this.plugin.addStudyTask(this.dashId, data);
				if (added) finishAdd(draft);
				return added;
			}).open();
		});
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			const draft = this.draftTask;
			if (this.addingTask || !draft.trim()) { input.focus(); return; }
			this.addingTask = true;
			add.disabled = true;
			input.focus({ preventScroll: true });
			void this.plugin.addStudyTask(this.dashId, { title: draft }).then((added) => {
				if (added) finishAdd(draft);
			}).finally(() => {
				this.addingTask = false;
				this.render();
			});
		});

		const list = visibleTasks(tasks, this.taskFilter);
		if (!list.length) {
			card.createDiv({ cls: "sd-empty", text: tasks.length ? (this.taskFilter === "done" ? "No completed tasks yet." : "No open tasks.") : "No study tasks yet." });
			return;
		}
		const rows = card.createEl("ul", { cls: "sd-task-list", attr: { "aria-label": "Study tasks" } });
		for (const task of list) this.renderTask(rows, task, now, dash.subjects);
	}

	private renderTask(list: HTMLElement, task: StudyTask, now: Date, subjects: string[]): void {
		const done = Boolean(task.completedAt);
		const row = list.createEl("li", { cls: "sd-task-row" + (done ? " is-done" : "") });
		const check = row.createEl("input", { type: "checkbox", cls: "sd-task-check",
			attr: { "aria-label": `${done ? "Reopen" : "Complete"} ${task.title}` } });
		check.checked = done;
		check.dataset.taskFocus = "check-" + task.id;
		check.addEventListener("change", () => {
			const next = check.checked;
			check.disabled = true;
			void this.plugin.setStudyTaskDone(this.dashId, task.id, next).then((saved) => {
				if (!saved) check.checked = done;
			}).finally(() => { check.disabled = false; });
		});
		const body = row.createDiv("sd-task-body");
		const edit = body.createEl("button", { cls: "sd-task-link", text: task.title, attr: { type: "button", title: "Edit task" } });
		edit.dataset.taskFocus = "edit-" + task.id;
		edit.addEventListener("click", () => new StudyTaskModal(this.plugin.app, task, subjects, false,
			(data) => this.plugin.editStudyTask(this.dashId, task.id, data)).open());
		if (task.subject || task.due || task.note || task.completedAt) {
			const meta = body.createDiv("sd-task-meta");
			if (task.subject) meta.createSpan({ cls: "sd-task-chip", text: task.subject });
			if (task.due) {
				const day = dayKey(now);
				const overdue = !done && task.due < day;
				const shortDate = task.due === day ? "today" : task.due === dayKey(addDays(now, 1)) ? "tomorrow" :
					dateFromKey(task.due).toLocaleDateString(undefined, { day: "numeric", month: "short",
						...(task.due.slice(0, 4) !== day.slice(0, 4) ? { year: "numeric" } : {}) });
				meta.createSpan({ cls: "sd-task-chip" + (overdue ? " is-overdue" : ""), text: (overdue ? "Overdue · " : "Due ") + shortDate });
			}
			if (task.completedAt) meta.createSpan({ text: `Done ${dayLabel(new Date(task.completedAt), now).toLowerCase()}` });
			if (task.note) meta.createSpan({ text: "Has notes" });
		}
		const remove = row.createEl("button", { cls: "sd-icon-btn sd-task-remove",
			attr: { type: "button", title: "Delete task", "aria-label": `Delete ${task.title}` } });
		setIcon(remove, "trash-2");
		remove.dataset.taskFocus = "delete-" + task.id;
		remove.addEventListener("click", () => new ConfirmModal(this.plugin.app, "Delete study task?",
			`“${task.title}” will be removed from this dashboard.`, "Delete task",
			() => void this.plugin.deleteStudyTask(this.dashId, task.id)).open());
	}

	private renderData(el: HTMLElement, all: Session[], now: Date): void {
		const card = el.createDiv("sd-card sd-data-card");
		const head = card.createDiv("sd-card-head");
		head.createDiv({ cls: "sd-card-title", text: "Data" });
		const total = all.reduce((n, s) => n + sessionMs(s, now), 0);
		const oldest = all.length ? all[all.length - 1].start : null;
		const info = card.createDiv({ cls: "sd-muted sd-data-info" });
		info.setText(
			all.length
				? `${all.length} session${all.length === 1 ? "" : "s"} · ${formatDuration(total)} logged since ${dayKey(oldest as Date)}`
				: "Nothing logged yet."
		);
		const btn = card.createEl("button", { cls: "mod-cta sd-data-btn" });
		setIcon(btn.createSpan("sd-customize-icon"), "table");
		btn.createSpan({ text: "View all data" });
		btn.addEventListener("click", () => new DataModal(this.plugin.app, this.plugin, this.dashId).open());
	}

	private renderSessions(
		el: HTMLElement,
		all: Session[],
		now: Date,
		filter: { day: string | null; subject: string | null }
	): void {
		const card = el.createDiv("sd-card");
		const head = card.createDiv("sd-card-head");
		head.createDiv({ cls: "sd-card-title", text: "Sessions" });

		const filtered = !!(filter.day || filter.subject);
		let list = all;
		if (filter.day) list = list.filter((s) => dayKey(s.start) === filter.day);
		if (filter.subject) list = list.filter((s) => (s.subject.trim() || NO_SUBJECT) === filter.subject);

		if (filtered) {
			const chips = head.createDiv("sd-filters");
			const mk = (label: string, clear: () => void) => {
				const c = chips.createEl("button", { cls: "sd-filter" });
				c.createSpan({ text: label });
				const x = c.createSpan("sd-filter-x");
				setIcon(x, "x");
				c.addEventListener("click", clear);
			};
			if (filter.day) {
				mk(dayLabel(dateFromKey(filter.day), now), () => this.plugin.setFilter(this.dashId, { day: null }));
			}
			if (filter.subject) {
				mk(filter.subject, () => this.plugin.setFilter(this.dashId, { subject: null }));
			}
		} else if (all.length > SESSIONS_SHOWN) {
			const toggle = head.createEl("button", {
				cls: "sd-link",
				text: this.showAll ? "Show fewer" : `Show all (${all.length})`,
			});
			toggle.addEventListener("click", () => {
				this.showAll = !this.showAll;
				this.render();
			});
		}

		if (list.length === 0) {
			card.createDiv({
				cls: "sd-empty",
				text: filtered ? "No sessions match this filter." : "No sessions yet. Pick a subject and press the play button.",
			});
			return;
		}

		const dayTotals = new Map<string, number>();
		for (const s of list) {
			const k = dayKey(s.start);
			dayTotals.set(k, (dayTotals.get(k) ?? 0) + sessionMs(s, now));
		}
		const shown = filtered || this.showAll ? list : list.slice(0, SESSIONS_SHOWN);
		let lastDay = "";
		for (const s of shown) {
			const k = dayKey(s.start);
			if (k !== lastDay) {
				lastDay = k;
				const h = card.createDiv("sd-day-head");
				h.createSpan({ text: dayLabel(s.start, now) });
				h.createSpan({ cls: "sd-muted", text: formatDuration(dayTotals.get(k) ?? 0) });
			}
			const color = subjectColor(s.subject);
			const row = card.createDiv("sd-session");
			row.style.setProperty("--c", color);
			const main = row.createDiv("sd-session-main");
			const title = main.createDiv("sd-session-title");
			title.createSpan({ text: `Session ${s.session}` });
			if (!s.end) title.createSpan({ cls: "sd-badge", text: "running" });
			if (s.edited) title.createSpan({ cls: "sd-badge is-quiet", text: "edited" });
			main.createDiv({
				cls: "sd-session-meta",
				text: `${fmtTime(s.start)} – ${s.end ? fmtTime(s.end) : "now"} · ${formatDuration(sessionMs(s, now))}`,
			});
			const tags = main.createDiv("sd-session-tags");
			this.chip(tags, s.subject || NO_SUBJECT, color);
			if (s.activity) this.chip(tags, s.activity, subjectColor(s.activity));
			if (s.note) tags.createSpan({ cls: "sd-session-note", text: s.note });

			const actions = row.createDiv("sd-actions");
			const edit = actions.createEl("button", { cls: "sd-icon-btn", attr: { "aria-label": "Edit session" } });
			setIcon(edit, "pencil");
			edit.addEventListener("click", () => new EditSessionModal(this.plugin.app, this.plugin, s).open());
			const del = actions.createEl("button", { cls: "sd-icon-btn", attr: { "aria-label": "Delete session" } });
			setIcon(del, "trash-2");
			del.addEventListener("click", () =>
				new ConfirmModal(
					this.plugin.app,
					"Delete session?",
					`Session ${s.session} on ${dayKey(s.start)} will be moved to the trash.`,
					"Delete",
					() => void this.plugin.store.remove(s)
				).open()
			);
		}
	}
}
