<div align="center">
    <img src="docs/images/logo.png" alt="LibreDoc logo" width="96" height="96" />
    <h1><b>LibreDoc</b></h1>
    <p>
        <b>A self-hosted wiki that keeps your data on your own server.</b><br />
        Privacy-first fork of <a href="https://github.com/docmost/docmost">Docmost</a>. No paywall, no telemetry.
    </p>

[Getting started](#getting-started) · [Guide](docs/en/README.md) ([Deutsch](docs/de/README.md)) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)

[![Security check](https://github.com/marcel8121/libredoc/actions/workflows/security-check.yml/badge.svg)](https://github.com/marcel8121/libredoc/actions/workflows/security-check.yml)

</div>
<br />

<img src="docs/images/editor.png" alt="Page in the LibreDoc editor with toggle headings, a checklist and a flow chart, half in light and half in dark mode" />

LibreDoc is a collaborative wiki and documentation software for teams that need control over their data, such as public authorities, schools and small organisations. It adds features to Docmost without a paywall and ships with stricter security defaults.

> **Status:** private hobby project under active development, built with the help of AI. No warranty, use at your own risk. Please test it thoroughly before relying on it. See the [disclaimer](docs/en/README.md#disclaimer).

## What LibreDoc adds

| Area | Features |
|---|---|
| **Sign-in** | LDAP / Active Directory with a setup assistant, OpenID Connect, two-factor authentication, account lock |
| **Permissions** | Custom roles, access per page, group sync from the directory |
| **Sharing** | Public links with password and expiry date, or switched off completely |
| **Accountability** | Audit log with adjustable retention, data access report per person |
| **Working** | Databases with table, Kanban and calendar views, toggle headings, personal space, Word export |
| **AI (optional)** | Writing assistant and wiki chat with your own Ollama or OpenAI-compatible server, off by default |

Everything Docmost's open-source edition offers is included, for example real-time editing, spaces, comments and page history.

### Kanban boards

<img src="docs/images/kanban.png" alt="Kanban board with labels, checklists, assignees and due dates, half in light and half in dark mode" />

### Guided directory setup

<img src="docs/images/ldap-assistant.png" alt="LDAP assistant, step 2: encrypted connection to the directory server, half in light and half in dark mode" />

## Security and privacy

- **No telemetry.** The server contacts only services an administrator has set up. The update check runs only when someone clicks it.
- **Encrypted connections.** LDAP and mail servers set up in the browser are never used without encryption.
- **Protected secrets.** Passwords are stored as hashes, credentials for connected services are encrypted.
- **Personal data.** Accounts can be deleted or exported as a report, and the guide lists what is stored and for how long.
- **Hardened setup.** The example Compose file keeps database and Redis in an internal network and drops extra container privileges.

### GDPR, BSI and ISO 27001

Software alone cannot be "ISO 27001 compliant": the standard certifies how an organisation manages information security. The GDPR and BSI IT-Grundschutz also depend on how a system is operated. LibreDoc provides technical building blocks for this:

| Topic | What LibreDoc provides | What remains with you |
|---|---|---|
| Access control | Roles, page permissions, directory groups | Deciding who may see what, regular reviews |
| Authentication | Two-factor authentication, password rules, account lock | Enforcing them, removing leavers |
| Logging | Audit log with retention period | Reviewing it, defining the retention period |
| Data protection | Deletion, access report, no telemetry | Legal basis, records of processing, contracts |
| Availability | Backup and restore scripts, optional encryption | Running, storing and testing backups |
| Updates | Versioned releases, changelog, update check | Installing them in time |

LibreDoc is not certified and has not been audited independently. The guide contains a [checklist for operation](docs/en/privacy.md) and a [mapping to ISO 27001, BSI and GDPR](docs/en/standards.md), both non-binding.

Dependencies and the published image are checked for known vulnerabilities every day. You can see the results [here](https://github.com/marcel8121/libredoc/actions/workflows/security-check.yml).
Every release includes a software bill of materials (SBOM). Please report vulnerabilities as described in the [security policy](SECURITY.md).

## Getting started

You need Docker with Compose and, for real use, a reverse proxy with HTTPS.

```bash
cp docker-compose.example.yml docker-compose.yml
cp .env.example .env                 # fill in the four values
mkdir -p data/storage && sudo chown 1000:1000 data/storage
docker compose up -d
```

Then open the address from `APP_URL` and create the first account. Everything else is set up in the browser.

More in the [installation guide](docs/en/installation.md): options, updates, backup and restore.

## Versions and images

Images are published at `ghcr.io/marcel8121/libredoc` ([all available versions](https://github.com/marcel8121/libredoc/pkgs/container/libredoc)):

| Tag | Meaning |
|---|---|
| `1.1.80` | an exact release, recommended for real use |
| `1.1`, `1` | newest release of that line |
| `latest` | newest release |
| `edge` | current state of development, may contain unfinished work |

Changes are listed in the [changelog](CHANGELOG.md). LibreDoc keeps its own version number. The Docmost version it is based on is shown under Settings > About LibreDoc.

## AI usage

LibreDoc is built in my spare time, with a lot of help from AI (Claude). Automation, scripts, tests and documentation are written by AI and then edited by hand. Much of the code I added to Docmost started out that way too.

I decide what gets released. I review large parts of the code myself, mainly the backend and everything that affects how LibreDoc works. I don't go through the UI code line by line, I fix what I notice while using it. An LLM also helps me with reviews: it highlights code in the editor and makes suggestions, so I can spend my time on the parts that matter. None of this replaces an independent audit.

**Your data stays with you.** I use AI on my own computer to write the code. It has no connection to your LibreDoc server. I can't see your pages, files or user accounts, and your server doesn't send them to me or to the AI I work with. LibreDoc also has AI features of its own. They are off until your administrator turns them on and chooses which AI service to use.

## License

LibreDoc is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0), like the Docmost core it is based on.
If you run a modified version and let others use it over a network, you must offer them the source code of your version (AGPL-3.0, section 13).
Docmost also ships directories under its proprietary Enterprise license (`apps/server/src/ee`, `apps/client/src/ee`, `packages/ee`, `packages/base-formula`).
They are not part of LibreDoc: they are removed from this repository (the list is `dev/upstream-ignore.txt`), never built and never shipped.

## Credits

LibreDoc is based on [Docmost](https://github.com/docmost/docmost) by Docmost, Inc. and its contributors.
Some features and ideas are inspired by [LT4-Docs](https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork).
