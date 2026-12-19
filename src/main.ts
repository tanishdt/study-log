import { chartHeight, chartLines, type ChartLine, type ChartLines } from "./chart";
import { heatBands, validHeatBands, type HeatBand } from "./heatmap";
import {
	MarkdownPostProcessorContext,
	MarkdownView,
	Notice,
	Platform,
	Plugin,
	TFile,
	TFolder,
	normalizePath,
} from "obsidian";
import {
	ALL_SECTIONS,
	CURRENT_DATA_VERSION,
	DEFAULT_SETTINGS,
	DashboardFilter,
	DashboardInfo,
	Layout,
	PluginSettings,
	Section,
	Session,
	StudyTask,
} from "./types";
import { cleanTaskInput, normalizeTasks, type TaskInput } from "./tasks";
import { SessionStore } from "./store";
import { DashboardBlock } from "./ui";
import { DashboardPicker, EditSessionModal, PromptModal } from "./modals";
import { StudySettingTab } from "./settings";
import { dayKey, formatClock, goalForDay, isGoalMinutes, normalizeBreakdownMode, parseStamp, type BreakdownMode } from "./stats";
import {
	EditInput,
	greetingName,
	studyLogTitle,
	studyLogPathName,
	studyLogSessionAlias,
	rebrandStudyLogNote,
	blockText,
	convertToCustom,
	customLayout,
	findMissing,
	parseId,
	resolveLayout,
	slugify,
} from "./logic";

export default class StudyDashboardPlugin extends Plugin {
	settings!: PluginSettings;
	store!: SessionStore;
	private listeners = new Set<() => void>();
	private statusEl: HTMLElement | null = null;
	private indexedOnce = false;
	private settingsWrite = Promise.resolve();
	private taskWrite = Promise.resolve();
	private rebrandWrite: Promise<void> | null = null;
	private filters: Record<string, DashboardFilter> = {};

	async onload(): Promise<void> {
		await this.loadSettings();
		this.store = new SessionStore(
			this.app,
			() => this.settings,
			() => this.refresh()
		);

		this.addSettingTab(new StudySettingTab(this.app, this));

		// Option A: one block that draws the whole dashboard (updates with the plugin).
		for (const block of ["study-log", "study-dashboard"]) {
			this.registerMarkdownCodeBlockProcessor(block, (src, el, ctx) =>
				this.mount(src, el, ctx, ALL_SECTIONS, true)
			);
		}
		// Option B: separate blocks for people who want their own layout.
		for (const sec of ALL_SECTIONS) {
			this.registerMarkdownCodeBlockProcessor(`study-${sec}`, (src, el, ctx) =>
				this.mount(src, el, ctx, [sec])
			);
		}

		this.addCommand({
			id: "create-dashboard",
			name: "Create study log",
			callback: () => this.createDashboardFlow(),
		});
		this.addCommand({
			id: "toggle-session",
			name: "Start or stop study session",
			callback: () =>
				this.pickDashboard((d) => {
					const running = this.store.getRunning(d.id);
					if (running) void this.stopSession(running);
					else void this.startSession(d.id, d.lastSubject, "", d.lastActivity);
				}),
		});
		this.addCommand({
			id: "convert-to-custom",
			name: "Convert study log to custom blocks",
			callback: () => void this.convertActiveNote(),
		});
		this.addCommand({
			id: "update-custom",
			name: "Update custom study log (add missing blocks)",
			callback: () => void this.updateActiveNote(),
		});

		this.addCommand({
			id: "rename-legacy-study-log-files", name: "Rename legacy Study Log files",
			callback: () => void this.renameLegacyStorage(true),
		});

		this.app.workspace.onLayoutReady(() => {
			this.store.reindexAll();
			this.registerEvent(
				this.app.metadataCache.on("changed", (f) => this.store.upsertFromCache(f))
			);
			this.registerEvent(
				this.app.metadataCache.on("resolved", () => {
					if (this.indexedOnce) return;
					this.indexedOnce = true;
					this.store.reindexAll();
				})
			);
			this.registerEvent(this.app.vault.on("delete", (f) => this.store.drop(f.path)));
			this.registerEvent(this.app.vault.on("rename", (f, old) => this.store.moved(f, old)));
			void this.renameLegacyStorage(false);
		});

		if (Platform.isDesktop) {
			this.statusEl = this.addStatusBarItem();
			this.statusEl.addClass("sd-status");
			this.registerInterval(window.setInterval(() => this.updateStatus(), 1000));
			this.onRefresh(() => this.updateStatus());
			this.updateStatus();
		}
	}

	onunload(): void {
		this.listeners.clear();
	}

	private renameLegacyStorage(interactive: boolean): Promise<void> {
		if (this.rebrandWrite) return this.rebrandWrite;
		this.rebrandWrite = this.migrateLegacyStorage(interactive)
			.catch((error) => {
				console.error("Study Log rename", error);
				new Notice("Study Log could not finish renaming legacy files. Your existing files still work.");
			})
			.finally(() => { this.rebrandWrite = null; });
		return this.rebrandWrite;
	}

	private async migrateLegacyStorage(interactive: boolean): Promise<void> {
		const { vault, fileManager, workspace, metadataCache } = this.app;
		const ids = Object.keys(this.settings.dashboards);
		const root = normalizePath(this.settings.rootFolder);
		const last = root.slice(root.lastIndexOf("/") + 1);
		const renamedRoot = root.slice(0, root.length - last.length) + studyLogPathName(last);
		let changed = 0;
		let conflicts = 0;
		const rename = async (from: string, to: string, kind: typeof TFile | typeof TFolder) => {
			if (from === to) return false;
			const item = vault.getAbstractFileByPath(from);
			if (!(item instanceof kind)) return false;
			if (vault.getAbstractFileByPath(to)) { conflicts++; return false; }
			await fileManager.renameFile(item, to);
			changed++;
			return true;
		};
		if (await rename(root, renamedRoot, TFolder)) {
			this.settings.rootFolder = renamedRoot;
			await this.saveSettings();
		}
		const sessionRoot = this.store.rootPrefix();
		for (const id of ids) {
			const alias = studyLogSessionAlias(id, ids);
			if (alias === id) continue;
			await rename(sessionRoot + id, sessionRoot + alias, TFolder);
		}
		const candidates = vault.getMarkdownFiles();
		const active = interactive ? workspace.getActiveFile() : null;
		for (const f of candidates) {
			if (f.path.startsWith(sessionRoot)) {
				const meta = metadataCache.getFileCache(f)?.frontmatter;
				if (typeof meta?.dashboard !== "string" || !parseStamp(meta.start) || !ids.includes(meta.dashboard)) continue;
				const old = meta.dashboard;
				const alias = studyLogSessionAlias(old, ids);
				if (alias === old) continue;
				let updated = false;
				await fileManager.processFrontMatter(f, (fm) => {
					if (fm.dashboard === old && parseStamp(fm.start)) {
						fm.dashboard = alias;
						updated = true;
					}
				});
				if (updated) changed++;
				continue;
			}
			const newTitle = studyLogTitle(f.basename);
			if (newTitle === f.basename && f !== active) continue;
			const before = await vault.read(f);
			const after = rebrandStudyLogNote(before, ids);
			const isLog = after !== before || /^(?:`{3}study-log[ \t]*\r?$)/m.test(before);
			if (!isLog) continue;
			if (after !== before) {
				await vault.process(f, (latest) => rebrandStudyLogNote(latest, ids));
				changed++;
			}
			if (newTitle !== f.basename) {
				await rename(f.path, f.path.slice(0, f.path.lastIndexOf("/") + 1) + newTitle + ".md", TFile);
			}
		}
		this.store.reindexAll();
		if (interactive) new Notice(`Study Log: ${changed} migration change${changed === 1 ? "" : "s"}${conflicts ? `; ${conflicts} name conflict${conflicts === 1 ? "" : "s"} left untouched` : ""}.`);
	}

	// ---------- settings ----------

	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as Partial<PluginSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
		this.settings.dashboards = { ...(saved?.dashboards ?? {}) };
		let renamed = false;
		for (const d of Object.values(this.settings.dashboards)) {
			const name = studyLogTitle(d.name ?? d.id);
			if (d.name !== name) {
				d.name = name;
				renamed = true;
			}
			d.subjects = d.subjects ?? [];
			if (d.tasks !== undefined) d.tasks = normalizeTasks(d.tasks);
			d.activities = Array.isArray(d.activities) ? d.activities.filter((a) => typeof a === "string" && a.trim().length > 0) : [];
			d.lastSubject = d.lastSubject ?? "";
			d.lastActivity = typeof d.lastActivity === "string" && d.activities.includes(d.lastActivity) ? d.lastActivity : "";
		}
		const key = dayKey(new Date());
		this.settings.defaultGoalHistory = { ...(saved?.defaultGoalHistory ?? {}) };
		if (!Object.keys(this.settings.defaultGoalHistory).length) {
			this.settings.defaultGoalHistory[key] = isGoalMinutes(this.settings.dailyGoalMinutes)
				? this.settings.dailyGoalMinutes : DEFAULT_SETTINGS.dailyGoalMinutes;
		}
		const version = saved?.dataVersion ?? 0;
		if (version < CURRENT_DATA_VERSION || !saved?.defaultGoalHistory) {
			for (const d of Object.values(this.settings.dashboards)) {
				if (isGoalMinutes(d.dailyGoalMinutes) && !d.defaultGoalHistory) {
					d.defaultGoalHistory = { [key]: d.dailyGoalMinutes };
				}
			}
			this.settings.dataVersion = CURRENT_DATA_VERSION;
			await this.saveSettings();
		} else if (renamed) {
			await this.saveSettings();
		}
	}

	async saveSettings(): Promise<void> {
		const save = this.settingsWrite.then(() => this.saveData(this.settings));
		this.settingsWrite = save.catch(() => {});
		await save;
	}

	// ---------- study tasks ----------

	private writeTasks(dashId: string, update: (old: StudyTask[]) => StudyTask[]): Promise<boolean> {
		const write = this.taskWrite.then(async () => {
			const dash = this.getDashboard(dashId);
			const before = dash.tasks;
			const current = before ?? [];
			const next = update(current);
			if (current === next) return false;
			dash.tasks = next;
			try {
				await this.saveSettings();
			} catch {
				dash.tasks = before;
				new Notice("Study Log couldn't save the task change. Please try again.");
				this.refresh();
				return false;
			}
			this.refresh();
			return true;
		});
		this.taskWrite = write.then(() => {}, () => {});
		return write;
	}

	addStudyTask(dashId: string, data: Partial<TaskInput>): Promise<boolean> {
		const task = cleanTaskInput(data);
		if (!task.title) return Promise.resolve(false);
		return this.writeTasks(dashId, (old) => [{
			...task, id: Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, "0")).join(""), createdAt: new Date().toISOString(), completedAt: null,
		}, ...old]);
	}

	editStudyTask(dashId: string, id: string, data: TaskInput): Promise<boolean> {
		const fields = cleanTaskInput(data);
		if (!fields.title) return Promise.resolve(false);
		return this.writeTasks(dashId, (old) => old.some((t) => t.id === id)
			? old.map((t) => t.id === id ? { ...t, ...fields } : t) : old);
	}

	setStudyTaskDone(dashId: string, id: string, done: boolean): Promise<boolean> {
		return this.writeTasks(dashId, (old) => old.some((t) => t.id === id && Boolean(t.completedAt) !== done)
			? old.map((t) => t.id === id ? { ...t, completedAt: done ? new Date().toISOString() : null } : t)
			: old);
	}

	deleteStudyTask(dashId: string, id: string): Promise<boolean> {
		return this.writeTasks(dashId, (old) => old.some((t) => t.id === id) ? old.filter((t) => t.id !== id) : old);
	}

	// ---------- layout of the all-in-one dashboard ----------

	getLayout(dashId: string): Layout {
		return resolveLayout(this.getDashboard(dashId).layout);
	}

	async updateLayout(dashId: string, fn: (l: Layout) => Layout): Promise<void> {
		this.getDashboard(dashId).layout = fn(this.getLayout(dashId));
		await this.saveSettings();
		this.refresh();
	}

	async resetLayout(dashId: string): Promise<void> {
		delete this.getDashboard(dashId).layout;
		await this.saveSettings();
		this.refresh();
	}

	// ---------- click-to-filter (shared by every block of a dashboard) ----------

	getFilter(id: string): DashboardFilter {
		return this.filters[id] ?? { day: null, subject: null };
	}

	setFilter(id: string, patch: Partial<DashboardFilter>): void {
		this.filters[id] = { ...this.getFilter(id), ...patch };
		this.refresh();
	}

	// ---------- refresh plumbing ----------

	onRefresh(cb: () => void): () => void {
		this.listeners.add(cb);
		return () => {
			this.listeners.delete(cb);
		};
	}

	refresh(): void {
		for (const cb of [...this.listeners]) cb();
	}

	private updateStatus(): void {
		if (!this.statusEl) return;
		const running = this.store.allRunning()[0];
		if (!running) {
			this.statusEl.style.display = "none";
			return;
		}
		const dash = this.settings.dashboards[running.dashboardId];
		this.statusEl.style.display = "";
		this.statusEl.setText(
			`● ${running.subject || dash?.name || "Study"} ${formatClock(Date.now() - running.start.getTime())}`
		);
	}

	// ---------- dashboards ----------

	private mount(
		src: string,
		el: HTMLElement,
		ctx: MarkdownPostProcessorContext,
		sections: Section[],
		full = false
	): void {
		const id = parseId(src);
		if (!id) {
			el.createDiv({
				cls: "sd-empty",
				text: "Study Log: this block has no dashboard id. Run the command “Create study log”.",
			});
			return;
		}
		this.getDashboard(id);
		ctx.addChild(new DashboardBlock(el, this, id, sections, full));
	}

	/** Returns the dashboard, registering it on first sight (e.g. a note copied from another vault). */
	async setGreetingName(input: string): Promise<void> {
		const previous = this.settings.greetingName;
		const next = greetingName(input);
		if (next === greetingName(previous)) return;
		this.settings.greetingName = next;
		try {
			await this.saveSettings();
		} catch (err) {
			if (this.settings.greetingName === next) this.settings.greetingName = previous;
			throw err;
		}
		this.refresh();
	}

	getDashboard(id: string): DashboardInfo {
		let d = this.settings.dashboards[id];
		if (!d) {
			d = { id, name: studyLogTitle(id), subjects: [], lastSubject: "" };
			this.settings.dashboards[id] = d;
			void this.saveSettings();
		}
		return d;
	}

	async forgetDashboard(id: string): Promise<void> {
		delete this.settings.dashboards[id];
		await this.saveSettings();
		this.refresh();
	}

	async ensureSubject(dashId: string, subject: string): Promise<void> {
		const name = subject.trim();
		const d = this.getDashboard(dashId);
		if (!name || d.subjects.some((s) => s.toLowerCase() === name.toLowerCase())) return;
		d.subjects.push(name);
		await this.saveSettings();
		this.refresh();
	}

	/** Streak threshold for one dashboard: its own value, or the global default. */
	streakMinutes(dashId: string): number {
		return this.settings.dashboards[dashId]?.streakMinMinutes ?? this.settings.streakMinMinutes;
	}

	async setStreakMinutes(dashId: string, minutes: number): Promise<void> {
		if (!Number.isFinite(minutes) || minutes < 1) {
			new Notice("Enter a whole number of minutes, 1 or more.");
			return;
		}
		this.getDashboard(dashId).streakMinMinutes = Math.round(minutes);
		await this.saveSettings();
		this.refresh();
	}

	/** Dated overrides do not change the recurring goal or any other day. */
	goalMinutes(dashId: string, key = dayKey(new Date())): number | null {
		const d = this.settings.dashboards[dashId];
		return goalForDay(key, d?.goalsByDay, d?.defaultGoalHistory, this.settings.defaultGoalHistory);
	}

	async setGoalMinutes(dashId: string, minutes: number, key = dayKey(new Date())): Promise<void> {
		if (!isGoalMinutes(minutes)) {
			new Notice("Enter a whole number of minutes (0 turns the goal off for this day).");
			return;
		}
		const date = parseStamp(key + "T00:00");
		if (!date || dayKey(date) !== key || key > dayKey(new Date())) return;
		const d = this.getDashboard(dashId);
		d.goalsByDay = { ...d.goalsByDay, [key]: minutes };
		await this.saveSettings();
		this.refresh();
	}

	async setDefaultGoalMinutes(minutes: number, dashId?: string): Promise<void> {
		if (!isGoalMinutes(minutes)) return;
		const key = dayKey(new Date());
		if (dashId !== undefined) {
			const d = this.getDashboard(dashId);
			d.dailyGoalMinutes = minutes;
			d.defaultGoalHistory = { ...d.defaultGoalHistory, [key]: minutes };
		} else {
			this.settings.dailyGoalMinutes = minutes;
			this.settings.defaultGoalHistory[key] = minutes;
		}
		await this.saveSettings();
		this.refresh();
	}

	getHeatmapBands(dashId: string): HeatBand[] {
		return heatBands(this.getDashboard(dashId).heatmapBands);
	}

	async setHeatmapBands(dashId: string, bands: HeatBand[]): Promise<void> {
		if (!validHeatBands(bands)) throw new Error("Invalid heatmap bands");
		const dashboard = this.getDashboard(dashId);
		const previous = dashboard.heatmapBands;
		dashboard.heatmapBands = heatBands(bands);
		try {
			await this.saveSettings();
		} catch (error) {
			dashboard.heatmapBands = previous;
			throw error;
		}
		this.refresh();
	}

	/** How much of the window the dashboard uses on wide screens. */
	widthPct(dashId: string): number {
		const v = this.settings.dashboards[dashId]?.widthPct ?? this.settings.dashboardWidthPct;
		return Math.min(100, Math.max(50, Math.round(v)));
	}

	async setBreakdownMode(dashId: string, mode: BreakdownMode): Promise<void> {
		const dash = this.getDashboard(dashId);
		const previous = dash.breakdownMode;
		const next = normalizeBreakdownMode(mode);
		if (normalizeBreakdownMode(previous) === next) return;
		dash.breakdownMode = next;
		try {
			await this.saveSettings();
		} catch (err) {
			if (dash.breakdownMode === next) dash.breakdownMode = previous;
			throw err;
		} finally {
			this.refresh();
		}
	}

	graphLines(dashId: string): ChartLines {
		return chartLines(this.settings.dashboards[dashId]?.chartLines);
	}

	async setGraphLine(dashId: string, line: ChartLine, visible: boolean): Promise<void> {
		const dash = this.getDashboard(dashId);
		const next = { ...this.graphLines(dashId), [line]: visible };
		const previous = dash.chartLines;
		dash.chartLines = next;
		try {
			await this.saveSettings();
		} catch (err) {
			if (dash.chartLines === next) dash.chartLines = previous;
			throw err;
		} finally {
			this.refresh();
		}
	}

	graphHeight(dashId: string): number {
		return chartHeight(this.settings.dashboards[dashId]?.chartHeightPx);
	}

	async setGraphHeight(dashId: string, px: number): Promise<void> {
		const height = chartHeight(px);
		if (height === this.graphHeight(dashId)) return;
		this.getDashboard(dashId).chartHeightPx = height;
		await this.saveSettings();
		this.refresh();
	}

	async setWidthPct(dashId: string, pct: number): Promise<void> {
		this.getDashboard(dashId).widthPct = Math.min(100, Math.max(50, Math.round(pct)));
		await this.saveSettings();
		this.refresh();
	}

	async removeSubject(dashId: string, subject: string): Promise<void> {
		const d = this.getDashboard(dashId);
		d.subjects = d.subjects.filter((s) => s !== subject);
		if (d.lastSubject === subject) d.lastSubject = "";
		await this.saveSettings();
		this.refresh();
	}

	async ensureActivity(dashId: string, value: string): Promise<string> {
		const activity = value.trim();
		if (!activity) return "";
		const d = this.getDashboard(dashId);
		const choices = (d.activities ??= []);
		const existing = choices.find((a) => a.toLowerCase() === activity.toLowerCase());
		if (existing) return existing;
		choices.push(activity);
		await this.saveSettings();
		this.refresh();
		return activity;
	}

	async removeActivity(dashId: string, activity: string): Promise<void> {
		const d = this.getDashboard(dashId);
		d.activities = (d.activities ?? []).filter((a) => a !== activity);
		if (d.lastActivity === activity) d.lastActivity = "";
		await this.saveSettings();
		this.refresh();
	}

	// ---------- sessions ----------

	async startSession(dashId: string, subject: string, note: string, activity = ""): Promise<void> {
		if (this.store.getRunning(dashId)) {
			new Notice("A session is already running on this dashboard.");
			return;
		}
		try {
			const d = this.getDashboard(dashId);
			await this.ensureSubject(dashId, subject);
			const chosenActivity = await this.ensureActivity(dashId, activity);
			await this.store.start(dashId, subject.trim(), note.trim(), chosenActivity);
			d.lastSubject = subject.trim();
			d.lastActivity = chosenActivity;
			try {
				await this.saveSettings();
			} catch (error) {
				console.error(error);
				new Notice("Session started, but the timer selections could not be saved.");
			}
		} catch (e) {
			console.error(e);
			new Notice("Could not start the session: " + (e as Error).message);
		}
	}

	async stopSession(s: Session): Promise<void> {
		const hours = (Date.now() - s.start.getTime()) / 3.6e6;
		if (hours >= 12) {
			new Notice("This session has been running a long time. Set when it really ended.");
			new EditSessionModal(this.app, this, s, { mustSetEnd: true }).open();
			return;
		}
		try {
			await this.store.stop(s, new Date());
		} catch (e) {
			console.error(e);
			new Notice("Could not stop the session: " + (e as Error).message);
		}
	}

	async applyEdit(s: Session, input: EditInput): Promise<boolean> {
		await this.ensureSubject(s.dashboardId, input.subject);
		const activity = input.activity === undefined || input.activity.trim() === (s.activity ?? "")
			? s.activity
			: await this.ensureActivity(s.dashboardId, input.activity);
		return this.store.edit(s, { ...input, activity });
	}

	private pickDashboard(run: (d: DashboardInfo) => void): void {
		const list = Object.values(this.settings.dashboards);
		if (list.length === 0) {
			new Notice("No study logs yet. Run “Create study log” first.");
		} else if (list.length === 1) {
			run(list[0]);
		} else {
			new DashboardPicker(this.app, list, run).open();
		}
	}

	// ---------- commands ----------

	private createDashboardFlow(): void {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const suggested = view?.file ? studyLogTitle(view.file.basename) : "Study Log";
		new PromptModal(this.app, "Create study log", "Study log name", suggested, "Create", (name) => {
			void this.createDashboard(name);
		}).open();
	}

	private async createDashboard(name: string): Promise<void> {
		try {
			name = studyLogTitle(name);
			let id = slugify(name);
			let n = 2;
			const base = id;
			while (this.settings.dashboards[id] || Object.keys(this.settings.dashboards).some(old => studyLogSessionAlias(old, Object.keys(this.settings.dashboards)) === id)) id = `${base}-${n++}`;
			this.settings.dashboards[id] = { id, name, subjects: [], lastSubject: "" };
			await this.saveSettings();
			await this.store.ensureFolder(this.store.folderFor(id));

			const block = blockText("study-log", id) + "\n";
			const view = this.app.workspace.getActiveViewOfType(MarkdownView);
			if (view?.file) {
				if (view.getMode() === "source") view.editor.replaceSelection(block);
				else await this.app.vault.append(view.file, "\n" + block);
			} else {
				const path = await this.freeNotePath(name);
				const file = await this.app.vault.create(path, block);
				await this.app.workspace.getLeaf(false).openFile(file);
			}
			this.refresh();
			new Notice(`Study log “${name}” created.`);
		} catch (e) {
			console.error(e);
			new Notice("Could not create the dashboard: " + (e as Error).message);
		}
	}

	private async freeNotePath(name: string): Promise<string> {
		const clean = name.replace(/[\\/:*?"<>|#^[\]]/g, "").trim() || "Study Log";
		let path = normalizePath(`${clean}.md`);
		let i = 2;
		while (this.app.vault.getAbstractFileByPath(path)) path = normalizePath(`${clean} ${i++}.md`);
		return path;
	}

	private activeNote(): TFile | null {
		const f = this.app.workspace.getActiveFile();
		if (!f || f.extension !== "md") {
			new Notice("Open the study log note first.");
			return null;
		}
		return f;
	}

	private async convertActiveNote(): Promise<void> {
		const file = this.activeNote();
		if (!file) return;
		let count = 0;
		await this.app.vault.process(file, (text) => {
			const r = convertToCustom(text);
			count = r.count;
			return r.text;
		});
		new Notice(
			count
				? "Converted to custom blocks. You can now rearrange them."
				: "No Study Log block found in this note."
		);
	}

	private async updateActiveNote(): Promise<void> {
		const file = this.activeNote();
		if (!file) return;
		let added = 0;
		await this.app.vault.process(file, (text) => {
			const missing = findMissing(text);
			if (missing.length === 0) return text;
			let out = text.replace(/\s*$/, "") + "\n";
			for (const m of missing) {
				added += m.missing.length;
				out += "\n" + customLayout(m.id, m.missing);
			}
			return out;
		});
		new Notice(
			added ? `Added ${added} new block${added === 1 ? "" : "s"} at the end of the note.` : "Already up to date."
		);
	}
}
