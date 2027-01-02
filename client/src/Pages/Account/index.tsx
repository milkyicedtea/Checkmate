import { BasePage, Tabs, Tab, TabIcon } from "@/Components/design-elements";
import { Lock, Shield, User, Users, type LucideIcon } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";
import { useSearchParams } from "react-router-dom";
import { TabProfile } from "./TabProfile";
import { TabPassword } from "./TabPassword";
import { TabSecurity } from "./TabSecurity";
import { TabTeam } from "./TabTeam";
import type { RootState } from "@/Types/state";
import type { UserRole } from "@/Types/User";

const ACCOUNT_TABS: {
	key: AccountTabKey;
	labelKey: string;
	icon: LucideIcon;
	roles?: UserRole[];
}[] = [
	{ key: "profile", labelKey: "pages.account.tabs.profile", icon: User },
	{
		key: "password",
		labelKey: "pages.account.tabs.password",
		icon: Lock,
		roles: ["user", "admin", "superadmin"],
	},
	{
		key: "security",
		labelKey: "pages.account.tabs.security",
		icon: Shield,
		roles: ["user", "admin", "superadmin"],
	},
	{
		key: "team",
		labelKey: "pages.account.tabs.team",
		icon: Users,
		roles: ["admin", "superadmin"],
	},
];

type AccountTabKey = "profile" | "password" | "security" | "team";

const Account = () => {
	const { t } = useTranslation();
	const userRoles = useSelector((state: RootState) => state.auth.user?.role) ?? [];
	const [searchParams, setSearchParams] = useSearchParams();
	const visibleTabs = ACCOUNT_TABS.filter(
		(tab) => !tab.roles || tab.roles.some((role) => userRoles.includes(role))
	);

	const requestedTab = searchParams.get("tab");
	const firstVisibleTab: AccountTabKey = visibleTabs[0]?.key ?? "profile";
	const activeTab: AccountTabKey =
		visibleTabs.find((tab) => tab.key === requestedTab)?.key ?? firstVisibleTab;

	const handleTabChange = (tab: AccountTabKey) => {
		const updated = new URLSearchParams(searchParams);
		if (tab === firstVisibleTab) {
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
		if (requestedTab === activeTab && activeTab !== firstVisibleTab) {
			return;
		}
		const updated = new URLSearchParams(searchParams);
		updated.delete("tab");
		setSearchParams(updated, { replace: true });
	}, [requestedTab, activeTab, firstVisibleTab, searchParams, setSearchParams]);

	return (
		<BasePage headerKey="account">
			<Tabs
				value={activeTab}
				onChange={(_, value: AccountTabKey) => handleTabChange(value)}
			>
				{visibleTabs.map((tab) => (
					<Tab
						key={tab.key}
						value={tab.key}
						label={t(tab.labelKey)}
						icon={<TabIcon icon={tab.icon} />}
					/>
				))}
			</Tabs>
			{activeTab === "profile" && <TabProfile />}
			{activeTab === "password" && <TabPassword />}
			{activeTab === "security" && <TabSecurity />}
			{activeTab === "team" && <TabTeam />}
		</BasePage>
	);
};

export default Account;
