@echo off
setlocal
chcp 65001 >nul
title CompanyGen - Acompanhamento Visual
cd /d "%~dp0"

set "PORT=5174"
set "HOST=127.0.0.1"
set "CG_PERSISTENCE=local"

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5174/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %errorlevel%==0 (
  echo [OK] Servidor CompanyGen ja esta ativo na porta 5174.
  start "" "http://127.0.0.1:5174/acompanhamento"
  exit /b 0
)

if not exist "%~dp0dist\index.html" (
  echo [INFO] Gerando build inicial...
  call npm run build
)

echo [INFO] Iniciando servidor local e abrindo Acompanhamento Visual...
start "" /B cmd /c "ping -n 3 127.0.0.1 >nul & start "" "http://127.0.0.1:5174/acompanhamento""
call node server/index.mjs
