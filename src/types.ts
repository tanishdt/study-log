import type { BreakdownMode } from "./stats";
import type { ChartLines } from "./chart";
import type { HeatBand } from "./heatmap";

export interface Session {
	/** Vault path of the session note. */
	path: string;
	dashboardId: string;
	session: number;
	start: Date;
	/** null while the session is still running. */
	end: Date | null;
	subject: string;
	activity?: string;
	note: string;
	edited: boolean;
}

/** How the all-in-one dashboard is arranged (saved per dashboard). */
export interface Layout {
	order: Section[];
	hidden: Section[];
	/** Sections shown at half width on wide screens (side by side). */
	half: Section[];
	/** Width of each section on wide screens, in twelfths of the row (3, 4, 6, 8, 9 or 12). */
	spans: Record<Section, number>;
}

export interface StudyTask {
	id: string;
	title: string;
	subject: string;
	due: string;
	note: string;
	createdAt: string;
	completedAt: string | null;
}

export interface DashboardInfo {
	id: string;
	name: string;
	subjects: string[];
	activities?: string[];
	/** Checklist for this dashboard; tasks do not change logged study time. */
	tasks?: StudyTask[];
	lastSubject: string;
	/** Activity used for the last started session on this dashboard. */
	lastActivity?: string;
	/** Minutes needed in a day to count towards the streak. Falls back to the global setting. */
	streakMinMinutes?: number;
	/** Current recurring default for this dashboard; retained for older versions. */
	dailyGoalMinutes?: number;
	defaultGoalHistory?: Record<string, number>;
	goalsByDay?: Record<string, number>;
	heatmapBands?: HeatBand[];
	/** Saved plot height for the study time graph, in pixels. */
	chartHeightPx?: number;
	/** Whether goal and average overlays are shown on this dashboard. */
	chartLines?: Partial<ChartLines>;
	/** The last Group by selection for this dashboard. */
	breakdownMode?: BreakdownMode;
	/** How much of the window the dashboard uses on wide screens (50 to 100). */
	widthPct?: number;
	/** Custom arrangement of the all-in-one dashboard. Missing = default layout. */
	layout?: Partial<Layout>;
}

export interface PluginSettings {
	/** Optional personal name shown by the timer greeting in this vault. */
	greetingName?: string;
	rootFolder: string;
	/** 0 = Sunday, 1 = Monday */
	weekStart: 0 | 1;
	streakMinMinutes: number;
	/** Current global recurring default. Zero means no goal. */
	dailyGoalMinutes: number;
	defaultGoalHistory: Record<string, number>;
	/** Default width of the dashboard as a percentage of the window (50 to 100). */
	dashboardWidthPct: number;
	dashboards: Record<string, DashboardInfo>;
	dataVersion: number;
}

/** Click-to-filter state shared by all blocks of one dashboard (kept in memory only). */
export interface DashboardFilter {
	day: string | null; // YYYY-MM-DD
	subject: string | null;
}

export type Section = "timer" | "stats" | "graph" | "subjects" | "heatmap" | "sessions" | "tasks" | "data";
export const ALL_SECTIONS: Section[] = ["timer", "stats", "graph", "subjects", "heatmap", "sessions", "tasks", "data"];

export const CURRENT_DATA_VERSION = 2;
export const NO_SUBJECT = "No subject";
export const NO_ACTIVITY = "No activity";

export const DEFAULT_SETTINGS: PluginSettings = {
	rootFolder: "Study Logs",
	weekStart: 1,
	streakMinMinutes: 30,
	dailyGoalMinutes: 120,
	defaultGoalHistory: {},
	dashboardWidthPct: 75,
	dashboards: {},
	dataVersion: CURRENT_DATA_VERSION,
};
