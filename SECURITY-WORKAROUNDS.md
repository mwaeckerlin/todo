# Security Workarounds

## MySQL Authentication

SECURITY-WORKAROUND: RUSTSEC-2023-0071, SQLx MySQL 0.8.6, reviewed 2026-11-29, next review 2026-12-31.

Upstream SQLx MySQL 0.8.6 depends on an RSA version affected by the Marvin timing vulnerability. The [RustSec advisory](https://rustsec.org/advisories/RUSTSEC-2023-0071), updated on 2026-11-08, identifies `rsa` 0.10.0 as patched. That release was published on the same day. [SQLx MySQL 0.9.1](https://docs.rs/crate/sqlx-mysql/0.9.1), published on 2026-11-18, permits the corrected release through its optional `rsa ^0.10.0-rc.18` dependency. This project still uses the SQLx 0.8 driver family through SeaORM.

The local driver patch removes the RSA dependency and requires TLS for the authentication path that would otherwise encrypt the password with RSA. Over TLS, it sends the password through the existing encrypted-connection path. The affected RSA crate and its private-key implementation are absent from the current lockfile.

The full MySQL SHA-256 password exchange therefore requires TLS. The cached SHA-256 authentication path and MariaDB's native challenge-response path retain their upstream behaviour. Local database-matrix tests use `ssl-mode=required` against the real servers' local certificates. Production should verify the server certificate and hostname against the deployment's trusted CA for both MySQL and MariaDB.

Remove the vendored patch when the project moves to a SQLx release with corrected dependencies, starting with 0.9.1, and the supported database matrix passes. Verify the resolved dependency versions before restoring the registry driver. The audit remains enabled. The documentation contract rejects an expired review date until the workaround has been reassessed.

## SQLite Library

SECURITY-WORKAROUND: RUSTSEC-2026-0459, SQLx SQLite 0.8.6, reviewed 2026-11-29, next review 2026-12-31.

The [RustSec advisory](https://rustsec.org/advisories/RUSTSEC-2026-0459) describes memory disclosure when a process opens a database and a write-ahead log with mismatched page sizes supplied by a less trusted party. SQLite before 3.54.0 is affected. SQLx SQLite 0.8.6 normally selects `libsqlite3-sys` 0.30, which bundles an affected version.

The vendored driver in `vendor/sqlx-sqlite` retains its upstream implementation and raises the `libsqlite3-sys` requirement to `>=0.39.0, <0.40.0`. The current lockfile selects 0.39.1 with SQLite 3.54.1. SQLite is the application's development fallback; the production deployment uses PostgreSQL, MySQL or MariaDB.

Remove the vendored driver and restore the registry dependency when the SQLx release the project uses requires `libsqlite3-sys` 0.39 or later and the Rust tests and the dependency audit pass.

## Markdown Math Dependency

SECURITY-WORKAROUND: GHSA-238p-pmpm-9mq7, transitive KaTeX dependency, reviewed 2026-11-29, next review 2026-12-31.

The [KaTeX advisory](https://github.com/advisories/GHSA-238p-pmpm-9mq7) identifies a trust-restriction bypass in versions `>=0.11.0, <0.18.2`. It requires existing prototype pollution or an attacker-controlled options prototype; executable output additionally depends on insertion without separate sanitization. KaTeX itself does not introduce that prototype pollution.

The current dependency chain is `@milkdown/crepe` 7.23.0, `remark-math` 6.0.0 and `micromark-extension-math` 3.1.0. The latter still declares `katex ^0.16.0`. The npm override selects `^0.19.1`, and the lockfile resolves 0.19.1. The editor disables its math feature. The production dependency audit still checks the complete installed dependency tree.

Remove the override when every upstream dependency resolves to a patched KaTeX version without it and the editor and dependency audit pass.

