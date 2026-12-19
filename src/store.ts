import { App, TAbstractFile, TFile, normalizePath } from "obsidian";
import type { PluginSettings, Session } from "./types";
import { dayKey, localStamp, parseStamp, timeKey } from "./stats";
import {
	appendHistory,
	buildContent,
	EditInput,
	minutesBetween,
	nextSessionNumber,
	studyLogSessionAlias,
	resolveStudyLogSessionId,
	planEdit,
} from "./logic";

/**
 * Keeps every session note in memory so dashboards render instantly.
 * The notes in the vault are the single source of truth: this index is
 * rebuilt from their frontmatter whenever Obsidian starts.
 */
export class SessionStore {
	private sessions = new Map<string, Session>();

	constructor(
		private app: App,
		private getSettings: () => PluginSettings,
		private notify: () => void
	) {}

	// ---------- paths ----------

	rootPrefix(): string {
		return normalizePath(this.getSettings().rootFolder) + "/";
	}

	folderFor(dashId: string): string {
		const settings = this.getSettings();
		const old = normalizePath(`${settings.rootFolder}/${dashId}`);
		const alias = normalizePath(`${settings.rootFolder}/${studyLogSessionAlias(dashId, Object.keys(settings.dashboards))}`);
		return this.app.vault.getAbstractFileByPath(old) ? old : alias;
	}

	private inRoot(path: string): boolean {
		return path.startsWith(this.rootPrefix());
	}

	async ensureFolder(path: string): Promise<void> {
		const target = normalizePath(path);
		if (this.app.vault.getAbstractFileByPath(target)) return;
		let current = "";
		for (const part of target.split("/")) {
			current = current ? `${current}/${part}` : part;
			if (!this.app.vault.getAbstractFileByPath(current)) {
				await this.app.vault.createFolder(current);
			}
		}
	}

	private fileFor(path: string): TFile | null {
		const f = this.app.vault.getAbstractFileByPath(path);
		return f instanceof TFile ? f : null;
	}

	private freePath(folder: string, date: string, number: number): { path: string; number: number } {
		let n = number;
		let path = normalizePath(`${folder}/${date} Session ${n}.md`);
		while (this.app.vault.getAbstractFileByPath(path)) {
			n++;
			path = normalizePath(`${folder}/${date} Session ${n}.md`);
		}
		return { path, number: n };
	}

	// ---------- index ----------

	reindexAll(): void {
		this.sessions.clear();
		for (const f of this.app.vault.getMarkdownFiles()) {
			if (!this.inRoot(f.path)) continue;
			const s = this.parse(f);
			if (s) this.sessions.set(f.path, s);
		}
		this.notify();
	}

	upsertFromCache(f: TFile): void {
		if (!this.inRoot(f.path)) return;
		const s = this.parse(f);
		if (s) this.sessions.set(f.path, s);
		else this.sessions.delete(f.path);
		this.notify();
	}

	drop(path: string): void {
		if (this.sessions.delete(path)) this.notify();
	}

	moved(file: TAbstractFile, oldPath: string): void {
		const s = this.sessions.get(oldPath);
		if (s) {
			this.sessions.delete(oldPath);
			s.path = file.path;
			this.sessions.set(file.path, s);
			this.notify();
		} else if (file instanceof TFile) {
			this.upsertFromCache(file);
		}
	}

	private parse(f: TFile): Session | null {
		const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
		if (!fm || typeof fm.dashboard !== "string" || !fm.dashboard) return null;
		const start = parseStamp(fm.start);
		if (!start) return null;
		return {
			path: f.path,
			dashboardId: resolveStudyLogSessionId(fm.dashboard, Object.keys(this.getSettings().dashboards)),
			session: Number(fm.session) || 0,
			start,
			end: parseStamp(fm.end),
			subject: fm.subject ? String(fm.subject) : "",
			activity: typeof fm.activity === "string" ? fm.activity : "",
			note: fm.note ? String(fm.note) : "",
			edited: fm.edited === true,
		};
	}

	// ---------- queries ----------

	list(dashId: string): Session[] {
		return [...this.sessions.values()]
			.filter((s) => s.dashboardId === dashId)
			.sort((a, b) => b.start.getTime() - a.start.getTime());
	}

	getRunning(dashId: string): Session | null {
		return this.list(dashId).find((s) => !s.end) ?? null;
	}

	allRunning(): Session[] {
		return [...this.sessions.values()]
			.filter((s) => !s.end)
			.sort((a, b) => b.start.getTime() - a.start.getTime());
	}

	nextNumber(dashId: string, date: string): number {
		return nextSessionNumber(this.list(dashId), date);
	}

	// ---------- changes ----------

	async start(dashId: string, subject: string, note: string, activity = ""): Promise<Session> {
		const now = new Date();
		const date = dayKey(now);
		const folder = this.folderFor(dashId);
		await this.ensureFolder(folder);
		const { path, number } = this.freePath(folder, date, this.nextNumber(dashId, date));
		const data: Omit<Session, "path"> = {
			dashboardId: dashId,
			session: number,
			start: now,
			end: null,
			subject,
			activity,
			note,
			edited: false,
		};
		await this.app.vault.create(path, buildContent({
			...data, dashboardId: studyLogSessionAlias(dashId, Object.keys(this.getSettings().dashboards)),
		}));
		const session: Session = { ...data, path };
		this.sessions.set(path, session);
		this.notify();
		return session;
	}

	async stop(s: Session, end: Date): Promise<void> {
		const file = this.fileFor(s.path);
		if (!file) throw new Error("Session note not found");
		await this.app.fileManager.processFrontMatter(file, (fm) => {
			fm.end = localStamp(end);
			fm.duration = minutesBetween(s.start, end);
		});
		s.end = end;
		this.notify();
	}

	/** Returns false when nothing changed. */
	async edit(s: Session, input: EditInput): Promise<boolean> {
		const file = this.fileFor(s.path);
		if (!file) throw new Error("Session note not found");
		const plan = planEdit(s, input);
		if (plan.changes.length === 0) return false;

		let number = s.session;
		let path = s.path;
		if (plan.dateChanged) {
			const others = this.list(s.dashboardId).filter((x) => x.path !== s.path);
			const wanted = nextSessionNumber(others, dayKey(plan.start));
			const free = this.freePath(this.folderFor(s.dashboardId), dayKey(plan.start), wanted);
			number = free.number;
			path = free.path;
			await this.app.fileManager.renameFile(file, path);
			plan.changes.push(`session: ${s.session} → ${number}`);
		}

		await this.app.fileManager.processFrontMatter(file, (fm) => {
			fm.session = number;
			fm.date = dayKey(plan.start);
			fm.start = localStamp(plan.start);
			fm.end = plan.end ? localStamp(plan.end) : "";
			fm.duration = plan.end ? minutesBetween(plan.start, plan.end) : "";
			fm.subject = plan.subject;
			if (plan.activity) fm.activity = plan.activity;
			else delete fm.activity;
			fm.note = plan.note;
			fm.edited = true;
		});

		const now = new Date();
		const line = `- ${dayKey(now)} ${timeKey(now)} — ${plan.changes.join("; ")}`;
		await this.app.vault.process(file, (data) => appendHistory(data, line));

		this.sessions.delete(s.path);
		this.sessions.set(path, {
			path,
			dashboardId: s.dashboardId,
			session: number,
			start: plan.start,
			end: plan.end,
			subject: plan.subject,
			activity: plan.activity,
			note: plan.note,
			edited: true,
		});
		this.notify();
		return true;
	}

	async remove(s: Session): Promise<void> {
		const file = this.fileFor(s.path);
		if (file) await this.app.fileManager.trashFile(file);
		this.sessions.delete(s.path);
		this.notify();
	}
}
