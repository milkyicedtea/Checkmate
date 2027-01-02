import { BasePage, Tabs, Tab, TabIcon } from "@/Components/design-elements";
import { ListOrdered, ScrollText, Stethoscope, type LucideIcon } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { TabLogs } from "@/Pages/Logs/TabLogs";
import { TabQueue } from "@/Pages/Logs/TabQueue";
import { TabDiagnostics } from "@/Pages/Logs/TabDiagnostics";

const LOGS_TABS: {
	key: LogsTabKey;
	labelKey: string;
	icon: LucideIcon;
}[] = [
	{
		key: "logs",
		labelKey: "pages.logs.tabs.logs",
		icon: ScrollText,
	},
	{
		key: "queue",
		labelKey: "pages.logs.tabs.queue",
		icon: ListOrdered,
	},
	{
		key: "diagnostics",
		labelKey: "pages.logs.tabs.diagnostics",
		icon: Stethoscope,
	},
];

type LogsTabKey = "logs" | "queue" | "diagnostics";

const LogsPage = () => {
	const { t } = useTranslation();
	const [searchParams, setSearchParams] = useSearchParams();
	const requestedTab = searchParams.get("tab");
	const firstTab: LogsTabKey = LOGS_TABS[0].key;
	const activeTab: LogsTabKey =
		LOGS_TABS.find((tab) => tab.key === requestedTab)?.key ?? firstTab;

	const handleTabChange = (tab: LogsTabKey) => {
		const updated = new URLSearchParams(searchParams);
		if (tab === firstTab) {
			updated.delete("tab");
		} else {
			updated.set("tab", tab);
		}
		setSearchParams(updated, { replace: true });
	};

	// Drop a "tab" param that does not resolve to a rendered tab, or that names
	// the first tab, which is addressed with no param at all.
	useEffect(() => {
		if (requestedTab === null) {
			return;
		}
		if (requestedTab === activeTab && activeTab !== firstTab) {
			return;
		}
		const updated = new URLSearchParams(searchParams);
		updated.delete("tab");
		setSearchParams(updated, { replace: true });
	}, [requestedTab, activeTab, firstTab, searchParams, setSearchParams]);

	return (
		<BasePage headerKey="logs">
			<Tabs
				value={activeTab}
				onChange={(_, value: LogsTabKey) => handleTabChange(value)}
			>
				{LOGS_TABS.map((tab) => (
					<Tab
						key={tab.key}
						value={tab.key}
						label={t(tab.labelKey)}
						icon={<TabIcon icon={tab.icon} />}
					/>
				))}
			</Tabs>
			{activeTab === "logs" && <TabLogs />}
			{activeTab === "queue" && <TabQueue />}
			{activeTab === "diagnostics" && <TabDiagnostics />}
		</BasePage>
	);
};

export default LogsPage;
