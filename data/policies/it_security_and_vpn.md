# IT Security, Passwords, and VPN Policy

## Multi-Factor Authentication (MFA) and SSO
All corporate applications (Google Workspace, Slack, GitHub, Workday, and AWS) require **SSO + hardware or app-based MFA**. SMS-only MFA is deprecated. Employees may request a **YubiKey 5C NFC** security key through the IT Helpdesk.

## Password Requirements
Local and break-glass passwords must be at least **16 characters long** and stored exclusively in the corporate **1Password** vault. Sharing passwords over Slack, email, or tickets is strictly prohibited. Credentials suspected of compromise must be rotated immediately and reported to Security (`security@acme-demo.example`).

## Corporate VPN (WireGuard)
Use of the **Acme WireGuard VPN** is mandatory whenever connecting to internal staging/production databases, admin dashboards, or working on public Wi-Fi (airports, hotels, cafes).
- **Troubleshooting drops:** Update the WireGuard client to the latest version, disable competing DNS/proxy extensions, switch to profile `acme-split-udp`, and if disconnects persist, open an **IT Helpdesk ticket** with your OS version and ISP.
- Split-tunneling is enabled for video conferencing only; full-tunnel mode (`acme-full`) is required for production database access.

## Lost or Stolen Devices
Employees must report a lost, stolen, or compromised corporate device to IT Security **within 1 hour of discovery** by opening an **urgent Security ticket** or calling the 24/7 IT hotline. IT will immediately trigger remote lock/wipe via MDM and issue a loaner device within 1 business day.

## Phishing and Suspicious Messages
Never click unexpected links or approve unsolicited MFA push notifications ("MFA fatigue" attacks). Forward suspicious emails to the IT phishing queue and immediately change your SSO password if you accidentally entered credentials.
