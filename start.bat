@echo off
echo Starting AI Chat WebApp...
echo ==========================

REM Check if node is installed
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo Error: Node.js is not installed. Please install Node.js 16 or higher.
    pause
    exit /b 1
)

REM Check if npm is installed
where npm >nul 2>nul
if %errorlevel% neq 0 (
    echo Error: npm is not installed. Please install npm.
    pause
    exit /b 1
)

REM Install dependencies if node_modules doesn't exist
if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
)

REM Check for .env file
if not exist ".env" (
    echo Warning: .env file not found.
    echo Creating .env file from template...
    if exist "env.example" (
        copy env.example .env
        echo Please edit .env file to add your API keys.
    ) else (
        echo Error: env.example template not found.
        pause
        exit /b 1
    )
)

REM Start the server
echo Starting server on http://localhost:3000
echo Press Ctrl+C to stop the server
echo.
call npm start