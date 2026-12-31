// В резервной ветке применение старой 013 может очистить адреса треков.
console.error("[db] Migrations are disabled in the rollback build. Restore the matching snapshot.")
process.exitCode = 1
