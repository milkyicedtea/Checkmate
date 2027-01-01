# Two-factor authentication

Checkmate supports optional TOTP two-factor authentication for user accounts, using an authenticator app and single-use backup codes.

## Setup requirements

Set `ENCRYPTION_KEY` on the server and every worker (see [Configuration](../README.md#configuration)). TOTP secrets are encrypted with this key at rest, just like Docker TLS keys and the Checkmate Connect credential. Without it, starting 2FA setup fails with a `422` error.

## Enabling and disabling

Go to **Account → Security**, enter your current password, scan the QR code (or enter the setup key manually), and verify a 6-digit code. When 2FA is enabled, Checkmate shows ten backup codes once; store them somewhere safe.

Disabling requires your current password and a valid authenticator or backup code. Resetting your password does not disable 2FA.

## Signing in

With 2FA enabled, a correct email and password returns a short-lived `challengeToken` instead of a session token. The client then calls `POST /api/v1/auth/login/2fa` with the challenge token and a 6-digit TOTP code or a backup code. Challenge tokens are purpose-scoped and rejected by normal authenticated endpoints.

Each backup code can be used once. If you lose access to your authenticator app, use a backup code to sign in, then disable and re-enable 2FA from **Account → Security**.

## Password recovery

Resetting a password using a recovery link preserves 2FA: the new password still leads to the two-factor challenge before a session token is issued.

## Encrypted data and rotation

- `twoFactorEnabled`, `twoFactorSecret`, and hashed backup codes are stored on the user document.
- TOTP secrets are encrypted with `ENCRYPTION_KEY`; backup codes are stored as SHA-256 hashes and never returned by the API.
- The worker re-encrypts TOTP secrets during `ENCRYPTION_KEY` rotation, alongside Docker TLS keys and Checkmate Connect secrets.
