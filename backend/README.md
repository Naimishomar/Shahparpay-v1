# Backend configuration

## WhatsApp OTP with OpenWA-OTP

Run OpenWA-OTP as a private service reachable by this backend. Set these values
in the backend's deployment `.env` file (do not add the API key to the frontend):

```dotenv
OPENWA_BASE_URL=http://openwa-otp:3000
OPENWA_APP_SLUG=shahparpay
OPENWA_API_KEY=wa_live_replace_with_the_key_created_in_openwa
```

`OPENWA_BASE_URL` is the address the backend container can reach. If OpenWA-OTP
is outside Docker, use its private server URL instead. Create the `shahparpay`
app in the OpenWA dashboard and use its API key. Link a dedicated WhatsApp
sender number in OpenWA before sending live codes.

Public self-signup verifies the entered Indian mobile number through WhatsApp.
At login, password sign-in works directly; OTP sign-in sends codes to WhatsApp
for a mobile number and to email for an email address. Email OTP for password
reset and existing admin/distributor email verification continue to use the
configured email sender.

The Baileys provider is unofficial and can get its sender number blocked by
WhatsApp. Use a dedicated number; for production reliability, configure the
official Meta Cloud API provider in OpenWA-OTP.
