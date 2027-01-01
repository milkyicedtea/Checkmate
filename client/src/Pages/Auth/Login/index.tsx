import { TextLink } from "@/Components/design-elements";
import { BaseAuthPage } from "@/Pages/Auth/components/BaseAuthPage";
import { TwoFactorChallenge } from "@/Pages/Auth/components/TwoFactorChallenge";
import { Button } from "@/Components/inputs";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod/dist/zod.js";
import { useLoginForm } from "@/Hooks/useLoginForm";
import type { LoginFormData } from "@/Validation/login";
import { useDispatch, useSelector } from "react-redux";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { setAuthState } from "@/Features/Auth/authSlice";
import { usePost } from "@/Hooks/UseApi";
import { useSetupState } from "@/Hooks/useSetupState";
import { getSafeRedirect } from "@/Utils/safeRedirect";
import { clearSwrCache } from "@/Utils/swrCache";
import type { RootState } from "@/Types/state";
import type { LoginResponse } from "@/Types/User";

const LoginPage = () => {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const { post, loading } = usePost<LoginFormData, LoginResponse>();
	const safeRedirect = getSafeRedirect(searchParams.get("redirect"));
	const [challengeToken, setChallengeToken] = useState<string | null>(null);

	const { setupState } = useSetupState();
	const authToken = useSelector((state: RootState) => state.auth.authToken);
	const { schema, defaults } = useLoginForm();

	const form = useForm<LoginFormData>({
		resolver: zodResolver(schema),
		defaultValues: defaults,
	});

	const { handleSubmit } = form;
	if (authToken) {
		return (
			<Navigate
				to={safeRedirect}
				replace
			/>
		);
	}

	if (setupState?.superAdminExists === false) {
		return (
			<Navigate
				to="/register"
				replace
			/>
		);
	}

	if (challengeToken) {
		return (
			<TwoFactorChallenge
				challengeToken={challengeToken}
				redirectTo={safeRedirect}
			/>
		);
	}

	const onSubmit = async (data: LoginFormData) => {
		if (loading) return;

		const result = await post("/auth/login", data);

		if (result?.success && result.data) {
			if ("requiresTwoFactor" in result.data) {
				setChallengeToken(result.data.challengeToken);
				return;
			}
			clearSwrCache();
			dispatch(setAuthState({ ...result, data: result.data }));
			navigate(safeRedirect, { replace: true });
		}
	};

	return (
		<FormProvider {...form}>
			<BaseAuthPage
				component="form"
				onSubmit={handleSubmit(onSubmit)}
				title={t("pages.auth.login.title")}
				subtitle={t("pages.auth.login.subtitle")}
			>
				<FormTextField
					name="email"
					fieldLabel={t("pages.auth.common.form.option.email.label")}
					placeholder={t("pages.auth.common.form.option.email.placeholder")}
				/>
				<FormTextField
					name="password"
					type="password"
					fieldLabel={t("pages.auth.common.form.option.password.label")}
					placeholder={t("pages.auth.common.form.option.password.placeholder")}
				/>
				<Button
					variant="contained"
					type="submit"
					loading={loading}
				>
					{t("pages.auth.login.submit")}
				</Button>
				<TextLink
					alignSelf={"center"}
					text={t("pages.auth.login.links.forgotPassword.text")}
					linkText={t("pages.auth.login.links.forgotPassword.linkText")}
					href="/forgot-password"
				/>
			</BaseAuthPage>
		</FormProvider>
	);
};

export default LoginPage;
