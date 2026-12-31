import { type IIncidentsRepository } from "@/domain/incidents/incident.repository.interface.js";
import type { Incident, PublicIncident } from "@/domain/incidents/incident.type.js";
import { type IStatusPagesRepository } from "@/domain/status-pages/status-page-repository.interface.js";
import { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import { IChecksRepository } from "@/domain/checks/check.repository.interface.js";
import type { DailyCheckBucket } from "@/domain/checks/check.type.js";
import { IUsersRepository } from "@/domain/users/user.repository.interface.js";
import type { AuthenticatedUser } from "@/domain/users/user.type.js";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";
import {
	DEFAULT_STATUS_PAGE_THEME,
	DEFAULT_STATUS_PAGE_THEME_MODE,
	DEFAULT_STATUS_PAGE_VISIBILITY,
	PublicStatusPagePayload,
	STATUS_PAGE_RANGE_DAYS,
	StatusPage,
	StatusPageRange,
} from "@/domain/status-pages/status-page.type.js";
import { AppError } from "@/utils/AppError.js";
import { normalizeStatusPageDomain } from "@/utils/statusPageDomain.js";
import { Monitor } from "@/domain/monitors/monitor.type.js";
import { monitorErrors } from "@/domain/monitors/monitor.errors.js";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import { statusPageErrors } from "@/domain/status-pages/status-page.errors.js";

dayjs.extend(utc);
dayjs.extend(timezone);

export type StatusPageRequester = Pick<AuthenticatedUser, "id" | "teamId" | "role">;

export interface IStatusPageService {
	createStatusPage(userId: string, teamId: string, image: Express.Multer.File | undefined, data: Partial<StatusPage>): Promise<StatusPage>;
	getStatusPageByUrl(url: string): Promise<StatusPage>;
	getStatusPageByCustomDomain(customDomain: string): Promise<StatusPage>;
	getStatusPagesByTeamId(teamId: string): Promise<StatusPage[]>;
	getPublicStatusPageByUrl(url: string, requester: StatusPageRequester | undefined, range: StatusPageRange): Promise<PublicStatusPagePayload>;
	getPublicStatusPagePayload(statusPage: StatusPage, range: StatusPageRange): Promise<PublicStatusPagePayload>;
	getPublicMonitorIncidents(url: string, monitorId: string, date: string, requester?: StatusPageRequester): Promise<PublicIncident[]>;
	updateStatusPage(id: string, teamId: string, image: Express.Multer.File | undefined, data: Partial<StatusPage>): Promise<StatusPage>;

	deleteStatusPage(statusPageId: string, teamId: string): Promise<StatusPage>;
}
const SERVICE_NAME = "StatusPageService";

const referencedMonitorIds = (page: Partial<StatusPage>): string[] => {
	const ids = [...(page.monitors ?? []), ...(page.subMonitors ?? []), ...(page.originalMonitors ?? [])];
	return [...new Set(ids.map((id) => id.toLowerCase()))];
};

export class StatusPageService implements IStatusPageService {
	static SERVICE_NAME = SERVICE_NAME;

	constructor(
		private statusPagesRepository: IStatusPagesRepository,
		private settingsService: ISettingsService,
		private monitorsRepository: IMonitorsRepository,
		private checksRepository: IChecksRepository,
		private incidentsRepository: IIncidentsRepository,
		private usersRepository: IUsersRepository
	) {}

	private assertCustomDomainAllowed = (customDomain: string | null | undefined) => {
		if (!customDomain) {
			return;
		}

		const clientHost = normalizeStatusPageDomain(this.settingsService.getSettings().clientHost);
		if (clientHost && customDomain === clientHost) {
			throw new AppError(statusPageErrors.customDomainIsHost, { service: SERVICE_NAME });
		}
	};

	private normalizeCustomDomainInput = (data: Partial<StatusPage>): Partial<StatusPage> => {
		if (!("customDomain" in data)) {
			return data;
		}

		const customDomain = normalizeStatusPageDomain(data.customDomain);
		this.assertCustomDomainAllowed(customDomain);
		return { ...data, customDomain };
	};

	private withoutThemeFields = (data: Partial<StatusPage>): Partial<StatusPage> => {
		const { theme: _theme, themeMode: _themeMode, ...rest } = data;
		return rest;
	};

	private applyDefaultTheme = (statusPage: StatusPage): StatusPage => ({
		...statusPage,
		theme: DEFAULT_STATUS_PAGE_THEME,
		themeMode: DEFAULT_STATUS_PAGE_THEME_MODE,
	});

	private normalizeTheme = (statusPage: StatusPage): StatusPage =>
		this.settingsService.areStatusPageThemesEnabled() ? statusPage : this.applyDefaultTheme(statusPage);

	private normalizeInput = (data: Partial<StatusPage>): Partial<StatusPage> =>
		this.settingsService.areStatusPageThemesEnabled() ? data : this.withoutThemeFields(data);

	private assertMonitorsOnTeam = async (page: Partial<StatusPage>, teamId: string) => {
		const ids = referencedMonitorIds(page);
		if (!ids.length) return;
		const onTeam = await this.monitorsRepository.countByIdsAndTeamId(ids, teamId);
		if (onTeam === ids.length) return;
		throw new AppError(monitorErrors.notFound, { service: SERVICE_NAME });
	};

	private normalizeVisibilityFields = async (data: Partial<StatusPage>, teamId: string): Promise<Partial<StatusPage>> => {
		if (data.visibility === undefined) {
			const { visibility: _visibility, allowedUserIds: _allowedUserIds, ...rest } = data;
			return rest;
		}

		if (data.visibility !== "users") {
			return { ...data, allowedUserIds: [] };
		}

		const allowedUserIds = [...new Set(data.allowedUserIds ?? [])];
		if (!allowedUserIds.length) {
			throw new AppError(statusPageErrors.usersRequired, { service: SERVICE_NAME });
		}
		const onTeam = await this.usersRepository.findIdsInTeam(allowedUserIds, teamId);
		if (onTeam.length !== allowedUserIds.length) {
			throw new AppError(statusPageErrors.invalidAllowedUsers, { service: SERVICE_NAME });
		}
		return { ...data, allowedUserIds };
	};

	private assertCanViewStatusPage = (statusPage: StatusPage, requester?: StatusPageRequester): void => {
		if (statusPage.visibility === "public") {
			return;
		}
		if (!requester) {
			throw new AppError(middlewareErrors.unauthenticated, { service: SERVICE_NAME });
		}
		if (statusPage.teamId !== requester.teamId) {
			throw new AppError(statusPageErrors.unpublished, { service: SERVICE_NAME });
		}
		if (statusPage.visibility === "users") {
			const isTeamAdmin = requester.role.some((role) => role === "admin" || role === "superadmin");
			if (!isTeamAdmin && !statusPage.allowedUserIds.includes(requester.id)) {
				throw new AppError(statusPageErrors.unpublished, { service: SERVICE_NAME });
			}
		}
	};

	private toPublicMonitor = (monitor: Monitor, showURL: boolean) => {
		const base = {
			id: monitor.id,
			name: monitor.name,
			type: monitor.type,
			status: monitor.status,
			uptimePercentage: monitor.uptimePercentage,
			recentChecks: monitor.recentChecks,
		};

		if (showURL) {
			return {
				...base,
				url: monitor.url,
				port: monitor.port,
			};
		}
		return base;
	};

	private toPublicIncident = (incident: Incident): PublicIncident => ({
		id: incident.id,
		monitorId: incident.monitorId,
		status: incident.status,
		startTime: incident.startTime,
		endTime: incident.endTime,
		resolutionType: incident.resolutionType,
		message: incident.message ?? null,
		statusCode: incident.statusCode ?? null,
		createdAt: incident.createdAt,
	});

	createStatusPage = async (
		userId: string,
		teamId: string,
		image: Express.Multer.File | undefined,
		data: Partial<StatusPage>
	): Promise<StatusPage> => {
		const baseData = this.normalizeCustomDomainInput(this.normalizeInput(data));
		const normalizedData = await this.normalizeVisibilityFields(
			{ ...baseData, visibility: baseData.visibility ?? DEFAULT_STATUS_PAGE_VISIBILITY },
			teamId
		);
		await this.assertMonitorsOnTeam(normalizedData, teamId);
		const created = await this.statusPagesRepository.create(userId, teamId, image, normalizedData);
		return this.normalizeTheme(created);
	};

	getStatusPageByUrl = async (url: string): Promise<StatusPage> => {
		const statusPage = await this.statusPagesRepository.findByUrl(url);
		return this.normalizeTheme(statusPage);
	};

	getStatusPageByCustomDomain = async (customDomain: string): Promise<StatusPage> => {
		const statusPage = await this.statusPagesRepository.findByCustomDomain(customDomain);
		return this.normalizeTheme(statusPage);
	};

	getStatusPagesByTeamId = async (teamId: string): Promise<StatusPage[]> => {
		const statusPages = await this.statusPagesRepository.findByTeamId(teamId);
		return statusPages.map((sp) => this.normalizeTheme(sp));
	};

	getPublicStatusPageByUrl = async (
		url: string,
		requester: StatusPageRequester | undefined,
		range: StatusPageRange = "latest"
	): Promise<PublicStatusPagePayload> => {
		const statusPage = await this.getStatusPageByUrl(url);
		this.assertCanViewStatusPage(statusPage, requester);
		return this.getPublicStatusPagePayload(statusPage, range);
	};

	getPublicStatusPagePayload = async (statusPage: StatusPage, range: StatusPageRange = "latest"): Promise<PublicStatusPagePayload> => {
		const dbSettings = await this.settingsService.getDBSettings();
		const showURL = dbSettings.showURL;
		const monitors = await this.monitorsRepository.findByIds(referencedMonitorIds(statusPage), {
			teamId: statusPage.teamId,
			recentChecks: range === "latest" ? "all" : "latestHardware",
		});
		const ownedIds = new Set(monitors.map((monitor) => monitor.id));
		const { allowedUserIds: _allowedUserIds, ...publicStatusPage } = statusPage;
		const publicPage = {
			...publicStatusPage,
			monitors: statusPage.monitors.filter((id) => ownedIds.has(id)),
			subMonitors: (statusPage.subMonitors ?? []).filter((id) => ownedIds.has(id)),
			originalMonitors: (statusPage.originalMonitors ?? []).filter((id) => ownedIds.has(id)),
		};
		const order = new Map(statusPage.monitors.map((id, i) => [id, i]));
		const sorted = monitors.filter((monitor) => order.has(monitor.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);

		if (range === "latest") {
			return {
				statusPage: publicPage,
				bucketTimezone: statusPage.timezone,
				monitors: sorted.map((monitor) => this.toPublicMonitor(monitor, showURL)),
			};
		}

		const days = STATUS_PAGE_RANGE_DAYS[range];
		const bucketTimezone = statusPage.timezone;
		const buckets = await this.checksRepository.getDailyStatusBuckets(publicPage.monitors, days, bucketTimezone);
		const bucketsByMonitor = buckets.reduce((grouped, bucket) => {
			const monitorBuckets = grouped.get(bucket.monitorId);
			if (monitorBuckets) {
				monitorBuckets.push(bucket);
			} else {
				grouped.set(bucket.monitorId, [bucket]);
			}
			return grouped;
		}, new Map<string, DailyCheckBucket[]>());

		return {
			statusPage: publicPage,
			range,
			bucketTimezone,
			checkTTLDays: dbSettings.checkTTL,
			monitors: sorted.map((monitor) => ({
				...this.toPublicMonitor(monitor, showURL),
				dailyChecks: bucketsByMonitor.get(monitor.id) ?? [],
			})),
		};
	};

	getPublicMonitorIncidents = async (url: string, monitorId: string, date: string, requester?: StatusPageRequester): Promise<PublicIncident[]> => {
		const statusPage = await this.getStatusPageByUrl(url);
		this.assertCanViewStatusPage(statusPage, requester);

		// Ensure the requested monitor actually belongs to this status page
		if (!statusPage.monitors.includes(monitorId)) {
			throw new AppError(statusPageErrors.monitorNotOnPage, { service: SERVICE_NAME });
		}
		const onTeam = await this.monitorsRepository.countByIdsAndTeamId([monitorId], statusPage.teamId);
		if (onTeam !== 1) {
			throw new AppError(statusPageErrors.monitorNotOnPage, { service: SERVICE_NAME });
		}

		const tz = statusPage.timezone;
		const dateStart = dayjs.tz(date, tz).startOf("day").toDate();
		const dateEnd = dayjs.tz(date, tz).endOf("day").toDate();

		const incidents = await this.incidentsRepository.findByMonitorIdAndDate(monitorId, statusPage.teamId, dateStart, dateEnd);
		return incidents.map(this.toPublicIncident);
	};

	updateStatusPage = async (id: string, teamId: string, image: Express.Multer.File | undefined, data: Partial<StatusPage>): Promise<StatusPage> => {
		const baseData = this.normalizeCustomDomainInput(this.normalizeInput(data));
		const normalizedData = await this.normalizeVisibilityFields(baseData, teamId);
		await this.assertMonitorsOnTeam(normalizedData, teamId);
		const updated = await this.statusPagesRepository.updateById(id, teamId, image, normalizedData);
		return this.normalizeTheme(updated);
	};

	deleteStatusPage = async (statusPageId: string, teamId: string): Promise<StatusPage> => {
		return await this.statusPagesRepository.deleteById(statusPageId, teamId);
	};
}
