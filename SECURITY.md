# Security policy

## Reporting a vulnerability

Please do not describe vulnerabilities in public issues.

1. Open the [Security tab](https://github.com/marcel8121/libredoc/security) and choose **Report a vulnerability**. Only the maintainer can see the report.
2. If the button is missing, open an issue that only asks for a private contact, without any details.

Helpful details: affected version (Settings > About LibreDoc), steps to reproduce, possible impact.
Please test only on your own installation and never with other people's data.

LibreDoc is a hobby project. Reports are handled as quickly as possible, but there is no guaranteed response time and no bug bounty.

If the problem also exists in Docmost itself, please report it [there](https://github.com/docmost/docmost/security) as well.

## Supported versions

| Version | Security fixes |
|---|---|
| Newest release | yes |
| Older releases | no, please update |
| `edge` | for testing only |

## What is checked automatically

- Every image is scanned for known vulnerabilities before it is published. Critical ones with an available fix stop the release.
- Dependencies and the published image are checked again every day.
- Every release contains a software bill of materials (SBOM, CycloneDX) as `libredoc-<version>-sbom.cdx.json`.

LibreDoc has not been audited independently.

## Known open findings

| Package | Impact | Why it is still open |
|---|---|---|
| domutils 3 (used by cheerio) | A crafted page or import file can block the server for a while. Only signed-in users can trigger this, no data is exposed. | The fixed version does not work with cheerio yet. |

If people you do not trust can sign in to your instance, take this into account.
