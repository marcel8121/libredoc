# Sign-in

Everything is under **Settings → Security & SSO**.

## LDAP / Active Directory
**Add LDAP** opens an assistant. Have these ready:
- the full name of the directory server (not the IP address)
- a read-only service account, for Active Directory as `name@domain`
- the CA certificate (Base-64) if the server uses an internal certificate

LDAPS (port 636, recommended) and StartTLS (port 389) are supported. Unencrypted connections are not possible.

**Groups:** create groups with a common prefix in the directory, e.g. `LibreDoc-Legal`. Turn on “Create missing groups in LibreDoc” with the prefix `LibreDoc-` and give the group its spaces.
**Limit access:** “Only members of this directory group may sign in”.

| Message | Cause |
|---|---|
| The server closed the encrypted connection | The domain controller has no certificate for LDAPS |
| Unknown certificate authority | Add the CA certificate in the “Connection” step |
| Certificate for a different name | Use the server name from the certificate |

## OpenID Connect (Authelia, Authentik, Keycloak, Zitadel)
1. **Add provider:** enter issuer URL, client ID and client secret, then save.
2. Enter the redirect URL shown at the provider (confidential client, authorisation code).
3. Test with your own account.

| Option | Meaning |
|---|---|
| Allow sign-up | New people get an account. Only recommended with a required group. |
| Additional scopes, Group claim | Usually `groups`, for Zitadel `urn:zitadel:iam:org:project:roles` |
| Enforce SSO | Turns off password sign-in for everyone, including you. Test first. |

## Two-factor authentication
- Everyone sets it up in their own profile. **Enforce two-factor authentication** applies from the next sign-in.
- Lost phone: reset it under **Members**.

## Account lock and sessions
- 10 wrong passwords lock an account for 15 minutes. Unlock it under **Sign-in protection**.
- Sign-out after 8 hours without use, after 14 days at the latest.
- Lost device: **Members → End all sessions**. Someone has left: deactivate the account.
