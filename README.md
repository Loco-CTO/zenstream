<div align="center">
  <a href="./public/icon.png">
    <img src="./public/icon.png" alt="Logo" width="120" height="120">
  </a>
  <h1 align="center">ZenStream Web</h1>
  <p align="center">
    A web client for <a href="https://zenstream.dev/">ZenStream</a>.
    <br />
    <br />
    <a href="https://github.com/Loco-CTO/zenstream/issues">Submit Issues</a>
    ·
    <a href="https://zenstream.dev/download/web/">Releases</a> · <a href="https://zenstream.dev/docs/">Documentation</a>
  </p>
</div>

<div align="center">

[![GitHub Forks](https://img.shields.io/github/forks/Loco-CTO/zenstream.svg?style=for-the-badge)](https://github.com/Loco-CTO/zenstream)
[![GitHub Stars](https://img.shields.io/github/stars/Loco-CTO/zenstream.svg?style=for-the-badge)](https://github.com/Loco-CTO/zenstream)
[![License](https://img.shields.io/github/license/Loco-CTO/zenstream.svg?style=for-the-badge)](https://github.com/Loco-CTO/zenstream/blob/main/LICENSE)
[![Github Watchers](https://img.shields.io/github/watchers/Loco-CTO/zenstream.svg?style=for-the-badge)](https://github.com/Loco-CTO/zenstream)

</div>

## How it fits together

[Orchestrator](https://github.com/Loco-CTO/zenstream-orchestrator) serves the same library to three ZenStream clients.

- [Web](https://github.com/Loco-CTO/zenstream) runs in your browser and provides the interface and player bundled with Desktop.
- [Mobile](https://github.com/Loco-CTO/zenstream-mobile) supports streaming and offline playback on Android.
- [Desktop](https://github.com/Loco-CTO/zenstream-desktop) runs on Windows with offline downloads, native picture-in-picture and media controls.

## Demo screenshots

<details>
<summary><strong>Home</strong></summary>

<p align="center"><a href="./screenshots/home-page.png"><img src="./screenshots/home-page.png" alt="ZenStream Web home page" width="960"></a></p>

</details>

<details>
<summary><strong>Catalog</strong></summary>

<p align="center"><a href="./screenshots/catalog-view.png"><img src="./screenshots/catalog-view.png" alt="ZenStream Web catalog" width="960"></a></p>

</details>

<details>
<summary><strong>Series details</strong></summary>

<p align="center"><a href="./screenshots/series-view.png"><img src="./screenshots/series-view.png" alt="ZenStream Web series details" width="960"></a></p>

</details>

<details>
<summary><strong>Episode details</strong></summary>

<p align="center"><a href="./screenshots/episode-view.png"><img src="./screenshots/episode-view.png" alt="ZenStream Web episode details" width="960"></a></p>

</details>

<details>
<summary><strong>Video player</strong></summary>

<p align="center"><a href="./screenshots/videoplayer.png"><img src="./screenshots/videoplayer.png" alt="ZenStream Web video player" width="960"></a></p>

</details>

<details>
<summary><strong>Album details</strong></summary>

<p align="center"><a href="./screenshots/album-view.png"><img src="./screenshots/album-view.png" alt="ZenStream Web album details" width="960"></a></p>

</details>

## Configuration

For local development, copy `.env.example` to `.env.local` and set `ZENSTREAM_ORCHESTRATOR_URL` to the Orchestrator address reachable from your browser.

- `ZENSTREAM_ORCHESTRATOR_URL`: Runtime URL of the Orchestrator. It may include a path prefix and is read when the web server starts.
- `ZENSTREAM_PORT`: Docker host port. It defaults to `9086`.
- `ZENSTREAM_IMAGE`: Docker image to run. It defaults to `ghcr.io/loco-cto/zenstream:latest`.

The container exposes the runtime Orchestrator URL to the browser before the app initializes and applies a Content Security Policy restricted to that configured origin. Artwork capability URLs remain direct requests to the Orchestrator.

## Quick start

Start the Orchestrator first. Requires Node.js and pnpm.

```sh
pnpm install
pnpm dev
```

## Deployment

For one public origin, use the [Orchestrator unified Compose overlay](https://zenstream.dev/docs/docker/) with a matching Web checkout. It enables `ZENSTREAM_SAME_ORIGIN=1` on the player so the browser uses its own origin for the API. Use this only behind the unified gateway. Standalone containers still require `ZENSTREAM_ORCHESTRATOR_URL`.

For Docker Compose deployment, copy `.env.example` to `.env`, set `ZENSTREAM_ORCHESTRATOR_URL`, and start the published image:

```sh
docker compose pull
docker compose up -d
```

The web client is available at `http://localhost:9086` by default. Stop it with `docker compose down`.

To pin a version, set `ZENSTREAM_IMAGE=ghcr.io/loco-cto/zenstream:vX.Y.Z`. Images are also published by full candidate SHA as `ghcr.io/loco-cto/zenstream:sha-<full-commit-sha>`.

The Compose file keeps its local source build. Run `docker compose up -d --build` to build the checked-out source instead of pulling the configured image. Changing the Orchestrator URL does not require rebuilding.

### Search indexing and referrers

Self-hosted Web responses carry `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet, noimageindex` and `Referrer-Policy: no-referrer` by default. The Web layout also emits the robots and referrer meta tags. Orchestrator sets the same HTTP policy at its own server boundary for the API, dashboard, and media. Android consumes these endpoints and has no embedded production HTTP server.

The app ships without a `robots.txt` crawl block so crawlers can see the response directives. Keep that path crawlable when configuring a proxy. Forward both headers on ZenStream responses, including cached responses. Responses generated before application routing, such as Next.js redirects for repeated path separators, HTTP parser errors, and responses generated by external proxies or upstream media hosts, are outside these application header rules. The policy applies to self-hosted application URLs. Official marketing sites and public product documentation have their own publishing policies.

Compliant search engines may need to recrawl a previously indexed URL before removing it. Crawlers can ignore these directives, and a referrer policy only governs browser-generated `Referer` headers. Use authentication and access controls to protect private content. URLs copied, shared, or recorded in server and intermediary logs can still disclose private information. See [Google's noindex guidance](https://developers.google.com/search/docs/crawling-indexing/block-indexing).

## Development checks

```sh
pnpm format:check
pnpm lint
pnpm test
pnpm build
```

## Developer documentation

- [Contributing](CONTRIBUTING.md)
- [Issue and pull request triage](docs/triage.md)

- [Documentation index](docs/README.md)
- [Architecture and ownership](docs/architecture.md)
- [Web interface design](docs/ui-design.md)
- [Video and audio playback](docs/playback.md)

## Troubleshooting

- If the web client cannot reach the Orchestrator, check that `ZENSTREAM_ORCHESTRATOR_URL` is reachable from the browser and allowed by the Orchestrator's CORS configuration. Restart the container after changing the URL; no image rebuild is needed.
- For browser or CORS errors, configure the Orchestrator's `ZENSTREAM_PUBLIC_WEB_URL` or `CORS_ORIGINS` for the web origin.

## Releases

Published Web releases supply the renderer for [ZenStream Desktop](https://github.com/Loco-CTO/zenstream-desktop). Configure the optional `DESKTOP_DISPATCH_TOKEN` with permission to dispatch to that repository for immediate builds. Desktop also checks for published releases on a schedule. Desktop drafts require separate publication.

Tagged web releases are available on [ZenStream downloads](https://zenstream.dev/download/web/).

Run **Version and Release** with **prepare-stable** or **prepare-rc**. Choose the version bump and, for a new RC, its sequence number. The Actions summary links to the draft after the artifacts pass verification.

Edit and save the draft's highlights, upgrade notes, features, fixes, and known issues in GitHub. The generated PR history starts at the previous stable release and appears at the bottom. To publish the reviewed notes and verified artifacts, run **publish-draft** with the draft's tag in `retry_version`. To retry preparation while keeping edits, use the matching prepare action with the same tag.

RC releases have their own image tag, such as `v1.12.0-rc.1`. To test a published RC, use its versioned image tag. Stable publication advances `main`, `stable`, and the `latest` and `stable` images after checking the recorded branch bases.

After publication, the workflow updates the `preview` branch to the highest published RC that includes the current `stable` commit and has a higher version. When no RC qualifies, `preview` points to `stable`. Use this workflow-managed branch for source deployments and keep independent changes on a separate branch.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE).
