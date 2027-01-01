import { useEffect, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { useTheme } from "@mui/material";
import QRCode from "qrcode";
import { useTranslation } from "react-i18next";
import { useDispatch, useSelector } from "react-redux";
import { ConfigBox, CopyRow, NoticeBanner } from "@/Components/design-elements";
import { Button, Dialog, TextField } from "@/Components/inputs";
import { usePost } from "@/Hooks/UseApi";
import { useToast } from "@/Hooks/UseToast";
import { setUser } from "@/Features/Auth/authSlice";
import type { RootState } from "@/Types/state";
import type { TwoFactorEnableResponse, TwoFactorSetupResponse } from "@/Types/User";
import { LAYOUT } from "@/Utils/Theme/constants";

const TWO_FACTOR_QR_SIZE = 200;

export const TabSecurity = () => {
	const theme = useTheme();
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const { toastError } = useToast();
	const user = useSelector((state: RootState) => state.auth.user);
	const enabled = user?.twoFactorEnabled ?? false;

	const [setup, setSetup] = useState<TwoFactorSetupResponse | null>(null);
	const [qrCode, setQrCode] = useState<string | null>(null);
	const [setupPassword, setSetupPassword] = useState("");
	const [code, setCode] = useState("");
	const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
	const [disableOpen, setDisableOpen] = useState(false);
	const [disablePassword, setDisablePassword] = useState("");
	const [disableCode, setDisableCode] = useState("");

	const { post: startSetup, loading: startingSetup } = usePost<
		{ password: string },
		TwoFactorSetupResponse
	>();
	const { post: enable, loading: enabling } = usePost<
		{ code: string },
		TwoFactorEnableResponse
	>();
	const { post: disable, loading: disabling } = usePost<
		{ password: string; code: string },
		undefined
	>();

	useEffect(() => {
		if (!setup) {
			setQrCode(null);
			return;
		}
		let cancelled = false;
		QRCode.toDataURL(setup.otpauthUri)
			.then((value) => {
				if (!cancelled) setQrCode(value);
			})
			.catch(() => {
				if (!cancelled) toastError(t("pages.account.twoFactor.qrError"));
			});
		return () => {
			cancelled = true;
		};
	}, [setup, t, toastError]);

	const handleStartSetup = async () => {
		const result = await startSetup("/auth/two-factor/setup", {
			password: setupPassword,
		});
		if (result?.success && result.data) {
			setSetup(result.data);
			setCode("");
		}
	};

	const handleEnable = async () => {
		const result = await enable("/auth/two-factor/enable", { code: code.trim() });
		if (result?.success && result.data) {
			setBackupCodes(result.data.backupCodes);
			setSetup(null);
			setQrCode(null);
			setSetupPassword("");
			setCode("");
			if (user) dispatch(setUser({ ...user, twoFactorEnabled: true }));
		}
	};

	const handleDisable = async () => {
		const result = await disable("/auth/two-factor/disable", {
			password: disablePassword,
			code: disableCode.trim(),
		});
		if (result?.success) {
			setDisableOpen(false);
			setDisablePassword("");
			setDisableCode("");
			if (user) dispatch(setUser({ ...user, twoFactorEnabled: false }));
		}
	};

	const closeDisable = () => {
		setDisableOpen(false);
		setDisablePassword("");
		setDisableCode("");
	};

	return (
		<Stack gap={theme.spacing(LAYOUT.LG)}>
			<ConfigBox
				title={t("pages.account.twoFactor.title")}
				subtitle={t(
					enabled
						? "pages.account.twoFactor.enabledDescription"
						: "pages.account.twoFactor.disabledDescription"
				)}
				rightContent={
					enabled ? (
						<Button
							variant="contained"
							color="error"
							onClick={() => setDisableOpen(true)}
							sx={{ alignSelf: "flex-start" }}
						>
							{t("pages.account.twoFactor.disable")}
						</Button>
					) : setup ? (
						<Stack gap={theme.spacing(LAYOUT.MD)}>
							<Typography color={theme.palette.text.secondary}>
								{t("pages.account.twoFactor.scan")}
							</Typography>
							{qrCode && (
								<Box
									component="img"
									src={qrCode}
									alt={t("pages.account.twoFactor.qrAlt")}
									width={TWO_FACTOR_QR_SIZE}
									height={TWO_FACTOR_QR_SIZE}
									alignSelf="center"
								/>
							)}
							<CopyRow
								label={t("pages.account.twoFactor.manualKey")}
								value={setup.secret}
							/>
							<TextField
								type="text"
								autoComplete="one-time-code"
								fieldLabel={t("pages.account.twoFactor.code.label")}
								placeholder={t("pages.account.twoFactor.code.setupPlaceholder")}
								value={code}
								onChange={(event) => setCode(event.target.value)}
							/>
							<Stack
								direction="row"
								gap={theme.spacing(LAYOUT.XS)}
								justifyContent="flex-end"
							>
								<Button
									variant="outlined"
									onClick={() => {
										setSetup(null);
										setQrCode(null);
										setSetupPassword("");
										setCode("");
									}}
								>
									{t("common.buttons.cancel")}
								</Button>
								<Button
									variant="contained"
									loading={enabling}
									disabled={!code.trim()}
									onClick={handleEnable}
								>
									{t("pages.account.twoFactor.verify")}
								</Button>
							</Stack>
						</Stack>
					) : (
						<Stack gap={theme.spacing(LAYOUT.MD)}>
							<TextField
								type="password"
								autoComplete="current-password"
								fieldLabel={t("pages.account.twoFactor.password.label")}
								placeholder={t("pages.account.twoFactor.password.placeholder")}
								value={setupPassword}
								onChange={(event) => setSetupPassword(event.target.value)}
							/>
							<Button
								variant="contained"
								loading={startingSetup}
								disabled={!setupPassword}
								onClick={handleStartSetup}
								sx={{ alignSelf: "flex-end" }}
							>
								{t("pages.account.twoFactor.start")}
							</Button>
						</Stack>
					)
				}
			/>
			{backupCodes && (
				<ConfigBox
					title={t("pages.account.twoFactor.backupCodes.title")}
					subtitle={t("pages.account.twoFactor.backupCodes.description")}
					rightContent={
						<Stack gap={theme.spacing(LAYOUT.MD)}>
							<NoticeBanner severity="warning">
								{t("pages.account.twoFactor.backupCodes.notice")}
							</NoticeBanner>
							<CopyRow
								label={t("pages.account.twoFactor.backupCodes.label")}
								value={backupCodes.join("\n")}
							/>
							<Button
								variant="contained"
								onClick={() => setBackupCodes(null)}
								sx={{ alignSelf: "flex-end" }}
							>
								{t("common.buttons.close")}
							</Button>
						</Stack>
					}
				/>
			)}
			<Dialog
				open={disableOpen}
				title={t("pages.account.twoFactor.disableDialog.title")}
				content={t("pages.account.twoFactor.disableDialog.description")}
				onCancel={closeDisable}
				onConfirm={handleDisable}
				confirmColor="error"
				confirmText={t("pages.account.twoFactor.disable")}
				loading={disabling}
				maxWidth="sm"
				fullWidth
			>
				<Stack gap={theme.spacing(LAYOUT.MD)}>
					<TextField
						type="password"
						autoComplete="current-password"
						fieldLabel={t("pages.account.twoFactor.password.label")}
						placeholder={t("pages.account.twoFactor.password.placeholder")}
						value={disablePassword}
						onChange={(event) => setDisablePassword(event.target.value)}
					/>
					<TextField
						type="text"
						autoComplete="one-time-code"
						fieldLabel={t("pages.account.twoFactor.code.label")}
						placeholder={t("pages.account.twoFactor.code.placeholder")}
						value={disableCode}
						onChange={(event) => setDisableCode(event.target.value)}
					/>
				</Stack>
			</Dialog>
		</Stack>
	);
};
