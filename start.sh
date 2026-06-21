#!/bin/bash

echo "Starting AI Chat WebApp..."
echo "=========================="

# Check if node is installed
if ! command -v node &> /dev/null; then
    echo "Error: Node.js is not installed. Please install Node.js 16 or higher."
    exit 1
fi

# Check if npm is installed
if ! command -v npm &> /dev/null; then
    echo "Error: npm is not installed. Please install npm."
    exit 1
fi

# Install dependencies if node_modules doesn't exist
if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
fi

# Check for .env file
if [ ! -f ".env" ]; then
    echo "Warning: .env file not found."
    echo "Creating .env file from template..."
    if [ -f "env.example" ]; then
        cp env.example .env
        echo "Please edit .env file to add your API keys."
    else
        echo "Error: env.example template not found."
        exit 1
    fi
fi

# Start the server
echo "Starting server on http://localhost:3000"
echo "Press Ctrl+C to stop the server"
echo ""
npm start