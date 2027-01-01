import { BulletPointCheck, TextLink } from "@/Components/design-elements";
import { BaseAuthPage } from "@/Pages/Auth/components/BaseAuthPage";
import { TwoFactorChallenge } from "@/Pages/Auth/components/TwoFactorChallenge";
import { Button } from "@/Components/inputs";
import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod/dist/zod.js";
import { useSetNewPasswordForm } from "@/Hooks/useSetNewPasswordForm";
import type { SetNewPasswordFormData } from "@/Validation/setNewPassword";
import { specialCharPattern } from "@/Validation/patterns";
import { useParams, useNavigate } from "react-router-dom";
import { usePost } from "@/Hooks/UseApi";
import { useDispatch } from "react-redux";
import { setAuthState } from "@/Features/Auth/authSlice";
import { clearSwrCache } from "@/Utils/swrCache";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { LAYOUT } from "@/Utils/Theme/constants";
import type { LoginResponse } from "@/Types/User";

const SetNewPasswordPage = () => {
	const theme = useTheme();
	const { t } = useTranslation();
	const { token } = useParams<{ token: string }>();
	const navigate = useNavigate();
	const dispatch = useDispatch();
	const { post, loading } = usePost<
		{ password: string; recoveryToken?: string },
		LoginResponse
	>();
	const [challengeToken, setChallengeToken] = useState<string | null>(null);

	const { schema, defaults } = useSetNewPasswordForm();

	const form = useForm<SetNewPasswordFormData>({
		resolver: zodResolver(schema),
		defaultValues: defaults,
	});
	const { handleSubmit, watch } = form;
	const password = watch("password");
	const confirm = watch("confirm");

	const getVariant = (condition: boolean): "success" | "info" => {
		return condition ? "success" : "info";
	};

	const hasLength = password.length >= 8;
	const hasSpecial = specialCharPattern.test(password);
	const hasNumber = /\d/.test(password);
	const hasUppercase = /[A-Z]/.test(password);
	const hasLowercase = /[a-z]/.test(password);
	const passwordsMatch = password.length > 0 && password === confirm;

	const onSubmit = async (data: SetNewPasswordFormData) => {
		if (loading) return;

		const result = await post("/auth/recovery/reset", {
			password: data.password,
			recoveryToken: token,
		});

		if (result?.success && result.data) {
			if ("requiresTwoFactor" in result.data) {
				setChallengeToken(result.data.challengeToken);
				return;
			}
			clearSwrCache();
			dispatch(setAuthState({ ...result, data: result.data }));
			navigate("/dashboard");
		}
	};

	if (challengeToken) {
		return (
			<TwoFactorChallenge
				challengeToken={challengeToken}
				redirectTo="/dashboard"
			/>
		);
	}

	return (
		<FormProvider {...form}>
			<BaseAuthPage
				component="form"
				onSubmit={handleSubmit(onSubmit)}
				title={t("pages.auth.setNewPassword.title")}
				subtitle={t("pages.auth.setNewPassword.subtitle")}
			>
				<FormTextField
					name="password"
					type="password"
					fieldLabel={t("pages.auth.common.form.option.password.label")}
					placeholder={t("pages.auth.common.form.option.password.placeholder")}
				/>
				<FormTextField
					name="confirm"
					type="password"
					fieldLabel={t("pages.auth.common.form.option.confirmPassword.label")}
					placeholder={t("pages.auth.common.form.option.password.placeholder")}
				/>

				<Stack gap={theme.spacing(LAYOUT.XS)}>
					<BulletPointCheck
						noHighlightText={t("pages.auth.common.passwordRules.length.beginning")}
						text={t("pages.auth.common.passwordRules.length.highlighted")}
						variant={getVariant(hasLength)}
					/>
					<BulletPointCheck
						noHighlightText={t("pages.auth.common.passwordRules.special.beginning")}
						text={t("pages.auth.common.passwordRules.special.highlighted")}
						variant={getVariant(hasSpecial)}
					/>
					<BulletPointCheck
						noHighlightText={t("pages.auth.common.passwordRules.number.beginning")}
						text={t("pages.auth.common.passwordRules.number.highlighted")}
						variant={getVariant(hasNumber)}
					/>
					<BulletPointCheck
						noHighlightText={t("pages.auth.common.passwordRules.uppercase.beginning")}
						text={t("pages.auth.common.passwordRules.uppercase.highlighted")}
						variant={getVariant(hasUppercase)}
					/>
					<BulletPointCheck
						noHighlightText={t("pages.auth.common.passwordRules.lowercase.beginning")}
						text={t("pages.auth.common.passwordRules.lowercase.highlighted")}
						variant={getVariant(hasLowercase)}
					/>
					<BulletPointCheck
						noHighlightText={t("pages.auth.common.passwordRules.match.beginning")}
						text={t("pages.auth.common.passwordRules.match.highlighted")}
						variant={getVariant(passwordsMatch)}
					/>
				</Stack>
				<Button
					variant="contained"
					type="submit"
					fullWidth
					loading={loading}
				>
					{t("common.buttons.resetPassword")}
				</Button>
				<TextLink
					alignSelf="center"
					text={t("pages.auth.forgotPassword.links.login.text")}
					linkText={t("pages.auth.forgotPassword.links.login.linkText")}
					href="/login"
				/>
			</BaseAuthPage>
		</FormProvider>
	);
};

export default SetNewPasswordPage;
