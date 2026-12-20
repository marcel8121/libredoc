<div align="center">
    <img src="docs/images/logo.png" alt="LibreDoc logo" width="96" height="96" />
    <h1><b>LibreDoc</b></h1>
    <p>
        A privacy-first fork of <a href="https://github.com/docmost/docmost">Docmost</a>: collaborative wiki and documentation software.
    </p>
</div>
<br />

LibreDoc is a fork of Docmost that implements additional features without paywall and enhanced default security. It is a hobby project and currently under development. It aims to comply with standards like the GDPR, best practice recommendations of the BSI (German Federal Office for Information Security) and also tries to implement Requirements of the ISO 27001.

## Getting started

Every setting and function explained: [`docs/`](docs/)

Quickly try it yourself:
```bash
cp .env.example .env     # set APP_URL, APP_SECRET and DB_PASSWORD (everything else is optional)
docker compose up -d
```

## Versions and images

Images are built by the project pipeline and published to the registry of the repository:

| Tag | Meaning |
|---|---|
| `1.0.0` | an exact release |
| `1.0`, `1` | newest release of that line |
| `latest` | newest release |
| `edge` | current state of the development branch, may contain unfinished work |

LibreDoc keeps its own version number. The Docmost version it is based on is shown under Settings > About LibreDoc.

## AI Usage Disclosure

This hobby project was developed with AI assistance. (Claude Sonnet, Haiku and Opus (5.5))

| Area | AI usage |
|---|---|
| Planning & approach | Substantially AI-assisted |
| Research | Substantially AI-assisted |
| Code | big chunks are AI-generated and partly rough, they are being manually reworked step by step but they are functional |
| Tests & workflows (CI) | Created by AI, refined manually |
| Templates & repetitive tasks | Created by AI, very few manual changes |
| Code reviews | AI-assisted, manually revalued |

**Status:** Not all parts have been manually reviewed or cleaned up yet. This is ongoing. If you spot bugs or rough edges, issues and pull requests are welcome.

## License

LibreDoc is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0), like the Docmost core it is based on.
If you run a modified version and let others use it over a network, you must offer them the source code of your version (AGPL-3.0, section 13).
Docmost also ships directories under its proprietary Enterprise license (`apps/server/src/ee`, `apps/client/src/ee`, `packages/ee`, `packages/base-formula`).
They are not part of LibreDoc: they are removed from this repository (the list is `dev/upstream-ignore.txt`), never built and never shipped.

## Credits

LibreDoc is based on [Docmost](https://github.com/docmost/docmost) by Docmost, Inc. and its contributors.
Some features and ideas are inspired from [LT4-Docs](https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork).
