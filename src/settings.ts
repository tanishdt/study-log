import { App, PluginSettingTab, Setting } from "obsidian";
import type StudyDashboardPlugin from "./main";
import { ConfirmModal, StudyGoalModal, SubjectsModal } from "./modals";

import { goalHoursInput, goalMinutesFromHours } from "./stats";

export class StudySettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: StudyDashboardPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const settings = this.plugin.settings;

		new Setting(containerEl)
			.setName("Sessions folder")
			.setDesc(
				"Where session notes are stored. Each dashboard gets its own subfolder. Changing this does not move existing notes."
			)
			.addText((t) =>
				t.setValue(settings.rootFolder).onChange(async (v) => {
					settings.rootFolder = v.trim() || "Study Logs";
					await this.plugin.saveSettings();
					this.plugin.store.reindexAll();
				})
			);

		new Setting(containerEl)
			.setName("Week starts on")
			.addDropdown((d) =>
				d
					.addOption("1", "Monday")
					.addOption("0", "Sunday")
					.setValue(String(settings.weekStart))
					.onChange(async (v) => {
						settings.weekStart = v === "0" ? 0 : 1;
						await this.plugin.saveSettings();
						this.plugin.refresh();
					})
			);

		new Setting(containerEl)
			.setName("Daily goal (default)")
			.setDesc("Recurring goal in hours, effective from today. Does not change prior days, date-specific goals or dashboards with their own default. Set 0 for no goal.")
			.addText((t) => {
				t.inputEl.setAttribute("inputmode", "decimal");
				t.inputEl.setAttribute("aria-label", "Global default goal in hours");
				t.setValue(goalHoursInput(settings.dailyGoalMinutes));
				t.inputEl.addEventListener("change", async () => {
					const minutes = goalMinutesFromHours(t.inputEl.value);
					if (minutes === null) { t.setValue(goalHoursInput(settings.dailyGoalMinutes)); return; }
					await this.plugin.setDefaultGoalMinutes(minutes);
					t.setValue(goalHoursInput(minutes));
				});
				t.inputEl.addEventListener("keydown", (e) => {
					if (e.key === "Enter") { e.preventDefault(); t.inputEl.blur(); }
				});
			});

		new Setting(containerEl)
			.setName("Dashboard width (default)")
			.setDesc("How much of the window the dashboard uses on wide screens. Each dashboard also has its own slider at the top. Narrow windows and phones always use the full width.")
			.addSlider((s) =>
				s
					.setLimits(50, 100, 5)
					.setValue(settings.dashboardWidthPct)
					.setDynamicTooltip()
					.onChange(async (v) => {
						settings.dashboardWidthPct = v;
						await this.plugin.saveSettings();
						this.plugin.refresh();
					})
			);

		new Setting(containerEl)
			.setName("Streak minimum (default)")
			.setDesc("Default minutes you need to study in a day for it to count towards your streak. Each dashboard can override this with the pencil on its Streak tile.")
			.addText((t) => {
				t.inputEl.type = "number";
				t.inputEl.min = "1";
				t.setValue(String(settings.streakMinMinutes)).onChange(async (v) => {
					const n = Math.max(1, Math.round(Number(v)) || 30);
					settings.streakMinMinutes = n;
					await this.plugin.saveSettings();
					this.plugin.refresh();
				});
			});

		new Setting(containerEl).setName("Dashboards").setHeading();
		const dashboards = Object.values(settings.dashboards);
		if (dashboards.length === 0) {
			containerEl.createEl("p", {
				cls: "setting-item-description",
				text: "None yet. Open a note and run the command “Create study dashboard”.",
			});
		}
		for (const d of dashboards) {
			new Setting(containerEl)
				.setName(d.name)
				.setDesc(`${d.subjects.length} subject${d.subjects.length === 1 ? "" : "s"} · id: ${d.id}`)
				.addButton((b) => b.setButtonText("Default goal").onClick(() =>
					new StudyGoalModal(this.plugin, d.id, "default").open()
				))
				.addButton((b) =>
					b.setButtonText("Subjects").onClick(() => new SubjectsModal(this.app, this.plugin, d.id).open())
				)
				.addButton((b) =>
					b.setButtonText("Activities").onClick(() => new SubjectsModal(this.app, this.plugin, d.id, "activity").open())
				)
				.addButton((b) =>
					b
						.setButtonText("Forget")
						.setWarning()
						.onClick(() =>
							new ConfirmModal(
								this.app,
								"Forget dashboard?",
								`“${d.name}” will be removed from this list. Your session notes are not deleted.`,
								"Forget",
								async () => {
									await this.plugin.forgetDashboard(d.id);
									this.display();
								}
							).open()
						)
				);
		}
	}
}
