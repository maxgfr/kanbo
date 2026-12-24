# Changelog

All notable changes to this project are documented here, generated automatically from the [Conventional Commits](https://www.conventionalcommits.org/) by [semantic-release](https://github.com/semantic-release/semantic-release).

## [0.4.14](https://github.com/maxgfr/kanbo/compare/v0.4.13...v0.4.14) (2026-12-24)


### Bug Fixes

* **cli:** exit with 1 when issues or sync did only part of the work ([f87ac6c](https://github.com/maxgfr/kanbo/commit/f87ac6cd29df60f516542bfcaad28d27d761a6d1))
* **issues:** read every issue, not only the first hundred ([68813d7](https://github.com/maxgfr/kanbo/commit/68813d7b3f7fc2b5a684278287ecfb936ce4e88e))
* **issues:** send the text edited on a card to its issue ([555b3af](https://github.com/maxgfr/kanbo/commit/555b3af92bfc27ef0c430d9e9cb7efa344891c98))

## [0.4.13](https://github.com/maxgfr/kanbo/compare/v0.4.12...v0.4.13) (2026-12-24)


### Bug Fixes

* **cli:** write nothing when issues is told --apply=false ([d19cf5e](https://github.com/maxgfr/kanbo/commit/d19cf5e246d8a48da752a2056c45e67996e0dff6))
* **github:** read files above 1 MB instead of taking them for empty ([2e927d0](https://github.com/maxgfr/kanbo/commit/2e927d0a7521d3deeb3bd93bf16049a24fc5c7fb))
* **issues:** do not reopen a closed issue when its link is confirmed ([b048970](https://github.com/maxgfr/kanbo/commit/b048970b2d45051554ece0c3e2e09b5fa22c2362))
* **storage:** replace a value in one step, so nothing reads or keeps half a log ([041b46d](https://github.com/maxgfr/kanbo/commit/041b46d40ef15b3043b2f59c3266df78943cb400))
* **sync:** push a new change even when the file holds another one twice ([fcad8c2](https://github.com/maxgfr/kanbo/commit/fcad8c2b8e9689af14f06d744220093429d8695b))
* **workspace:** keep what another command saved while this one was waiting ([8035c16](https://github.com/maxgfr/kanbo/commit/8035c163e44fd7c11bc5007c162edd431f9eeed4))
* **workspace:** refuse a reference that two cards share ([19597ad](https://github.com/maxgfr/kanbo/commit/19597adb4fb9bc11df48085d824cd08b75b0be9b))

## [0.4.12](https://github.com/maxgfr/kanbo/compare/v0.4.11...v0.4.12) (2026-12-24)


### Bug Fixes

* send the security headers of the container with the pages too ([8a3c6b8](https://github.com/maxgfr/kanbo/commit/8a3c6b8b3f932a83038ea98bb6f2532207d62733))

## [0.4.11](https://github.com/maxgfr/kanbo/compare/v0.4.10...v0.4.11) (2026-12-23)


### Bug Fixes

* drop a frame policy that browsers ignore ([374c478](https://github.com/maxgfr/kanbo/commit/374c478dd9744f321ea6e16774dbca2a3247040f))
* **web:** drop a backlog row between cards of two columns ([1ad37cb](https://github.com/maxgfr/kanbo/commit/1ad37cb80629b699b3015adede17e72cfe8a27ca))
* **web:** keep the sync settings changed in another tab ([3bbc1cb](https://github.com/maxgfr/kanbo/commit/3bbc1cbc3e27b4bbd2e68e61bcbb60547c4ae32f))

## [0.4.10](https://github.com/maxgfr/kanbo/compare/v0.4.9...v0.4.10) (2026-12-23)


### Bug Fixes

* **web:** start on the title of a new item ([1105948](https://github.com/maxgfr/kanbo/commit/11059482ec95fd6e96246576733d7360e8075939))

## [0.4.9](https://github.com/maxgfr/kanbo/compare/v0.4.8...v0.4.9) (2026-12-23)


### Bug Fixes

* ask before deleting, and keep a comment being written ([7809b65](https://github.com/maxgfr/kanbo/commit/7809b656302ccb6f2e317f79260314dadd4430dd))
* check a file before it reaches the board ([5198dff](https://github.com/maxgfr/kanbo/commit/5198dffa7a44c2b71f7f978eb25cbb65ab2d4f46))
* drop a card or a column between two that share a place ([05b5121](https://github.com/maxgfr/kanbo/commit/05b5121ade7af495959899357f2391f1ee6b30c4))
* erase Kanbo's caches by name, not by how a name begins ([6150551](https://github.com/maxgfr/kanbo/commit/6150551328257265fa47a2b606fe7d69e4dc4818))
* fit the board on a phone, and make small text readable ([315a79a](https://github.com/maxgfr/kanbo/commit/315a79ace72f16a3d77ecd8981937da736373cb4))
* keep and report history a repository holds and nobody can read ([656f299](https://github.com/maxgfr/kanbo/commit/656f2990983cb17b79ca2444b424747c51b8a7e6))
* keep comments on archived cards out of a share ([a342c4f](https://github.com/maxgfr/kanbo/commit/a342c4f0ce90df2f24743074ee53c39b5a0ec5ef))
* keep the flow diagram's past when a column is deleted ([41a202a](https://github.com/maxgfr/kanbo/commit/41a202ac33c83ccec3f1fb920a443f8cf89a67fd))
* keep the work of every open tab ([03a7dd7](https://github.com/maxgfr/kanbo/commit/03a7dd772398fd405d0c7d8a4530c72fc340dc4f))
* never close an issue of another repository ([f14f7a2](https://github.com/maxgfr/kanbo/commit/f14f7a21d21e2e2e0a89a4678f21dd32e520e2ba))
* refuse a file whose changes would replace the whole board ([c4e9bad](https://github.com/maxgfr/kanbo/commit/c4e9bad5c78cc60244504bafeeca10963795e6a2))
* say so when the forge refuses to update an issue ([8b1f14c](https://github.com/maxgfr/kanbo/commit/8b1f14cd2bb764d1fba737771328501286dbb1ca))
* send a restored board to the repository ([b896411](https://github.com/maxgfr/kanbo/commit/b8964111108fab47d9c184e6229c3fce4a497ac9))
* start a burndown without a change of scope ([dfc49ed](https://github.com/maxgfr/kanbo/commit/dfc49ed57dbe37339b08fee24d10e1e7dfefc993))
* use the calendar on the wall for what is due ([075d933](https://github.com/maxgfr/kanbo/commit/075d9332f70578df00ae94db9e28b8f15076ddc9))

## [0.4.8](https://github.com/maxgfr/kanbo/compare/v0.4.7...v0.4.8) (2026-12-23)


### Bug Fixes

* **deps:** update hono and semver ([9a628fe](https://github.com/maxgfr/kanbo/commit/9a628fe889d5581d06f7e68c5c3ec7808dfce920))

## [0.4.7](https://github.com/maxgfr/kanbo/compare/v0.4.6...v0.4.7) (2026-12-23)


### Bug Fixes

* **deps:** update pqbox to 1.4.2 ([6c10496](https://github.com/maxgfr/kanbo/commit/6c1049683e7c3e691db1274d4ac4cf28aace22ed))

## [0.4.6](https://github.com/maxgfr/kanbo/compare/v0.4.5...v0.4.6) (2026-12-22)


### Bug Fixes

* bound what a share may unpack to ([4150c2b](https://github.com/maxgfr/kanbo/commit/4150c2b0e51b12029741e60fa913b717be8cb585))

## [0.4.5](https://github.com/maxgfr/kanbo/compare/v0.4.4...v0.4.5) (2026-12-07)


### Bug Fixes

* update shared crypto and LLM dependencies ([a476e08](https://github.com/maxgfr/kanbo/commit/a476e089e9fbcfb30b21662dd8b9e54072acaf89))

## [0.4.4](https://github.com/maxgfr/kanbo/compare/v0.4.3...v0.4.4) (2026-12-06)


### Bug Fixes

* **security:** align application cryptography with PQBox ([#14](https://github.com/maxgfr/kanbo/issues/14)) ([6afb2d2](https://github.com/maxgfr/kanbo/commit/6afb2d2ecae5394232a1ee44cc262702624db857))

## [0.4.3](https://github.com/maxgfr/kanbo/compare/v0.4.2...v0.4.3) (2026-11-02)


### Bug Fixes

* **web:** import the sealed store from llm-connect/sealed-store ([#12](https://github.com/maxgfr/kanbo/issues/12)) ([02cc881](https://github.com/maxgfr/kanbo/commit/02cc8815a48a4919eaff870a8a28c62d0d6a476b))

## [0.4.2](https://github.com/maxgfr/kanbo/compare/v0.4.1...v0.4.2) (2026-11-02)


### Bug Fixes

* **deps:** clear high and critical advisories ([#9](https://github.com/maxgfr/kanbo/issues/9)) ([e81d37e](https://github.com/maxgfr/kanbo/commit/e81d37ee28f22ee867a9f0326411880ebeb6367e))
* **web:** seal the access token with llm-connect's sealedStore ([#11](https://github.com/maxgfr/kanbo/issues/11)) ([b28580b](https://github.com/maxgfr/kanbo/commit/b28580bcbc5c2d93a60ff54eb7b970cf09d40bd8))

## [0.4.1](https://github.com/maxgfr/kanbo/compare/v0.4.0...v0.4.1) (2026-11-02)


### Bug Fixes

* **web:** erase only Kanbo's own data on the shared origin ([#8](https://github.com/maxgfr/kanbo/issues/8)) ([f50180b](https://github.com/maxgfr/kanbo/commit/f50180be3377310dfb7b53f08cd71c04c236eb2f))

# [0.4.0](https://github.com/maxgfr/kanbo/compare/v0.3.2...v0.4.0) (2026-10-08)


### Features

* **skill:** let the agent invoke kanbo on request ([1cf9333](https://github.com/maxgfr/kanbo/commit/1cf93333e9113dc9aa1c0e10f6632f72ffb6b931))

## [0.3.2](https://github.com/maxgfr/kanbo/compare/v0.3.1...v0.3.2) (2026-09-09)


### Bug Fixes

* **skills:** preserve manual invocation across agent hosts ([b3011fa](https://github.com/maxgfr/kanbo/commit/b3011faa45062eab112a030e53e2bba556fe8203))

## [0.3.1](https://github.com/maxgfr/kanbo/compare/v0.3.0...v0.3.1) (2026-08-09)


### Bug Fixes

* give every issue imported in one pass its own reference ([13a8bee](https://github.com/maxgfr/kanbo/commit/13a8beeb8bbff3a52efe10a6d5b71a3cb25c671a))
* keep the generated changelog out of format:check ([8384ca4](https://github.com/maxgfr/kanbo/commit/8384ca45b9a659e45648089391ecca550d5ca9f3))
* stop the version sync writing a literal $3 into the documents it pins ([297b5b2](https://github.com/maxgfr/kanbo/commit/297b5b2c34756779c90c9e75c75bd2523b05c61e))

# [0.3.0](https://github.com/maxgfr/kanbo/compare/v0.2.0...v0.3.0) (2026-08-09)


### Bug Fixes

* serialise MCP tool calls, which were losing writes and reporting success ([297f51b](https://github.com/maxgfr/kanbo/commit/297f51b97147a67c57a3b96c1b67ade783855671))


### Features

* release on every conventional commit, published by OIDC ([69161ef](https://github.com/maxgfr/kanbo/commit/69161ef5b28a27c21e50dd1ba30ab3755f61a1be))
