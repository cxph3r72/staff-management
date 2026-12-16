@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js first. & pause & exit /b 1)
powershell -NoProfile -Command "$s=Read-Host 'PostgreSQL password (user postgres)' -AsSecureString; $env:PGPASSWORD=[System.Net.NetworkCredential]::new('', $s).Password; try { node app.js } finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }"
pause
