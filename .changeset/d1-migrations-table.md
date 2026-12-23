---
'@rtorcato/cf-common': patch
---

`runMigrations` now works on D1. It tracks migrations in `cf_migrations` (D1 refused `_cf_migrations`) and accepts SQL split over several lines. A comment after a migration's last statement is rejected by D1.
