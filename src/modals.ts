import { bandLabel, heatBands, validHeatBands } from "./heatmap";
import { App, FuzzySuggestModal, Modal, Notice, Setting, TFile, setIcon } from "obsidian";
import type StudyDashboardPlugin from "./main";
import type { DashboardInfo, Session } from "./types";
import { dayKey, formatDuration, goalHoursInput, goalMinutesFromHours, sessionMs, timeKey } from "./stats";
import { sessionsToCsv } from "./logic";
import { TASK_NOTE_MAX, TASK_TITLE_MAX, type TaskInput } from "./tasks";
import { NO_SUBJECT } from "./types";

export class PromptModal extends Modal {
	constructor(
		app: App,
		private heading: string,
		private placeholder: string,
		private initial: string,
		private cta: string,
		private onSubmit: (value: string) => void
	) {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText(this.heading);
		let value = this.initial;
		const input = this.contentEl.createEl("input", { type: "text", cls: "sd-input", attr: { "aria-label": this.placeholder } });
		input.value = this.initial;
		input.placeholder = this.placeholder;
		input.addEventListener("input", () => (value = input.value));
		const submit = () => {
			const v = value.trim();
			if (!v) return;
			this.close();
			this.onSubmit(v);
		};
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				submit();
			}
		});
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText(this.cta).setCta().onClick(submit))
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
		window.setTimeout(() => input.focus(), 0);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** All bands, previews and actions live in this one dialog. */
export class HeatmapModal extends Modal {
	constructor(private plugin: StudyDashboardPlugin, private dashId: string, private returnFocus?: () => void) {
		super(plugin.app);
	}

	onOpen(): void {
		this.titleEl.setText("Heatmap settings");
		const form = this.contentEl.createEl("form", { cls: "sd-heat-settings", attr: { novalidate: "" } });
		form.createDiv({ cls: "sd-muted", text: "Set the minimum goal percentage and color for each band. These settings apply to this dashboard, including past heatmap colors. Study logs and goals stay the same." });
		const headings = form.createDiv("sd-heat-setting-row sd-heat-setting-head");
		for (const text of ["Range", "Starts at (%)", "Color"]) headings.createSpan({ text });
		const rows = this.plugin.getHeatmapBands(this.dashId).map((band, i) => {
			const row = form.createDiv("sd-heat-setting-row");
			const range = row.createSpan("sd-heat-setting-range");
			const percent = row.createEl("input", {
				type: "number", attr: { min: "0", step: "1", inputmode: "numeric", "aria-label": `Band ${i + 1} starts at (%)` },
			});
			percent.readOnly = i === 0;
			percent.value = String(band.minPercent);
			const colorGroup = row.createDiv("sd-heat-setting-color");
			const picker = colorGroup.createEl("input", { type: "color", attr: { "aria-label": `Pick color for band ${i + 1}` } });
			picker.value = band.color;
			const hex = colorGroup.createEl("input", { type: "text", attr: {
				"aria-label": `Hex color for band ${i + 1}`, maxlength: "7", spellcheck: "false", autocapitalize: "off",
			} });
			hex.value = band.color;
			return { range, percent, picker, hex };
		});
		const error = form.createDiv({ cls: "sd-heat-setting-error", attr: { role: "alert" } });
		const read = () => rows.map(({ percent, hex }) => ({
			minPercent: percent.value.trim() ? percent.valueAsNumber : NaN,
			color: hex.value.trim(),
		}));
		const preview = () => {
			const bands = read();
			const valid = validHeatBands(bands);
			rows.forEach(({ range }, i) => range.setText(valid ? bandLabel(bands[i].minPercent, bands[i + 1]?.minPercent) : `Band ${i + 1}`));
			error.setText("");
		};
		rows.forEach(({ percent, picker, hex }) => {
			percent.addEventListener("input", preview);
			picker.addEventListener("input", () => { hex.value = picker.value; preview(); });
			hex.addEventListener("input", () => { if (/^#[a-f0-9]{6}$/i.test(hex.value.trim())) picker.value = hex.value.trim(); preview(); });
		});
		preview();
		const actions = form.createDiv("sd-heat-setting-actions");
		const reset = actions.createEl("button", { type: "button", text: "Reset to defaults" });
		reset.onclick = () => {
			heatBands().forEach((band, i) => {
				rows[i].percent.value = String(band.minPercent);
				rows[i].hex.value = rows[i].picker.value = band.color;
			});
			preview();
		};
		const cancel = actions.createEl("button", { type: "button", text: "Cancel" });
		cancel.onclick = () => this.close();
		const save = actions.createEl("button", { type: "submit", cls: "mod-cta", text: "Save" });
		form.addEventListener("submit", async (event) => {
			event.preventDefault();
			if (save.disabled) return;
			const bands = read();
			if (!validHeatBands(bands)) {
				error.setText("Use increasing whole percentages and colors like #26b14f.");
				return;
			}
			for (const control of Array.from(form.querySelectorAll("input, button"))) (control as HTMLInputElement | HTMLButtonElement).disabled = true;
			try {
				await this.plugin.setHeatmapBands(this.dashId, bands);
				this.close();
				this.contentEl.ownerDocument.defaultView?.requestAnimationFrame(() => {
					const active = this.contentEl.ownerDocument.activeElement;
					if (!active || active === this.contentEl.ownerDocument.body) this.returnFocus?.();
				});
			} catch {
				error.setText("Could not save heatmap settings. Please try again.");
				for (const control of Array.from(form.querySelectorAll("input, button"))) (control as HTMLInputElement | HTMLButtonElement).disabled = false;
			}
		});
	}

	onClose(): void { this.contentEl.empty(); }
}

type GoalMode = "choose" | "default" | "date";

/** One entry point for the dashboard's two goal types and for historical edits. */
export class StudyGoalModal extends Modal {
	constructor(
		private plugin: StudyDashboardPlugin,
		private dashId: string,
		private initialMode: GoalMode = "choose",
		private key = dayKey(new Date()),
	) {
		super(plugin.app);
	}

	onOpen(): void {
		if (this.initialMode === "choose") this.choose();
		else this.edit(this.initialMode);
	}

	onClose(): void { this.contentEl.empty(); }

	private defaultMinutes(): number {
		return this.plugin.getDashboard(this.dashId).dailyGoalMinutes ?? this.plugin.settings.dailyGoalMinutes;
	}

	private choose(): void {
		this.contentEl.empty();
		this.titleEl.setText("Study goal");
		const options = [
			{ mode: "default", name: "Default goal", minutes: this.defaultMinutes(), scope: "Applies from today onward unless you set a goal for a specific date." },
			{ mode: "date", name: "Today’s goal", minutes: this.plugin.goalMinutes(this.dashId, this.key), scope: "Changes today only. Your recurring default stays the same." },
		] as const;
		for (const option of options) {
			const current = option.minutes === null ? "Not recorded" : option.minutes === 0 ? "Off" : formatDuration(option.minutes * 60000);
			new Setting(this.contentEl)
				.setName(option.name + " · " + current)
				.setDesc(option.scope)
				.addButton((b) => b.setButtonText(option.name).onClick(() => this.edit(option.mode)));
		}
	}

	private edit(mode: "default" | "date"): void {
		this.contentEl.empty();
		const recurring = mode === "default";
		const today = this.key === dayKey(new Date());
		const heading = recurring ? "Default goal" : today ? "Today’s goal" : `Study goal for ${this.key}`;
		this.titleEl.setText(heading);
		const scope = recurring
			? "This applies from today onward for this dashboard. Earlier days and date-specific goals won’t change."
			: "This changes only the selected date. Your default won’t change.";
		this.contentEl.createEl("p", { text: scope });
		const input = this.contentEl.createEl("input", {
			type: "text", cls: "sd-input",
			attr: { inputmode: "decimal", "aria-label": "Goal in hours", placeholder: "e.g. 7.5" },
		});
		input.value = goalHoursInput(recurring ? this.defaultMinutes() : this.plugin.goalMinutes(this.dashId, this.key));
		this.contentEl.createEl("p", { cls: "setting-item-description", text: "Enter hours. For example, 7.5 is 7 hours 30 minutes. Enter 0 to turn the goal off." });
		const error = this.contentEl.createDiv({ cls: "setting-item-description", attr: { role: "alert" } });
		input.addEventListener("input", () => { error.setText(""); input.removeAttribute("aria-invalid"); });
		let saving = false;
		const submit = async () => {
			if (saving) return;
			const minutes = goalMinutesFromHours(input.value);
			if (minutes === null) {
				error.setText("Enter a valid number of hours, such as 7.5 or 0.");
				input.setAttribute("aria-invalid", "true");
				input.focus();
				return;
			}
			saving = true;
			try {
				if (recurring) await this.plugin.setDefaultGoalMinutes(minutes, this.dashId);
				else await this.plugin.setGoalMinutes(this.dashId, minutes, this.key);
				this.close();
			} catch {
				error.setText("Couldn’t save the goal. Try again.");
			} finally {
				saving = false;
			}
		};
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") { e.preventDefault(); void submit(); }
		});
		const actions = new Setting(this.contentEl).addButton((b) => b.setButtonText("Save").setCta().onClick(submit));
		if (this.initialMode === "choose") actions.addButton((b) => b.setButtonText("Back").onClick(() => this.choose()));
		actions.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
		window.setTimeout(() => { if (input.isConnected) { input.focus(); input.select(); } }, 0);
	}
}

export class ConfirmModal extends Modal {
	constructor(
		app: App,
		private heading: string,
		private message: string,
		private cta: string,
		private onConfirm: () => void
	) {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText(this.heading);
		this.contentEl.createEl("p", { text: this.message });
		new Setting(this.contentEl)
			.addButton((b) =>
				b
					.setButtonText(this.cta)
					.setWarning()
					.onClick(() => {
						this.close();
						this.onConfirm();
					})
			)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class SubjectsModal extends Modal {
	constructor(app: App, private plugin: StudyDashboardPlugin, private dashId: string, private kind: "subject" | "activity" = "subject") {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText(this.kind === "subject" ? "Subjects" : "Activities");
		this.draw();
	}

	private draw(): void {
		const el = this.contentEl;
		el.empty();
		const dash = this.plugin.getDashboard(this.dashId);
		el.createEl("p", {
			cls: "setting-item-description",
			text: `These appear in the ${this.kind} dropdown. Removing an option does not change past sessions.`,
		});
		const values = this.kind === "subject" ? dash.subjects : dash.activities ?? [];
		if (values.length === 0) el.createEl("p", { text: "No options yet." });
		for (const subject of values) {
			new Setting(el).setName(subject).addExtraButton((b) =>
				b
					.setIcon("trash-2")
					.setTooltip("Remove")
					.onClick(async () => {
						if (this.kind === "activity") await this.plugin.removeActivity(this.dashId, subject);
						else await this.plugin.removeSubject(this.dashId, subject);
						this.draw();
					})
			);
		}
		let value = "";
		const add = async () => {
			const v = value.trim();
			if (!v) return;
			if (this.kind === "activity") await this.plugin.ensureActivity(this.dashId, v);
			else await this.plugin.ensureSubject(this.dashId, v);
			this.draw();
		};
		new Setting(el)
			.addText((t) => {
				t.setPlaceholder("New " + this.kind);
				t.onChange((v) => (value = v));
				t.inputEl.addEventListener("keydown", (e) => {
					if (e.key === "Enter") {
						e.preventDefault();
						void add();
					}
				});
			})
			.addButton((b) => b.setButtonText("Add").setCta().onClick(() => void add()));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class EditSessionModal extends Modal {
	constructor(
		app: App,
		private plugin: StudyDashboardPlugin,
		private session: Session,
		private opts: { mustSetEnd?: boolean } = {}
	) {
		super(app);
	}

	onOpen(): void {
		const s = this.session;
		this.titleEl.setText(`Edit Session ${s.session}`);
		const el = this.contentEl;

		let date = dayKey(s.start);
		let startTime = timeKey(s.start);
		let endTime = s.end && !this.opts.mustSetEnd ? timeKey(s.end) : "";
		let subject = s.subject;
		let activity = s.activity ?? "";
		let note = s.note;

		if (this.opts.mustSetEnd) {
			el.createEl("p", {
				cls: "sd-warn",
				text: "This session has been running for a long time. Set the time it really ended.",
			});
		}
		el.createEl("p", {
			cls: "setting-item-description",
			text: "Changes are saved with a note in the session that records what it was before.",
		});

		new Setting(el).setName("Date").addText((t) => {
			t.inputEl.type = "date";
			t.setValue(date).onChange((v) => (date = v));
		});
		new Setting(el).setName("Start").addText((t) => {
			t.inputEl.type = "time";
			t.setValue(startTime).onChange((v) => (startTime = v));
		});
		new Setting(el)
			.setName("End")
			.setDesc(
				this.opts.mustSetEnd
					? "Required."
					: "Leave empty to keep the session running. If earlier than the start, it ends the next day."
			)
			.addText((t) => {
				t.inputEl.type = "time";
				t.setValue(endTime).onChange((v) => (endTime = v));
			});

		const listId = "sd-subjects-" + Math.random().toString(36).slice(2);
		new Setting(el).setName("Subject").addText((t) => {
			t.setValue(subject).onChange((v) => (subject = v));
			t.inputEl.setAttribute("list", listId);
			const dl = el.createEl("datalist");
			dl.id = listId;
			for (const sub of this.plugin.getDashboard(s.dashboardId).subjects) {
				dl.createEl("option", { value: sub });
			}
		});
		const activityId = listId + "-activities";
		new Setting(el).setName("Activity").addText((t) => {
			t.setValue(activity).onChange((v) => (activity = v));
			t.inputEl.setAttribute("list", activityId);
			const dl = el.createEl("datalist");
			dl.id = activityId;
			for (const a of this.plugin.getDashboard(s.dashboardId).activities ?? []) {
				dl.createEl("option", { value: a });
			}
		});
		new Setting(el).setName("Note").addText((t) => {
			t.setValue(note).onChange((v) => (note = v));
		});

		const save = async () => {
			if (!date || !startTime) {
				new Notice("Date and start time are required.");
				return;
			}
			if (this.opts.mustSetEnd && !endTime) {
				new Notice("Set an end time to stop this session.");
				return;
			}
			if (endTime && endTime === startTime) {
				new Notice("End time must be different from the start time.");
				return;
			}
			try {
				const changed = await this.plugin.applyEdit(s, {
					date,
					startTime,
					endTime,
					subject: subject.trim(),
					activity: activity.trim(),
					note: note.trim(),
				});
				new Notice(changed ? "Session updated." : "Nothing changed.");
				this.close();
			} catch (e) {
				console.error(e);
				new Notice("Could not save: " + (e as Error).message);
			}
		};

		new Setting(el)
			.addButton((b) => b.setButtonText("Save").setCta().onClick(() => void save()))
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class DashboardPicker extends FuzzySuggestModal<DashboardInfo> {
	constructor(app: App, private items: DashboardInfo[], private onPick: (d: DashboardInfo) => void) {
		super(app);
		this.setPlaceholder("Choose a study log");
	}

	getItems(): DashboardInfo[] {
		return this.items;
	}

	getItemText(item: DashboardInfo): string {
		return item.name;
	}

	onChooseItem(item: DashboardInfo): void {
		this.onPick(item);
	}
}

type SortKey = "date" | "session" | "duration" | "subject";

/** Every session of one dashboard in a searchable, sortable table, with CSV export. */
export class DataModal extends Modal {
	private query = "";
	private sortKey: SortKey = "date";
	private asc = false;

	constructor(app: App, private plugin: StudyDashboardPlugin, private dashId: string) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("sd-data-modal");
		this.render();
	}

	private rows(): Session[] {
		const now = new Date();
		const q = this.query.trim().toLowerCase();
		let list = this.plugin.store.list(this.dashId);
		if (q) {
			list = list.filter((s) =>
				[dayKey(s.start), s.subject, s.activity, s.note, `session ${s.session}`].join(" ").toLowerCase().includes(q)
			);
		}
		const dir = this.asc ? 1 : -1;
		const key = this.sortKey;
		return [...list].sort((a, b) => {
			let r = 0;
			if (key === "date") r = a.start.getTime() - b.start.getTime();
			else if (key === "session") r = a.session - b.session || a.start.getTime() - b.start.getTime();
			else if (key === "duration") r = sessionMs(a, now) - sessionMs(b, now);
			else r = (a.subject || NO_SUBJECT).localeCompare(b.subject || NO_SUBJECT);
			return r * dir;
		});
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		const dash = this.plugin.getDashboard(this.dashId);
		const now = new Date();
		const rows = this.rows();
		const total = rows.reduce((n, s) => n + sessionMs(s, now), 0);

		contentEl.createEl("h2", { text: `${dash.name}: all data` });

		const bar = contentEl.createDiv("sd-data-bar");
		const search = bar.createEl("input", { type: "text", cls: "sd-data-search" });
		search.placeholder = "Search date, subject, activity or note";
		search.value = this.query;
		search.addEventListener("input", () => {
			this.query = search.value;
			this.renderTable(table, foot);
		});
		const copy = bar.createEl("button", { text: "Copy CSV" });
		copy.addEventListener("click", () => {
			void navigator.clipboard.writeText(sessionsToCsv(this.rows())).then(
				() => new Notice("CSV copied to the clipboard."),
				() => new Notice("Could not copy. Use Save CSV instead.")
			);
		});
		const save = bar.createEl("button", { cls: "mod-cta", text: "Save CSV to vault" });
		save.addEventListener("click", () => void this.saveCsv());

		const wrap = contentEl.createDiv("sd-data-wrap");
		const table = wrap.createEl("table", { cls: "sd-data-table" });
		const foot = contentEl.createDiv("sd-data-foot");
		this.renderTable(table, foot);
		void total;
	}

	private renderTable(table: HTMLElement, foot: HTMLElement): void {
		table.empty();
		foot.empty();
		const now = new Date();
		const rows = this.rows();
		const head = table.createEl("thead").createEl("tr");
		const cols: [string, SortKey | null][] = [
			["Date", "date"],
			["#", "session"],
			["Start", null],
			["End", null],
			["Duration", "duration"],
			["Subject", "subject"],
			["Activity", null],
			["Note", null],
		];
		for (const [label, key] of cols) {
			const th = head.createEl("th", { text: label });
			if (!key) continue;
			th.addClass("is-sortable");
			if (this.sortKey === key) th.setText(label + (this.asc ? " ▲" : " ▼"));
			th.addEventListener("click", () => {
				if (this.sortKey === key) this.asc = !this.asc;
				else {
					this.sortKey = key;
					this.asc = key === "subject";
				}
				this.render();
			});
		}
		const body = table.createEl("tbody");
		for (const s of rows) {
			const tr = body.createEl("tr");
			tr.createEl("td", { text: dayKey(s.start) });
			tr.createEl("td", { text: String(s.session) });
			tr.createEl("td", { text: timeKey(s.start) });
			tr.createEl("td", { text: s.end ? timeKey(s.end) : "running" });
			tr.createEl("td", { text: formatDuration(sessionMs(s, now)) });
			tr.createEl("td", { text: s.subject || NO_SUBJECT });
			tr.createEl("td", { text: s.activity ?? "" });
			tr.createEl("td", { text: s.note + (s.edited ? " (edited)" : "") });
			tr.addEventListener("click", () => {
				const f = this.app.vault.getAbstractFileByPath(s.path);
				if (f instanceof TFile) {
					void this.app.workspace.getLeaf(false).openFile(f);
					this.close();
				}
			});
		}
		if (rows.length === 0) {
			const tr = body.createEl("tr");
			tr.createEl("td", { text: "No sessions match.", attr: { colspan: "7" } });
		}
		const total = rows.reduce((n, s) => n + sessionMs(s, now), 0);
		const icon = foot.createSpan("sd-data-foot-icon");
		setIcon(icon, "table");
		foot.createSpan({
			text: `${rows.length} session${rows.length === 1 ? "" : "s"} · ${formatDuration(total)} total. Click a row to open its note.`,
		});
	}

	private async saveCsv(): Promise<void> {
		const root = this.plugin.settings.rootFolder.replace(/\/+$/, "");
		const path = `${root}/${this.dashId}-export.csv`;
		const csv = sessionsToCsv(this.rows());
		try {
			await this.plugin.store.ensureFolder(root);
			const existing = this.app.vault.getAbstractFileByPath(path);
			if (existing instanceof TFile) await this.app.vault.modify(existing, csv);
			else await this.app.vault.create(path, csv);
			new Notice(`Saved ${path}`);
		} catch (e) {
			new Notice(`Could not save the CSV: ${(e as Error).message}`);
		}
	}
}

/** Keep the dashboard compact; optional task fields live in this dialog. */
export class StudyTaskModal extends Modal {
	constructor(
		app: App,
		private initial: TaskInput,
		private subjects: string[],
		private isNew: boolean,
		private onSubmit: (value: TaskInput) => Promise<boolean>,
	) {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText(this.isNew ? "Add study task" : "Edit study task");
		const fields = this.contentEl.createDiv("sd-task-fields");
		const label = (name: string) => {
			const row = fields.createEl("label");
			row.createSpan({ text: name });
			return row;
		};
		const title = label("Task").createEl("input", { type: "text", cls: "sd-input" });
		title.maxLength = TASK_TITLE_MAX;
		title.value = this.initial.title;
		const subject = label("Subject (optional)").createEl("select", { cls: "dropdown" });
		subject.createEl("option", { text: "No subject", attr: { value: "" } });
		for (const s of new Set([...this.subjects, this.initial.subject].filter(Boolean))) {
			subject.createEl("option", { text: s, attr: { value: s } });
		}
		subject.value = this.initial.subject;
		const due = label("Due date (optional)").createEl("input", { type: "date", cls: "sd-input" });
		due.value = this.initial.due;
		const note = label("Notes (optional)").createEl("textarea", { cls: "sd-input", attr: { rows: "3" } });
		note.value = this.initial.note;
		note.maxLength = TASK_NOTE_MAX;
		const actions = this.contentEl.createDiv("sd-task-modal-actions");
		const cancel = actions.createEl("button", { text: "Cancel" });
		cancel.addEventListener("click", () => this.close());
		const save = actions.createEl("button", { cls: "mod-cta", text: this.isNew ? "Add task" : "Save task" });
		const submit = async () => {
			if (save.disabled) return;
			if (!title.value.trim()) { title.focus(); return; }
			save.disabled = true;
			try {
				if (await this.onSubmit({ title: title.value, subject: subject.value, due: due.value, note: note.value })) this.close();
			} finally {
				save.disabled = false;
			}
		};
		title.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); void submit(); }
		});
		save.addEventListener("click", () => void submit());
		title.focus();
	}

	onClose(): void { this.contentEl.empty(); }
}
