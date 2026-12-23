# Changelog

All notable changes to this project are documented here, generated automatically from the [Conventional Commits](https://www.conventionalcommits.org/) by [semantic-release](https://github.com/semantic-release/semantic-release).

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
