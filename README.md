# CoordsFinderDesktop

Find where a Minecraft Java Edition screenshot was taken, without knowing the
world seed. Mark a grid over the blocks, identify their texture rotations, then
search for coordinates that match.

This is an unofficial Windows desktop version of
[WebCoordsFinder](https://github.com/ALaggyDev/WebCoordsFinder) by ALaggyDev,
with the native [CoordsFinder](https://github.com/ALaggyDev/CoordsFinder) search
engine built in.

**[Download the latest release](https://github.com/flomish11/CoordsFinderDesktop/releases)**

## What's new: Combined analysis

**Auto analyze** now uses a new **Combined** mode by default. It labels more
faces on blurry, noisy or slightly misaligned screenshots, with no extra steps.
Version 1.0 does not include it, so build from source to try it.

- **Neighbouring faces align each other.** Clear faces on a wall or floor show
  how far the grid is off, and that correction is applied to the blurry ones.
  Each block's rotation is still read separately.
- **Two matchers cross-check every face.** If both are clear but disagree, the
  face is left for you to review.
- **Nearby faces help automatically.** This works even if you select one face.
  Faces you did not select keep their labels.
- **Fast, Accurate and Deep** are still available under **Advanced**.

Correct suggestions out of 163 labelled faces in the four example projects:

| Screenshot | Fast | Accurate | Deep | Combined |
| --- | ---: | ---: | ---: | ---: |
| Original | 154 | 151 | 151 | **156** |
| Grid 3 px off | 60 | 145 | 149 | **153** |
| Heavy blur, grid 2 px off | 26 | 126 | 125 | **133** |
| Heavy noise, grid 3 px off | 2 | 109 | 121 | **140** |
| 70% of each face covered | **81** | 68 | 77 | 73 |

Combined made no wrong suggestions in these tests. It was tuned on the same
examples, so results on other screenshots may differ. Review suggestions before
confirming them.

## Development

Requires [Node.js](https://nodejs.org/).

```sh
npm ci
npm run dev
```

Native CPU/GPU search only works in the desktop app. The browser version uses
the slower web search.

Before committing:

```sh
npm test
npm run lint
npm run build
```

If PowerShell blocks `npm`, use `npm.cmd` instead.

### Build the Windows app

Requires [Go](https://go.dev/) 1.24.3 or later.

1. Download `coordsfinder-windows-x86_64.exe` v1.3.0 from the
   [CoordsFinder releases](https://github.com/ALaggyDev/CoordsFinder/releases)
   and save it as `desktop/coordsfinder.exe`. Its SHA-256 should be
   `f7514bdfd44336a256d69dfcf655f3d854453af4800d71350ef881385de77b6a`.
2. Build the web files, then the app:

   ```sh
   npm run build:desktop
   cd desktop
   go build -trimpath -ldflags="-s -w -H=windowsgui" -o WebCoordsFinder.exe .
   ```

## Project layout

| Path | Contents |
| --- | --- |
| `src/` | Editor, analysis and web search (React and TypeScript) |
| `src/domain/combinedMatch.ts` | Combined analysis |
| `public/` | Example projects and Minecraft textures |
| `desktop/` | Windows app and native search launcher (Go) |
| `scripts/` | Asset generation and benchmark tools |
| `docs/` | Original WebCoordsFinder readme |
| `licenses/` | Third-party licences |

## Credits

WebCoordsFinder and CoordsFinder are by ALaggyDev and released under the
[MIT License](LICENSE). Texture direction matching was contributed by
PedroJuan_1610. Minecraft textures belong to Mojang and Microsoft. This project
is not affiliated with any of them.
