@echo off
REM Build script for Retail CRM Desktop App (Windows)
REM Usage: BUILD.bat

echo Building Retail CRM Desktop App (Windows)
echo Root directory: %CD%

REM Check prerequisites
node --version >nul 2>&1
if errorlevel 1 (
    echo Node.js not found. Please install Node.js 20+
    exit /b 1
)

npm --version >nul 2>&1
if errorlevel 1 (
    echo npm not found. Please install npm
    exit /b 1
)

echo Node.js and npm found

REM Install dependencies (workspace root; per-package installs are hoisted)
echo Installing dependencies...
npm install --no-audit --no-fund
if errorlevel 1 exit /b 1

REM Build backend
echo Building backend...
cd backend
npm run build
if errorlevel 1 exit /b 1
cd ..

REM Build frontend
echo Building frontend...
cd frontend
npm run build
if errorlevel 1 exit /b 1
cd ..

REM Build desktop app
echo Building desktop app...
cd desktop-app
npm run dist:win
if errorlevel 1 exit /b 1
cd ..

echo Build complete!
echo Output in: desktop-app\dist\
dir desktop-app\dist
